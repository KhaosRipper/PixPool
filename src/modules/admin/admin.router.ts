import crypto from 'node:crypto';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { UPLOAD_LIMITS_BOUNDS, type AppConfig } from '../../config/env.js';
import {
  getDefaultOccasionForTemplate,
  GUESTBOOK_OCCASIONS,
  GUESTBOOK_PROMPTS,
} from '../../config/guestbookPrompts.js';
import { planSupportsGuestbookPrompts, PLANS } from '../../config/plans.js';
import { getTemplateLabel, TEMPLATES } from '../../config/templates.js';
import type { EventConfig } from '../../domain/types.js';
import { buildGuestbookDownloadFilename } from '../../infrastructure/media/guestbookTranscoder.js';
import { streamZip } from '../../infrastructure/media/zipStream.js';
import type { AppLogger } from '../../infrastructure/logger.js';
import type { DataStore } from '../../infrastructure/storage/dataStore.js';
import {
  assertEventAccess,
  getSessionRole,
  requireAuth,
  requireSuperAdmin,
  validateGuestFolderParam,
  validateUuidParam,
} from '../../middleware/auth.js';
import { formatLockoutMessage, type BruteForceGuard } from '../../middleware/bruteForce.js';
import { ensureCsrfToken, verifyCsrfToken } from '../../middleware/csrf.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { RateLimiters } from '../../middleware/rateLimit.js';
import type { AdminAuthService } from '../auth/adminAuth.service.js';
import type { CustomerAuthService } from '../auth/customerAuth.service.js';
import {
  bulkActionSchema,
  domainSchema,
  loginSchema,
  parseEventForm,
  passwordChangeSchema,
  uploadLimitsSchema,
} from './admin.schemas.js';
import type { AdminService } from './admin.service.js';

const STATUS_LABELS: Record<string, string> = {
  pending: 'zu prüfen',
  approved: 'freigegeben',
  rejected: 'abgelehnt',
};

const loginEmailSchema = z.string().trim().email();

export interface AdminRouterDeps {
  cfg: AppConfig;
  dataStore: DataStore;
  adminAuth: AdminAuthService;
  customerAuth: CustomerAuthService;
  adminService: AdminService;
  limiters: RateLimiters;
  bruteForce: BruteForceGuard;
  logger: AppLogger;
}

