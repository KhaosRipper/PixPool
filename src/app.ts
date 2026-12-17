import path from 'node:path';
import express, { type Express } from 'express';
import session from 'express-session';
import type { AppConfig } from './config/env.js';
import type { AppLogger } from './infrastructure/logger.js';
import type { BackupScheduler } from './infrastructure/scheduler.js';
import type { DataStore } from './infrastructure/storage/dataStore.js';
import { FileSessionStore } from './infrastructure/storage/fileSessionStore.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRateLimiters } from './middleware/rateLimit.js';
import { createSecurityMiddleware } from './middleware/security.js';
import { createAdminRouter } from './modules/admin/admin.router.js';
import { AdminService } from './modules/admin/admin.service.js';
import type { AdminAuthService } from './modules/auth/adminAuth.service.js';
import { createGuestRouter } from './modules/guest/guest.router.js';
import { GuestService } from './modules/guest/guest.service.js';

export interface AppDependencies {
  cfg: AppConfig;
  logger: AppLogger;
  dataStore: DataStore;
  adminAuth: AdminAuthService;
  scheduler: BackupScheduler;
  disableRateLimits?: boolean;
}

export interface PixPoolApp {
  app: Express;
  sessionStore: FileSessionStore;
  close: () => void;
}

export function createApp(deps: AppDependencies): PixPoolApp {
  const { cfg, logger, dataStore, adminAuth, scheduler, disableRateLimits = false } = deps;
  const app = express();

  if (cfg.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.set('view engine', 'ejs');
  app.set('views', cfg.VIEWS_DIR);
  app.disable('x-powered-by');

  app.use(createSecurityMiddleware());
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok', version: cfg.APP_VERSION });
  });

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());

  app.get('/favicon.ico', (_req, res) => {
    res.sendFile(path.join(cfg.PUBLIC_DIR, 'img', 'pixpool-icon.png'));
  });

  app.use(
    express.static(cfg.PUBLIC_DIR, {
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (/\.(css|js)$/.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=300');
        }
      },
    })
  );

  const sessionStore = new FileSessionStore({ dir: cfg.SESSIONS_DIR });

  app.use(
    session({
      name: 'pixpool.sid',
      store: sessionStore,
      secret: cfg.SESSION_SECRET,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: 'auto',
        maxAge: 1000 * 60 * 60 * 24 * 14,
      },
    })
  );

  app.use((_req, res, next) => {
    res.locals.BASE_URL = cfg.BASE_URL;
    res.locals.APP_VERSION = cfg.APP_VERSION;
    next();
  });

  const limiters = createRateLimiters(disableRateLimits);
  const adminService = new AdminService(dataStore, scheduler, cfg);
  const guestService = new GuestService(dataStore, logger);

  app.get('/', (_req, res) => res.redirect('/admin'));
  app.use('/admin', createAdminRouter({ cfg, dataStore, adminAuth, adminService, limiters }));
  app.use(
    '/e/:eventId',
    createGuestRouter({ dataStore, guestService, limiters, disableRateLimits })
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return {
    app,
    sessionStore,
    close: () => {
      sessionStore.stop();
      scheduler.clearAll();
    },
  };
}
