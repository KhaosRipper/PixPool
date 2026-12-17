import crypto from 'node:crypto';
import path from 'node:path';
import { Router, type Response } from 'express';
import { UPLOAD_LIMITS_BOUNDS, type AppConfig } from '../../config/env.js';
import { getTemplateLabel, TEMPLATES } from '../../config/templates.js';
import { streamZip } from '../../infrastructure/media/zipStream.js';
import type { DataStore } from '../../infrastructure/storage/dataStore.js';
import {
  requireAdmin,
  validateGuestFolderParam,
  validateUuidParam,
} from '../../middleware/auth.js';
import { ensureCsrfToken, verifyCsrfToken } from '../../middleware/csrf.js';
import type { RateLimiters } from '../../middleware/rateLimit.js';
import type { AdminAuthService } from '../auth/adminAuth.service.js';
import {
  bulkActionSchema,
  domainSchema,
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

export interface AdminRouterDeps {
  cfg: AppConfig;
  dataStore: DataStore;
  adminAuth: AdminAuthService;
  adminService: AdminService;
  limiters: RateLimiters;
}

export function createAdminRouter(deps: AdminRouterDeps): Router {
  const { cfg, dataStore, adminAuth, adminService, limiters } = deps;
  const router = Router();

  router.use(ensureCsrfToken);
  router.use((_req, res, next) => {
    res.locals.templateLabel = getTemplateLabel;
    res.locals.statusLabel = (status: string) => STATUS_LABELS[status] ?? status;
    next();
  });

  router.param('id', validateUuidParam);
  router.param('photoId', validateUuidParam);
  router.param('guestFolder', validateGuestFolderParam);

  router.get('/login', (req, res) => {
    if (req.session.isAdmin) {
      res.redirect('/admin');
      return;
    }
    res.render('admin/login', { error: null });
  });

  router.post('/login', limiters.loginLimiter, verifyCsrfToken, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const valid = await adminAuth.verifyPassword(body.password);
    if (valid) {
      req.session.regenerate((err) => {
        if (err) {
          res
            .status(500)
            .render('error', { title: 'Fehler', message: 'Anmeldung fehlgeschlagen.' });
          return;
        }
        req.session.isAdmin = true;
        res.redirect('/admin');
      });
      return;
    }
    res.render('admin/login', { error: 'Falsches Passwort.' });
  });

  router.post('/logout', requireAdmin, verifyCsrfToken, (req, res) => {
    req.session.destroy(() => res.redirect('/admin/login'));
  });

  router.use(requireAdmin);

  router.get('/', async (_req, res) => {
    const events = await adminService.listEventsWithStats();
    res.render('admin/dashboard', { events });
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

  router.get('/einstellungen', async (_req, res) => {
    await renderSettings(res);
  });

  router.post(
    '/einstellungen/domain',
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

  router.get('/events/new', (_req, res) => {
    res.render('admin/event-form', {
      mode: 'create',
      event: {
        name: '',
        template: TEMPLATES[0]?.id ?? 'elegant-wedding',
        password: crypto.randomBytes(4).toString('hex'),
        uploadWindow: { start: '', end: '' },
        visibilityWindow: { start: '', end: '' },
        showUploaderNames: false,
        autoApprove: false,
        backup: { enabled: false, intervalHours: 24 },
      },
      templates: TEMPLATES,
    });
  });

  router.post('/events', verifyCsrfToken, async (req, res) => {
    const event = await adminService.createEvent(
      parseEventForm((req.body ?? {}) as Record<string, unknown>)
    );
    res.redirect(`/admin/events/${event.id}`);
  });

  router.get('/events/:id', async (req, res) => {
    const id = String(req.params.id ?? '');
    const event = await dataStore.getEvent(id);
    if (!event) {
      res
        .status(404)
        .render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
      return;
    }
    const payload = await adminService.getEventEditPayload(event);
    res.render('admin/event-form', {
      mode: 'edit',
      event,
      templates: TEMPLATES,
      ...payload,
    });
  });

  router.get('/events/:id/print', async (req, res) => {
    const id = String(req.params.id ?? '');
    const event = await dataStore.getEvent(id);
    if (!event) {
      res
        .status(404)
        .render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
      return;
    }
    const payload = await adminService.getEventPrintPayload(event);
    res.render('admin/event-print', {
      event,
      template: event.template,
      ...payload,
    });
  });

  router.get('/events/:id/nfc.ndef', async (req, res) => {
    const id = String(req.params.id ?? '');
    const event = await dataStore.getEvent(id);
    if (!event) {
      res
        .status(404)
        .render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
      return;
    }
    const ndefBuffer = adminService.getEventNdefBuffer(event);
    res.setHeader('Content-Type', 'application/vnd.nfc.ndef');
    res.setHeader('Content-Disposition', 'attachment; filename="pixpool-nfc.ndef"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(ndefBuffer);
  });

  router.post('/events/:id', verifyCsrfToken, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!(await dataStore.getEvent(id))) {
      res
        .status(404)
        .render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
      return;
    }
    const event = await adminService.updateEvent(
      id,
      parseEventForm((req.body ?? {}) as Record<string, unknown>)
    );
    res.redirect(`/admin/events/${event.id}`);
  });

  router.post('/events/:id/delete', verifyCsrfToken, async (req, res) => {
    await adminService.deleteEvent(String(req.params.id ?? ''));
    res.redirect('/admin');
  });

  router.post('/events/:id/backup-now', verifyCsrfToken, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!(await dataStore.getEvent(id))) {
      res
        .status(404)
        .render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
      return;
    }
    await dataStore.backupEvent(id);
    res.redirect(`/admin/events/${id}`);
  });

  router.get('/events/:id/moderate', async (req, res) => {
    const id = String(req.params.id ?? '');
    const event = await dataStore.getEvent(id);
    if (!event) {
      res
        .status(404)
        .render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
      return;
    }
    const guestGroups = await adminService.getGroupedPhotos(event.id);
    res.render('admin/moderate', { event, guestGroups });
  });

  router.post('/events/:id/photos/:photoId/approve', verifyCsrfToken, async (req, res) => {
    const id = String(req.params.id ?? '');
    await dataStore.updatePhotoStatus(id, String(req.params.photoId ?? ''), 'approved');
    res.redirect(req.get('referer') || `/admin/events/${id}/moderate`);
  });

  router.post('/events/:id/photos/:photoId/reject', verifyCsrfToken, async (req, res) => {
    const id = String(req.params.id ?? '');
    await dataStore.updatePhotoStatus(id, String(req.params.photoId ?? ''), 'rejected');
    res.redirect(req.get('referer') || `/admin/events/${id}/moderate`);
  });

  router.post('/events/:id/photos/:photoId/delete', verifyCsrfToken, async (req, res) => {
    const id = String(req.params.id ?? '');
    await dataStore.deletePhoto(id, String(req.params.photoId ?? ''));
    res.redirect(req.get('referer') || `/admin/events/${id}/moderate`);
  });

  router.post('/events/:id/bulk', verifyCsrfToken, async (req, res) => {
    const id = String(req.params.id ?? '');
    const parsed = bulkActionSchema.safeParse(req.body ?? {});
    if (parsed.success && parsed.data.photoIds.length > 0) {
      const { action, photoIds } = parsed.data;
      if (action === 'approve') await dataStore.updatePhotosStatusBulk(id, photoIds, 'approved');
      else if (action === 'reject')
        await dataStore.updatePhotosStatusBulk(id, photoIds, 'rejected');
      else await dataStore.deletePhotosBulk(id, photoIds);
    }
    res.redirect(req.get('referer') || `/admin/events/${id}/moderate`);
  });

  router.get('/events/:id/media/:photoId/:variant', async (req, res) => {
    const id = String(req.params.id ?? '');
    const photoId = String(req.params.photoId ?? '');
    const variant = String(req.params.variant ?? '');
    if (variant !== 'thumb' && variant !== 'original') {
      res.status(404).end();
      return;
    }
    const photo = await dataStore.getPhoto(id, photoId);
    if (!photo) {
      res.status(404).end();
      return;
    }
    const paths = dataStore.paths(id);
    if (variant === 'thumb' && photo.thumbFilename) {
      res.sendFile(path.join(paths.thumbsDir(photo.guestFolder), photo.thumbFilename));
      return;
    }
    res.sendFile(path.join(paths.originalDir(photo.guestFolder), photo.storedFilename));
  });

  router.get('/events/:id/download-all', limiters.zipLimiter, async (req, res) => {
    const id = String(req.params.id ?? '');
    const event = await dataStore.getEvent(id);
    if (!event) {
      res
        .status(404)
        .render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
      return;
    }
    const files = await adminService.buildAllEventZipEntries(id);
    await streamZip(res, `${event.name.replace(/[^a-z0-9]+/gi, '_')}_alle.zip`, files);
  });

  router.get('/events/:id/download-guest/:guestFolder', limiters.zipLimiter, async (req, res) => {
    const id = String(req.params.id ?? '');
    const guestFolder = String(req.params.guestFolder ?? '');
    const payload = await adminService.buildGuestZipEntries(id, guestFolder);
    if (!payload) {
      res.status(404).send('Keine Fotos gefunden.');
      return;
    }
    await streamZip(res, `${payload.guestName.replace(/[^a-z0-9]+/gi, '_')}.zip`, payload.files);
  });

  return router;
}
