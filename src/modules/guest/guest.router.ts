import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import type { EventConfig, GuestSessionState, UploadLimits } from '../../domain/types.js';
import type { AppLogger } from '../../infrastructure/logger.js';
import { classifyFile } from '../../infrastructure/media/fileType.js';
import { streamZip } from '../../infrastructure/media/zipStream.js';
import type { DataStore } from '../../infrastructure/storage/dataStore.js';
import {
  requireGuestAuth,
  requireGuestName,
  validateUuidParam,
  validateUuidValue,
} from '../../middleware/auth.js';
import { formatLockoutMessage, type BruteForceGuard } from '../../middleware/bruteForce.js';
import { ensureCsrfToken, extractCsrfToken, verifyCsrfToken } from '../../middleware/csrf.js';
import type { RateLimiters } from '../../middleware/rateLimit.js';
import { uploadWindowOpen } from '../../shared/eventWindows.js';
import { makeGuestFolderName, sanitizeDisplayName } from '../../shared/sanitize.js';
import { downloadZipSchema } from './guest.schemas.js';
import type { GuestService } from './guest.service.js';

interface EventRequest extends Request {
  event?: EventConfig;
  uploadLimits?: UploadLimits;
}

function guestSessionOf(req: EventRequest): GuestSessionState {
  const eventId = req.event?.id ?? '';
  req.session.events = req.session.events ?? {};
  req.session.events[eventId] = req.session.events[eventId] ?? {};
  return req.session.events[eventId];
}

export interface GuestRouterDeps {
  dataStore: DataStore;
  guestService: GuestService;
  limiters: RateLimiters;
  bruteForce: BruteForceGuard;
  logger: AppLogger;
}