export function createAdminRouter(deps: AdminRouterDeps): Router {
  const { cfg, dataStore, adminAuth, customerAuth, adminService, limiters, bruteForce, logger } =
    deps;
  const router = Router();

  router.use(ensureCsrfToken);
  router.use((req, res, next) => {
    res.locals.templateLabel = getTemplateLabel;
    res.locals.statusLabel = (status: string) => STATUS_LABELS[status] ?? status;
    res.locals.currentRole = getSessionRole(req);
    next();
  });

  router.param('id', validateUuidParam);
  router.param('photoId', validateUuidParam);
  router.param('entryId', validateUuidParam);
  router.param('guestFolder', validateGuestFolderParam);

  const guestbookOccasions = GUESTBOOK_OCCASIONS.map((id) => ({
    id,
    label: GUESTBOOK_PROMPTS[id].label,
  }));

  async function canUseGuestbookPrompts(req: Request, ownerId?: string): Promise<boolean> {
    const role = getSessionRole(req);
    if (role === 'superadmin') return true;
    const targetOwnerId = ownerId ?? req.session.userId;
    if (!targetOwnerId) return false;
    const user = await dataStore.getUserById(targetOwnerId);
    return planSupportsGuestbookPrompts(user?.plan);
  }

  async function loadAuthorizedEvent(req: Request): Promise<EventConfig> {
    const id = String(req.params.id ?? '');
    const event = await dataStore.getEvent(id);
    if (!event) {
      throw new AppError(404, 'Nicht gefunden', 'Event existiert nicht.');
    }
    assertEventAccess(req, event);
    return event;
  }

  async function assertCustomerCanCreateEvent(req: Request): Promise<string | undefined> {
    const role = getSessionRole(req);
    if (role === 'superadmin') return undefined;

    const user = req.session.userId ? await dataStore.getUserById(req.session.userId) : null;
    if (!user) {
      throw new AppError(403, 'Zugriff verweigert', 'Benutzerkonto nicht gefunden.');
    }
    if (new Date(user.expiresAt).getTime() < Date.now()) {
      throw new AppError(
        403,
        'Hosting abgelaufen',
        'Dein Hosting-Zeitraum ist abgelaufen. Neue Events können nicht mehr angelegt werden.'
      );
    }
    const owned = await dataStore.getEventsByOwner(user.id);
    if (owned.length >= user.maxEvents) {
      throw new AppError(
        403,
        'Event-Limit erreicht',
        `Dein gebuchtes Paket erlaubt maximal ${user.maxEvents} Event(s).`
      );
    }
    return user.id;
  }

  router.get('/login', (req, res) => {
    if (getSessionRole(req) !== null) {
      res.redirect('/admin');
      return;
    }
    const checkout = req.query.checkout;
    const notice =
      checkout === 'success'
        ? 'Zahlung erfolgreich! Wir haben dir einen Link zur Account-Einrichtung per E-Mail gesendet.'
        : checkout === 'cancelled'
          ? 'Der Zahlungsvorgang wurde abgebrochen.'
          : null;
    res.render('admin/login', { error: null, email: '', notice });
  });

  router.post('/login', limiters.loginLimiter, verifyCsrfToken, async (req, res) => {
    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const rawEmail = typeof rawBody.email === 'string' ? rawBody.email.trim() : '';
    const ip = req.ip || 'unknown';
    const accountKey = rawEmail ? `account:${rawEmail.toLowerCase()}` : 'account:superadmin';
    const keys = [`login-ip:${ip}`, accountKey];

    const lockStatus = bruteForce.check(keys);
    if (lockStatus.blocked) {
      res.setHeader('Retry-After', String(lockStatus.retryAfterSeconds));
      res.status(429).render('admin/login', {
        error: formatLockoutMessage(lockStatus.retryAfterSeconds),
        email: rawEmail,
        notice: null,
      });
      return;
    }

    const recordFailedLogin = (displayEmail: string) => {
      const fail = bruteForce.recordFailure(keys);
      logger.warn(
        {
          ip,
          target: accountKey,
          attempts: fail.attempts,
          locked: fail.locked,
          retryAfterSeconds: fail.retryAfterSeconds,
        },
        'Fehlgeschlagener Login-Versuch'
      );
      if (fail.locked) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        res.status(429).render('admin/login', {
          error: formatLockoutMessage(fail.retryAfterSeconds),
          email: displayEmail,
          notice: null,
        });
        return;
      }
      res.status(401).render('admin/login', {
        error: 'E-Mail oder Passwort ungültig.',
        email: displayEmail,
        notice: null,
      });
    };

    const parsed = loginSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      recordFailedLogin(rawEmail);
      return;
    }

    const { email, password } = parsed.data;
    if (!email) {
      const valid = await adminAuth.verifyPassword(password);
      if (valid) {
        bruteForce.recordSuccess(keys);
        req.session.regenerate((err) => {
          if (err) {
            res
              .status(500)
              .render('error', { title: 'Fehler', message: 'Anmeldung fehlgeschlagen.' });
            return;
          }
          req.session.isAdmin = true;
          req.session.role = 'superadmin';
          delete req.session.userId;
          res.redirect('/admin');
        });
        return;
      }
      recordFailedLogin('');
      return;
    }

    if (!loginEmailSchema.safeParse(email).success) {
      recordFailedLogin(email);
      return;
    }

    const customer = await customerAuth.verifyCustomerLogin(email, password);
    if (customer) {
      bruteForce.recordSuccess(keys);
      req.session.regenerate((err) => {
        if (err) {
          res
            .status(500)
            .render('error', { title: 'Fehler', message: 'Anmeldung fehlgeschlagen.' });
          return;
        }
        req.session.isAdmin = false;
        req.session.role = 'customer';
        req.session.userId = customer.id;
        res.redirect('/admin');
      });
      return;
    }

    recordFailedLogin(email);
  });

  router.post('/logout', requireAuth, verifyCsrfToken, (req, res) => {
    req.session.destroy(() => res.redirect('/admin/login'));
  });

  router.use(requireAuth);

  router.get('/', async (req, res) => {
    const role = getSessionRole(req);
    if (role === 'superadmin') {
      const [events, users] = await Promise.all([
        adminService.listEventsWithStats(),
        dataStore.listUsers(),
      ]);
      const ownerLabels: Record<string, string> = {};
      for (const u of users) {
        ownerLabels[u.id] = u.name ? `${u.name} (${u.email})` : u.email;
      }
      res.render('admin/dashboard', {
        events,
        ownerLabels,
        customerInfo: null,
        canCreateEvent: true,
      });
      return;
    }

    const user = req.session.userId ? await dataStore.getUserById(req.session.userId) : null;
    if (!user) {
      req.session.destroy(() => res.redirect('/admin/login'));
      return;
    }

    const events = await adminService.listEventsWithStats(user.id);
    const isExpired = new Date(user.expiresAt).getTime() < Date.now();
    const usedPhotos = events.reduce((sum, x) => sum + x.stats.photoCount, 0);
    const usedVideoSeconds = events.reduce((sum, x) => sum + x.stats.totalVideoSeconds, 0);
    const usedVideoMinutes = Math.round((usedVideoSeconds / 60) * 10) / 10;
    const expiresFormatted = new Date(user.expiresAt).toLocaleDateString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

    res.render('admin/dashboard', {
      events,
      ownerLabels: {},
      customerInfo: {
        email: user.email,
        planName: PLANS[user.plan].name,
        maxEvents: user.maxEvents,
        usedEvents: events.length,
        usedPhotos,
        maxPhotos: user.maxPhotos,
        usedVideoMinutes,
        usedVideoMinutesLabel: usedVideoMinutes.toLocaleString('de-DE'),
        maxVideoMinutes: user.maxVideoMinutes,
        expiresAt: user.expiresAt,
        expiresFormatted,
        isExpired,
      },
      canCreateEvent: !isExpired && events.length < user.maxEvents,
    });
  });

  async function renderSettings(res: Response, overrides: Record<string, unknown> = {}) {
    const limits = await dataStore.getUploadLimits();
    res.render('admin/settings', {
      baseUrl: cfg.BASE_URL,
      domainError: null,
      domainSaved: false,
      passwordError: null,
      passwordSuccess: false,
      maxImageMb: limits.maxImageMb,
      maxVideoMb: limits.maxVideoMb,
      maxFiles: limits.maxFiles,
      uploadError: null,
      uploadSuccess: false,
      ...overrides,
    });
  }

  router.get('/einstellungen', requireSuperAdmin, async (_req, res) => {
    await renderSettings(res);
  });

  router.post(
    '/einstellungen/domain',
    requireSuperAdmin,
    limiters.settingsLimiter,
    verifyCsrfToken,
    async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const parsed = domainSchema.safeParse(body.baseUrl);
      if (!parsed.success) {
        await renderSettings(res, {
          baseUrl: String(body.baseUrl ?? '').trim(),
          domainError: parsed.error.issues[0]?.message ?? 'Ungültige URL.',
        });
        return;
      }
      await dataStore.setEnvValue('BASE_URL', parsed.data);
      await renderSettings(res, { baseUrl: parsed.data, domainSaved: true });
    }
  );

  router.post(
    '/einstellungen/passwort',
    requireSuperAdmin,
    limiters.settingsLimiter,
    verifyCsrfToken,
    async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!body.currentPassword || !body.newPassword || !body.newPasswordRepeat) {
        await renderSettings(res, { passwordError: 'Bitte alle Felder ausfüllen.' });
        return;
      }
      const valid = await adminAuth.verifyPassword(body.currentPassword);
      if (!valid) {
        await renderSettings(res, { passwordError: 'Aktuelles Passwort ist falsch.' });
        return;
      }
      const parsed = passwordChangeSchema.safeParse(body);
      if (!parsed.success) {
        await renderSettings(res, {
          passwordError: parsed.error.issues[0]?.message ?? 'Ungültiges Passwort.',
        });
        return;
      }
      await adminAuth.changePassword(parsed.data.newPassword);
      await renderSettings(res, { passwordSuccess: true });
    }
  );

  router.post(
    '/einstellungen/uploads',
    requireSuperAdmin,
    limiters.settingsLimiter,
    verifyCsrfToken,
    async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const parsed = uploadLimitsSchema.safeParse(body);
      if (!parsed.success) {
        await renderSettings(res, {
          maxImageMb: body.maxImageMb,
          maxVideoMb: body.maxVideoMb,
          maxFiles: body.maxFiles,
          uploadError: `Bitte gültige Ganzzahlen eingeben (Bilder: ${UPLOAD_LIMITS_BOUNDS.imageMin}–${UPLOAD_LIMITS_BOUNDS.imageMax} MB, Videos: ${UPLOAD_LIMITS_BOUNDS.videoMin}–${UPLOAD_LIMITS_BOUNDS.videoMax} MB, Dateien: ${UPLOAD_LIMITS_BOUNDS.filesMin}–${UPLOAD_LIMITS_BOUNDS.filesMax}).`,
        });
        return;
      }
      await dataStore.saveUploadLimits(parsed.data);
      await renderSettings(res, { ...parsed.data, uploadSuccess: true });
    }
  );

  router.get('/events/new', async (req, res) => {
    await assertCustomerCanCreateEvent(req);
    const defaultTpl = TEMPLATES[0]?.id ?? 'elegant-wedding';
    const canPrompts = await canUseGuestbookPrompts(req);
    res.render('admin/event-form', {
      mode: 'create',
      event: {
        name: '',
        template: defaultTpl,
        password: crypto.randomBytes(4).toString('hex'),
        uploadWindow: { start: '', end: '' },
        visibilityWindow: { start: '', end: '' },
        showUploaderNames: false,
        autoApprove: false,
        guestbook: {
          enabled: true,
          occasion: getDefaultOccasionForTemplate(defaultTpl),
          enablePrompts: false,
        },
        backup: { enabled: false, intervalHours: 24 },
      },
      templates: TEMPLATES,
      guestbookOccasions,
      canUseGuestbookPrompts: canPrompts,
    });
  });

  router.post('/events', verifyCsrfToken, async (req, res) => {
    const ownerId = await assertCustomerCanCreateEvent(req);
    const formInput = parseEventForm((req.body ?? {}) as Record<string, unknown>);
    const canPrompts = await canUseGuestbookPrompts(req, ownerId);
    if (!canPrompts && formInput.guestbook) {
      formInput.guestbook.enablePrompts = false;
    }
    const event = await adminService.createEvent({
      ...formInput,
      ...(ownerId ? { ownerId } : {}),
    });
    res.redirect(`/admin/events/${event.id}`);
  });

  router.get('/events/:id', async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const [payload, canPrompts] = await Promise.all([
      adminService.getEventEditPayload(event),
      canUseGuestbookPrompts(req, event.ownerId),
    ]);
    res.render('admin/event-form', {
      mode: 'edit',
      event,
      templates: TEMPLATES,
      guestbookOccasions,
      canUseGuestbookPrompts: canPrompts,
      ...payload,
    });
  });

  router.get('/events/:id/print', async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const payload = await adminService.getEventPrintPayload(event);
    const printTarget = req.query.target === 'guestbook' ? 'guestbook' : 'gallery';
    res.render('admin/event-print', {
      event,
      template: event.template,
      printTarget,
      ...payload,
    });
  });

  router.get('/events/:id/nfc.ndef', async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const ndefBuffer = adminService.getEventNdefBuffer(event);
    res.setHeader('Content-Type', 'application/vnd.nfc.ndef');
    res.setHeader('Content-Disposition', 'attachment; filename="pixpool-nfc.ndef"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(ndefBuffer);
  });

  router.post('/events/:id', verifyCsrfToken, async (req, res) => {
    const existing = await loadAuthorizedEvent(req);
    const parsed = parseEventForm((req.body ?? {}) as Record<string, unknown>);
    const canPrompts = await canUseGuestbookPrompts(req, existing.ownerId);
    if (!canPrompts && parsed.guestbook) {
      parsed.guestbook.enablePrompts = false;
    }

    // Bei abgelaufenem Kundenkonto während der Kulanzfrist bleibt das Upload-Fenster gesperrt
    if (getSessionRole(req) === 'customer' && req.session.userId) {
      const user = await dataStore.getUserById(req.session.userId);
      if (user && new Date(user.expiresAt).getTime() < Date.now() && parsed.uploadWindow) {
        parsed.uploadWindow.end = user.expiresAt;
      }
    }

    const event = await adminService.updateEvent(existing.id, {
      ...parsed,
      guestbook: parsed.guestbook
        ? { ...existing.guestbook, ...parsed.guestbook }
        : existing.guestbook,
      ...(existing.ownerId ? { ownerId: existing.ownerId } : {}),
    });
    res.redirect(`/admin/events/${event.id}`);
  });

  router.post('/events/:id/delete', verifyCsrfToken, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    await adminService.deleteEvent(event.id);
    res.redirect('/admin');
  });

  router.post('/events/:id/backup-now', verifyCsrfToken, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    await dataStore.backupEvent(event.id);
    res.redirect(`/admin/events/${event.id}`);
  });

  router.get('/events/:id/moderate', async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const [guestGroups, guestbookEntries] = await Promise.all([
      adminService.getGroupedPhotos(event.id),
      dataStore.getGuestbookEntries(event.id),
    ]);
    res.render('admin/moderate', { event, guestGroups, guestbookEntries });
  });

  router.post('/events/:id/photos/:photoId/approve', verifyCsrfToken, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    await dataStore.updatePhotoStatus(event.id, String(req.params.photoId ?? ''), 'approved');
    res.redirect(req.get('referer') || `/admin/events/${event.id}/moderate`);
  });

  router.post('/events/:id/photos/:photoId/reject', verifyCsrfToken, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    await dataStore.updatePhotoStatus(event.id, String(req.params.photoId ?? ''), 'rejected');
    res.redirect(req.get('referer') || `/admin/events/${event.id}/moderate`);
  });

  router.post('/events/:id/photos/:photoId/delete', verifyCsrfToken, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    await dataStore.deletePhoto(event.id, String(req.params.photoId ?? ''));
    res.redirect(req.get('referer') || `/admin/events/${event.id}/moderate`);
  });

  router.post('/events/:id/bulk', verifyCsrfToken, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const parsed = bulkActionSchema.safeParse(req.body ?? {});
    if (parsed.success && parsed.data.photoIds.length > 0) {
      const { action, photoIds } = parsed.data;
      if (action === 'approve')
        await dataStore.updatePhotosStatusBulk(event.id, photoIds, 'approved');
      else if (action === 'reject')
        await dataStore.updatePhotosStatusBulk(event.id, photoIds, 'rejected');
      else await dataStore.deletePhotosBulk(event.id, photoIds);
    }
    res.redirect(req.get('referer') || `/admin/events/${event.id}/moderate`);
  });

  router.get('/events/:id/media/:photoId/:variant', async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const photoId = String(req.params.photoId ?? '');
    const variant = String(req.params.variant ?? '');
    if (variant !== 'thumb' && variant !== 'original') {
      res.status(404).end();
      return;
    }
    const photo = await dataStore.getPhoto(event.id, photoId);
    if (!photo) {
      res.status(404).end();
      return;
    }
    const paths = dataStore.paths(event.id);
    if (variant === 'thumb' && photo.thumbFilename) {
      res.sendFile(path.join(paths.thumbsDir(photo.guestFolder), photo.thumbFilename));
      return;
    }
    res.sendFile(path.join(paths.originalDir(photo.guestFolder), photo.storedFilename));
  });

  router.get('/events/:id/download-all', limiters.zipLimiter, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const files = await adminService.buildAllEventZipEntries(event.id);
    await streamZip(res, `${event.name.replace(/[^a-z0-9]+/gi, '_')}_alle.zip`, files);
  });

  router.get('/events/:id/download-guest/:guestFolder', limiters.zipLimiter, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const guestFolder = String(req.params.guestFolder ?? '');
    const payload = await adminService.buildGuestZipEntries(event.id, guestFolder);
    if (!payload) {
      res.status(404).send('Keine Fotos gefunden.');
      return;
    }
    await streamZip(res, `${payload.guestName.replace(/[^a-z0-9]+/gi, '_')}.zip`, payload.files);
  });

  router.get('/events/:id/gaestebuch', async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const entries = await dataStore.getGuestbookEntries(event.id);
    res.render('admin/guestbook', {
      event,
      entries,
      occasionLabel: GUESTBOOK_PROMPTS[event.guestbook.occasion].label,
    });
  });

  router.get('/events/:id/gaestebuch/download-all', limiters.zipLimiter, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const files = await adminService.buildGuestbookZipEntries(event.id, logger);
    await streamZip(res, `${event.name.replace(/[^a-z0-9]+/gi, '_')}_gaestebuch.zip`, files);
  });

  router.get('/events/:id/gaestebuch/:entryId/media', async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    const entry = await dataStore.getGuestbookEntry(event.id, String(req.params.entryId ?? ''));
    if (!entry) {
      res.status(404).end();
      return;
    }
    const ready = await adminService.ensureStandardGuestbookEntry(event.id, entry, logger);
    const filePath = path.join(dataStore.paths(event.id).guestbookDir, ready.storedFilename);
    res.setHeader('Content-Type', ready.mimeType);
    if (req.query.download === '1') {
      res.download(filePath, buildGuestbookDownloadFilename(ready));
      return;
    }
    res.sendFile(filePath);
  });

  router.post('/events/:id/gaestebuch/:entryId/delete', verifyCsrfToken, async (req, res) => {
    const event = await loadAuthorizedEvent(req);
    await dataStore.deleteGuestbookEntry(event.id, String(req.params.entryId ?? ''));
    res.redirect(req.get('referer') || `/admin/events/${event.id}/gaestebuch`);
  });

  return router;
}
