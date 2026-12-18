import path from 'node:path';
import express, { type Express } from 'express';
import session from 'express-session';
import type { AppConfig } from './config/env.js';
import type { AppLogger } from './infrastructure/logger.js';
import { MailService } from './infrastructure/mail/mailService.js';
import type { BackupScheduler } from './infrastructure/scheduler.js';
import type { DataStore } from './infrastructure/storage/dataStore.js';
import { FileSessionStore } from './infrastructure/storage/fileSessionStore.js';
import { BruteForceGuard } from './middleware/bruteForce.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRateLimiters } from './middleware/rateLimit.js';
import { createSecurityMiddleware } from './middleware/security.js';
import { createAdminRouter } from './modules/admin/admin.router.js';
import { AdminService } from './modules/admin/admin.service.js';
import type { AdminAuthService } from './modules/auth/adminAuth.service.js';
import { CustomerAuthService } from './modules/auth/customerAuth.service.js';
import { createPasswordResetRouter } from './modules/auth/passwordReset.router.js';
import { createSetupRouter } from './modules/auth/setup.router.js';
import {
  createBillingRouter,
  createStripeWebhookRouter,
} from './modules/billing/billing.router.js';
import { BillingService, type StripeClientLike } from './modules/billing/billing.service.js';
import { createGuestRouter } from './modules/guest/guest.router.js';
import { GuestService } from './modules/guest/guest.service.js';
import { createPublicRouter } from './modules/public/public.router.js';

export interface AppDependencies {
  cfg: AppConfig;
  logger: AppLogger;
  dataStore: DataStore;
  adminAuth: AdminAuthService;
  scheduler: BackupScheduler;
  mailService?: MailService;
  stripeClient?: StripeClientLike;
  bruteForce?: BruteForceGuard;
  disableRateLimits?: boolean;
}

export interface PixPoolApp {
  app: Express;
  sessionStore: FileSessionStore;
  close: () => void;
}

export function createApp(deps: AppDependencies): PixPoolApp {
  const {
    cfg,
    logger,
    dataStore,
    adminAuth,
    scheduler,
    mailService = new MailService(cfg, logger),
    stripeClient,
    bruteForce: customBruteForce,
    disableRateLimits = false,
  } = deps;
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

  const limiters = createRateLimiters(disableRateLimits);
  const bruteForce = customBruteForce ?? new BruteForceGuard({ disabled: disableRateLimits });
  const adminService = new AdminService(dataStore, scheduler, cfg);
  const customerAuth = new CustomerAuthService(dataStore);
  const guestService = new GuestService(dataStore, logger);
  const billingService = new BillingService({
    cfg,
    dataStore,
    adminService,
    customerAuth,
    mailService,
    logger,
    ...(stripeClient ? { stripeClient } : {}),
  });

  // Stripe-Webhook VOR express.json() / express.urlencoded() registrieren (Roh-Body für Signaturprüfung)
  app.use('/api/webhooks/stripe', createStripeWebhookRouter(billingService, cfg, logger));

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

  app.use('/', createPublicRouter(cfg));
  app.use('/setup-account', createSetupRouter({ customerAuth, limiters, bruteForce, logger }));
  app.use(
    '/',
    createPasswordResetRouter({ cfg, customerAuth, mailService, limiters, bruteForce, logger })
  );
  app.use('/api/billing', createBillingRouter(billingService, limiters));
  app.use(
    '/admin',
    createAdminRouter({
      cfg,
      dataStore,
      adminAuth,
      customerAuth,
      adminService,
      limiters,
      bruteForce,
      logger,
    })
  );
  app.use(
    '/e/:eventId',
    createGuestRouter({ dataStore, guestService, limiters, bruteForce, logger })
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