export function createGuestRouter(deps: GuestRouterDeps): Router {
  const { dataStore, guestService, limiters, bruteForce, logger } = deps;
  const router = Router({ mergeParams: true });

  router.use(ensureCsrfToken);
  router.param('photoId', validateUuidParam);

  router.use(async (req: EventRequest, res: Response, next: NextFunction) => {
    const eventId = String(req.params.eventId ?? '');
    if (!validateUuidValue(eventId)) {
      res.status(404).render('error', {
        title: 'Nicht gefunden',
        message: 'Diese Seite existiert nicht.',
      });
      return;
    }
    const event = await dataStore.getEvent(eventId);
    if (!event) {
      res.status(404).render('error', {
        title: 'Event nicht gefunden',
        message: 'Dieser Link ist ungültig oder das Event wurde entfernt.',
      });
      return;
    }
    req.event = event;
    res.locals.event = event;
    res.locals.template = event.template;
    next();
  });

  const storage = multer.diskStorage({
    destination: (req: EventRequest, _file, cb) => {
      void (async () => {
        try {
          const gs = guestSessionOf(req);
          const dir = dataStore.paths(req.event!.id).originalDir(gs.guestFolder ?? 'gast');
          await fs.mkdir(dir, { recursive: true });
          cb(null, dir);
        } catch (err) {
          cb(err as Error, '');
        }
      })();
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  });

  function createUploadMiddleware(limits: UploadLimits) {
    return multer({
      storage,
      limits: {
        fileSize: Math.max(limits.maxImageMb, limits.maxVideoMb) * 1024 * 1024,
        files: limits.maxFiles,
      },
      fileFilter: (_req, file, cb) => {
        cb(null, Boolean(classifyFile(file.originalname)));
      },
    });
  }

  async function discardUploadedFiles(req: Request): Promise<void> {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    await Promise.all(files.map((f) => fs.rm(f.path, { force: true }).catch(() => undefined)));
  }

  router.get('/', (req: EventRequest, res) => {
    const event = req.event!;
    const gs = guestSessionOf(req);
    const pwd = typeof req.query.pwd === 'string' ? req.query.pwd : undefined;

    if (pwd && !gs.authenticated) {
      const ip = req.ip || 'unknown';
      const key = `guest:${ip}:${event.id}`;
      const lockStatus = bruteForce.check([key]);
      if (lockStatus.blocked) {
        res.setHeader('Retry-After', String(lockStatus.retryAfterSeconds));
        res.status(429).render('guest/login', {
          error: formatLockoutMessage(lockStatus.retryAfterSeconds),
          prefillPwd: '',
        });
        return;
      }
      if (guestService.passwordMatches(pwd, event.password)) {
        bruteForce.recordSuccess([key]);
        gs.authenticated = true;
        res.redirect(`/e/${event.id}`);
        return;
      }
      const fail = bruteForce.recordFailure([key]);
      logger.warn(
        { ip, eventId: event.id, locked: fail.locked, retryAfterSeconds: fail.retryAfterSeconds },
        'Fehlgeschlagener Gast-Login (Link-Passwort)'
      );
      if (fail.locked) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        res.status(429).render('guest/login', {
          error: formatLockoutMessage(fail.retryAfterSeconds),
          prefillPwd: '',
        });
        return;
      }
      res.status(401).render('guest/login', { error: 'Falsches Passwort.', prefillPwd: '' });
      return;
    }

    if (!gs.authenticated) {
      res.render('guest/login', { error: null, prefillPwd: '' });
      return;
    }
    if (!gs.guestName) {
      res.render('guest/name', { error: null });
      return;
    }
    res.render('guest/menu', { guestName: gs.guestName });
  });

  router.post('/login', limiters.loginLimiter, verifyCsrfToken, (req: EventRequest, res) => {
    const event = req.event!;
    const gs = guestSessionOf(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const ip = req.ip || 'unknown';
    const key = `guest:${ip}:${event.id}`;
    const lockStatus = bruteForce.check([key]);
    if (lockStatus.blocked) {
      res.setHeader('Retry-After', String(lockStatus.retryAfterSeconds));
      res.status(429).render('guest/login', {
        error: formatLockoutMessage(lockStatus.retryAfterSeconds),
        prefillPwd: '',
      });
      return;
    }
    if (guestService.passwordMatches(body.password, event.password)) {
      bruteForce.recordSuccess([key]);
      gs.authenticated = true;
      res.redirect(`/e/${event.id}`);
      return;
    }
    const fail = bruteForce.recordFailure([key]);
    logger.warn(
      { ip, eventId: event.id, locked: fail.locked, retryAfterSeconds: fail.retryAfterSeconds },
      'Fehlgeschlagener Gast-Login'
    );
    if (fail.locked) {
      res.setHeader('Retry-After', String(fail.retryAfterSeconds));
      res.status(429).render('guest/login', {
        error: formatLockoutMessage(fail.retryAfterSeconds),
        prefillPwd: '',
      });
      return;
    }
    res.status(401).render('guest/login', { error: 'Falsches Passwort.', prefillPwd: '' });
  });

  router.post('/name', requireGuestAuth, verifyCsrfToken, async (req: EventRequest, res) => {
    const event = req.event!;
    const gs = guestSessionOf(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const first = sanitizeDisplayName(body.firstName);
    const last = sanitizeDisplayName(body.lastName);
    if (!first || !last) {
      res.render('guest/name', { error: 'Bitte Vor- und Nachname angeben.' });
      return;
    }
    const displayName = `${first} ${last}`;
    const folderName = makeGuestFolderName(displayName);
    gs.guestName = displayName;
    gs.guestFolder = folderName;

    const paths = dataStore.paths(event.id);
    await Promise.all([
      fs.mkdir(paths.originalDir(folderName), { recursive: true }),
      fs.mkdir(paths.thumbsDir(folderName), { recursive: true }),
    ]);

    res.redirect(`/e/${event.id}`);
  });

  router.post('/logout-name', requireGuestAuth, verifyCsrfToken, (req: EventRequest, res) => {
    const gs = guestSessionOf(req);
    delete gs.guestName;
    delete gs.guestFolder;
    res.redirect(`/e/${req.event!.id}`);
  });

  router.get('/upload', requireGuestName, async (req: EventRequest, res) => {
    const open = uploadWindowOpen(req.event!);
    const limits = await dataStore.getUploadLimits();
    res.render('guest/upload', { open, ...limits });
  });

  router.post(
    '/upload',
    requireGuestName,
    limiters.uploadLimiter,
    (req: EventRequest, res, next) => {
      if (uploadWindowOpen(req.event!)) {
        next();
        return;
      }
      res.status(403).render('error', {
        title: 'Upload nicht möglich',
        message: 'Das Upload-Zeitfenster für dieses Event ist derzeit geschlossen.',
      });
    },
    async (req: EventRequest, res, next) => {
      const limits = await dataStore.getUploadLimits();
      req.uploadLimits = limits;
      createUploadMiddleware(limits).array('photos', limits.maxFiles)(req, res, (err) => {
        if (err) {
          let msg = err instanceof Error ? err.message : String(err);
          const code = (err as { code?: string }).code;
          if (code === 'LIMIT_FILE_SIZE') {
            msg = `Eine Datei überschreitet das maximale Upload-Limit (Bilder max. ${limits.maxImageMb} MB, Videos max. ${limits.maxVideoMb} MB).`;
          } else if (code === 'LIMIT_FILE_COUNT') {
            msg = `Höchstens ${limits.maxFiles} ${limits.maxFiles === 1 ? 'Datei' : 'Dateien'} pro Upload erlaubt.`;
          }
          res.status(400).render('guest/upload', {
            open: uploadWindowOpen(req.event!),
            ...limits,
            error: `Fehler beim Hochladen: ${msg}`,
          });
          return;
        }
        next();
      });
    },
    async (req, _res, next) => {
      const sent = extractCsrfToken(req);
      if (!sent || sent !== req.session.csrfToken) {
        await discardUploadedFiles(req);
      }
      next();
    },
    verifyCsrfToken,
    async (req: EventRequest, res) => {
      const gs = guestSessionOf(req);
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      const result = await guestService.processUploadedFiles(
        req.event!,
        {
          guestName: gs.guestName ?? 'Gast',
          guestFolder: gs.guestFolder ?? 'gast',
        },
        files,
        req.uploadLimits!
      );
      res.render('guest/upload-result', result);
    }
  );

  router.get('/gallery', requireGuestName, async (req: EventRequest, res) => {
    const event = req.event!;
    const now = new Date();
    const win = event.visibilityWindow;
    if (win.start && now < new Date(win.start)) {
      res.render('guest/gallery-closed', {
        message: 'Die Galerie ist noch nicht freigeschaltet. Bitte später erneut vorbeischauen.',
      });
      return;
    }
    if (win.end && now > new Date(win.end)) {
      res.render('guest/gallery-closed', {
        message:
          'Dieses Event ist beendet. Bitte wende dich an den Gastgeber, falls du Fragen hast.',
      });
      return;
    }

    const viewerFolder = guestSessionOf(req).guestFolder ?? '';
    const photos = await guestService.getGalleryPhotos(event, viewerFolder);
    res.render('guest/gallery', {
      photos,
      showNames: event.showUploaderNames,
    });
  });

  router.post(
    '/photos/:photoId/like',
    requireGuestName,
    verifyCsrfToken,
    async (req: EventRequest, res) => {
      const event = req.event!;
      const photoId = String(req.params.photoId ?? '');
      const photo = await dataStore.getPhoto(event.id, photoId);
      if (!photo || photo.status !== 'approved') {
        res.status(404).json({ error: 'Foto nicht gefunden.' });
        return;
      }
      const gs = guestSessionOf(req);
      const result = await dataStore.toggleLike(event.id, photoId, gs.guestFolder ?? '');
      res.json(result);
    }
  );

  router.get('/media/:photoId/:variant', requireGuestName, async (req: EventRequest, res) => {
    const event = req.event!;
    const photoId = String(req.params.photoId ?? '');
    const variant = String(req.params.variant ?? '');
    if (variant !== 'thumb' && variant !== 'original') {
      res.status(404).end();
      return;
    }
    const photo = await dataStore.getPhoto(event.id, photoId);
    if (!photo || photo.status !== 'approved') {
      res.status(404).end();
      return;
    }
    const paths = dataStore.paths(event.id);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    if (variant === 'thumb' && photo.thumbFilename) {
      res.sendFile(path.join(paths.thumbsDir(photo.guestFolder), photo.thumbFilename));
      return;
    }
    res.sendFile(path.join(paths.originalDir(photo.guestFolder), photo.storedFilename));
  });

  router.get('/photos/:photoId/download', requireGuestName, async (req: EventRequest, res) => {
    const event = req.event!;
    const photo = await dataStore.getPhoto(event.id, String(req.params.photoId ?? ''));
    if (!photo || photo.status !== 'approved') {
      res.status(404).end();
      return;
    }
    const paths = dataStore.paths(event.id);
    res.download(
      path.join(paths.originalDir(photo.guestFolder), photo.storedFilename),
      photo.originalFilename
    );
  });

  router.post(
    '/download-zip',
    requireGuestName,
    limiters.zipLimiter,
    verifyCsrfToken,
    async (req: EventRequest, res) => {
      const event = req.event!;
      const parsed = downloadZipSchema.safeParse(req.body ?? {});
      const ids = parsed.success ? parsed.data.photoIds : [];
      const files = await guestService.buildApprovedZipEntries(event.id, ids);
      if (files.length === 0) {
        res.status(400).send('Keine gültigen Fotos ausgewählt.');
        return;
      }
      await streamZip(res, `${event.name.replace(/[^a-z0-9]+/gi, '_')}_auswahl.zip`, files);
    }
  );

  router.get(
    '/download-all',
    requireGuestName,
    limiters.zipLimiter,
    async (req: EventRequest, res) => {
      const event = req.event!;
      const files = await guestService.buildApprovedZipEntries(event.id);
      if (files.length === 0) {
        res.status(400).send('Es gibt noch keine freigegebenen Fotos.');
        return;
      }
      await streamZip(res, `${event.name.replace(/[^a-z0-9]+/gi, '_')}_alle.zip`, files);
    }
  );

  return router;
}
