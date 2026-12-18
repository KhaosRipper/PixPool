import { Router, type Response } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { AppLogger } from '../../infrastructure/logger.js';
import type { MailService } from '../../infrastructure/mail/mailService.js';
import { formatLockoutMessage, type BruteForceGuard } from '../../middleware/bruteForce.js';
import { ensureCsrfToken, verifyCsrfToken } from '../../middleware/csrf.js';
import type { RateLimiters } from '../../middleware/rateLimit.js';
import type { CustomerAuthService } from './customerAuth.service.js';

const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Bitte gib eine gültige E-Mail-Adresse ein.'),
});

const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(1, 'Reset-Token fehlt.'),
    password: z
      .string()
      .min(8, 'Das Passwort muss mindestens 8 Zeichen lang sein.')
      .max(200, 'Das Passwort ist zu lang.'),
    passwordRepeat: z.string().min(1, 'Bitte Passwort wiederholen.'),
  })
  .refine((d) => d.password === d.passwordRepeat, {
    message: 'Die Passwörter stimmen nicht überein.',
  });

export interface PasswordResetRouterDeps {
  cfg: AppConfig;
  customerAuth: CustomerAuthService;
  mailService: MailService;
  limiters: RateLimiters;
  bruteForce: BruteForceGuard;
  logger: AppLogger;
}

function renderLockout(res: Response, retryAfterSeconds: number): void {
  res.setHeader('Retry-After', String(retryAfterSeconds));
  res.status(429).render('auth/reset-password', {
    valid: false,
    error: formatLockoutMessage(retryAfterSeconds),
    token: '',
    email: '',
  });
}

export function createPasswordResetRouter({
  cfg,
  customerAuth,
  mailService,
  limiters,
  bruteForce,
  logger,
}: PasswordResetRouterDeps): Router {
  const router = Router();
  router.use(ensureCsrfToken);

  router.get('/forgot-password', (_req, res) => {
    res.render('auth/forgot-password', {
      sent: false,
      error: null,
      email: '',
    });
  });

  router.post(
    '/forgot-password',
    limiters.passwordResetLimiter,
    verifyCsrfToken,
    async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
      const parsed = forgotPasswordSchema.safeParse(body);

      if (!parsed.success) {
        res.status(400).render('auth/forgot-password', {
          sent: false,
          error: parsed.error.issues[0]?.message ?? 'Bitte gib eine gültige E-Mail-Adresse ein.',
          email: rawEmail,
        });
        return;
      }

      const resetReq = await customerAuth.requestPasswordReset(parsed.data.email);
      if (resetReq) {
        const resetUrl = `${cfg.BASE_URL}/reset-password?token=${resetReq.rawToken}`;
        try {
          await mailService.sendPasswordResetEmail({
            to: resetReq.user.email,
            name: resetReq.user.name,
            resetUrl,
            expiresMinutes: resetReq.expiresMinutes,
          });
        } catch (err) {
          logger.error(
            { err, userId: resetReq.user.id },
            'Versand der Passwort-Reset-E-Mail fehlgeschlagen'
          );
        }
      } else {
        logger.info(
          { ip: req.ip || 'unknown' },
          'Passwort-Reset-Anfrage ohne Versand (E-Mail unbekannt oder Cooldown aktiv)'
        );
      }

      // Keine Account-Enumeration: immer neutrale Bestätigung zurückgeben
      res.render('auth/forgot-password', {
        sent: true,
        error: null,
        email: parsed.data.email,
      });
    }
  );

  router.get('/reset-password', limiters.loginLimiter, async (req, res) => {
    const ip = req.ip || 'unknown';
    const key = `reset-ip:${ip}`;
    const lockStatus = bruteForce.check([key]);
    if (lockStatus.blocked) {
      renderLockout(res, lockStatus.retryAfterSeconds);
      return;
    }

    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const user = await customerAuth.findUserByResetToken(token);
    if (!user) {
      const fail = bruteForce.recordFailure([key]);
      logger.warn(
        { ip, locked: fail.locked, retryAfterSeconds: fail.retryAfterSeconds },
        'Ungültiger oder abgelaufener Passwort-Reset-Token (GET)'
      );
      if (fail.locked) {
        renderLockout(res, fail.retryAfterSeconds);
        return;
      }
      res.status(400).render('auth/reset-password', {
        valid: false,
        error: 'Dieser Link zum Zurücksetzen ist ungültig oder abgelaufen.',
        token: '',
        email: '',
      });
      return;
    }

    res.render('auth/reset-password', {
      valid: true,
      error: null,
      token,
      email: user.email,
    });
  });

  router.post('/reset-password', limiters.loginLimiter, verifyCsrfToken, async (req, res) => {
    const ip = req.ip || 'unknown';
    const key = `reset-ip:${ip}`;
    const lockStatus = bruteForce.check([key]);
    if (lockStatus.blocked) {
      renderLockout(res, lockStatus.retryAfterSeconds);
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
    const parsed = resetPasswordSchema.safeParse(body);

    if (!parsed.success) {
      const existingUser = await customerAuth.findUserByResetToken(rawToken);
      if (!existingUser) {
        const fail = bruteForce.recordFailure([key]);
        logger.warn({ ip, locked: fail.locked }, 'Ungültiger Passwort-Reset-Token (POST)');
        if (fail.locked) {
          renderLockout(res, fail.retryAfterSeconds);
          return;
        }
      }
      res.status(400).render('auth/reset-password', {
        valid: Boolean(existingUser),
        error: existingUser
          ? (parsed.error.issues[0]?.message ?? 'Ungültige Eingabe.')
          : 'Dieser Link zum Zurücksetzen ist ungültig oder abgelaufen.',
        token: existingUser ? rawToken : '',
        email: existingUser?.email ?? '',
      });
      return;
    }

    const updatedUser = await customerAuth.completePasswordReset(
      parsed.data.token,
      parsed.data.password
    );
    if (!updatedUser) {
      const fail = bruteForce.recordFailure([key]);
      logger.warn({ ip, locked: fail.locked }, 'Ungültiger oder abgelaufener Reset-Token (POST)');
      if (fail.locked) {
        renderLockout(res, fail.retryAfterSeconds);
        return;
      }
      res.status(400).render('auth/reset-password', {
        valid: false,
        error: 'Dieser Link zum Zurücksetzen ist ungültig oder abgelaufen.',
        token: '',
        email: '',
      });
      return;
    }

    bruteForce.recordSuccess([key, `login-ip:${ip}`, `account:${updatedUser.email}`]);
    req.session.regenerate((err) => {
      if (err) {
        res.status(500).render('error', {
          title: 'Fehler',
          message: 'Passwort-Reset fehlgeschlagen.',
        });
        return;
      }
      req.session.role = 'customer';
      req.session.userId = updatedUser.id;
      req.session.isAdmin = false;
      res.redirect('/admin');
    });
  });

  return router;
}
