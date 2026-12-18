import { Router } from 'express';
import type { AppConfig } from '../../config/env.js';
import { PLANS } from '../../config/plans.js';
import { ensureCsrfToken } from '../../middleware/csrf.js';

export function createPublicRouter(cfg: AppConfig): Router {
  const router = Router();
  const plans = [PLANS.lite, PLANS.plus, PLANS.premium];

  router.get('/', ensureCsrfToken, (_req, res) => {
    res.render('landing', {
      plans,
      defaultDurationDays: cfg.DEFAULT_EVENT_DURATION_DAYS,
      stripeConfigured: Boolean(
        cfg.STRIPE_SECRET_KEY &&
        (cfg.STRIPE_PRICE_ID_LITE ||
          cfg.STRIPE_PRICE_ID_PLUS ||
          cfg.STRIPE_PRICE_ID_PREMIUM ||
          cfg.STRIPE_PRICE_ID_EVENT)
      ),
    });
  });

  router.get('/buchung/erfolg', (_req, res) => {
    res.render('booking/success');
  });

  router.get('/buchung/abbruch', (_req, res) => {
    res.render('booking/cancel');
  });

  router.get('/impressum', (_req, res) => {
    res.render('legal/impressum');
  });

  router.get('/datenschutz', (_req, res) => {
    res.render('legal/datenschutz');
  });

  router.get('/agb', (_req, res) => {
    res.render('legal/agb', {
      plans,
      defaultDurationDays: cfg.DEFAULT_EVENT_DURATION_DAYS,
    });
  });

  router.get('/avv', (_req, res) => {
    res.render('legal/avv', {
      plans,
      defaultDurationDays: cfg.DEFAULT_EVENT_DURATION_DAYS,
    });
  });

  return router;
}
