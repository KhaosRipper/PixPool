import { Router } from 'express';
import { z } from 'zod';
import { ensureCsrfToken, verifyCsrfToken } from '../../middleware/csrf.js';
import type { RateLimiters } from '../../middleware/rateLimit.js';
import type { CustomerAuthService } from './customerAuth.service.js';

const setupAccountSchema = z
  .object({
    token: z.string().trim().min(1, 'Einrichtungs-Token fehlt.'),
    password: z
      .string()
      .min(8, 'Das Passwort muss mindestens 8 Zeichen lang sein.')
      .max(200, 'Das Passwort ist zu lang.'),
    passwordRepeat: z.string().min(1, 'Bitte Passwort wiederholen.'),
  })
  .refine((d) => d.password === d.passwordRepeat, {
    message: 'Die Passwörter stimmen nicht überein.',
  });

export interface SetupRouterDeps {
  customerAuth: CustomerAuthService;
  limiters: RateLimiters;
}

export function createSetupRouter({ customerAuth, limiters }: SetupRouterDeps): Router {
  const router = Router();
  router.use(ensureCsrfToken);

  router.get('/', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const user = await customerAuth.findUserBySetupToken(token);
    if (!user) {
      res.status(400).render('auth/setup-account', {
        valid: false,
        error: 'Dieser Einrichtungslink ist ungültig oder abgelaufen.',
        token: '',
        email: '',
      });
      return;
    }

    res.render('auth/setup-account', {
      valid: true,
      error: null,
      token,
      email: user.email,
    });
  });

  router.post('/', limiters.loginLimiter, verifyCsrfToken, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
    const parsed = setupAccountSchema.safeParse(body);

    if (!parsed.success) {
      const existingUser = await customerAuth.findUserBySetupToken(rawToken);
      res.status(400).render('auth/setup-account', {
        valid: Boolean(existingUser),
        error: existingUser
          ? (parsed.error.issues[0]?.message ?? 'Ungültige Eingabe.')
          : 'Dieser Einrichtungslink ist ungültig oder abgelaufen.',
        token: existingUser ? rawToken : '',
        email: existingUser?.email ?? '',
      });
      return;
    }

    const updatedUser = await customerAuth.completeAccountSetup(
      parsed.data.token,
      parsed.data.password
    );
    if (!updatedUser) {
      res.status(400).render('auth/setup-account', {
        valid: false,
        error: 'Dieser Einrichtungslink ist ungültig oder abgelaufen.',
        token: '',
        email: '',
      });
      return;
    }

    req.session.regenerate((err) => {
      if (err) {
        res.status(500).render('error', {
          title: 'Fehler',
          message: 'Account-Einrichtung fehlgeschlagen.',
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
