import express, { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { AppLogger } from '../../infrastructure/logger.js';
import { ensureCsrfToken, verifyCsrfToken } from '../../middleware/csrf.js';
import type { RateLimiters } from '../../middleware/rateLimit.js';
import { createCheckoutSchema } from './billing.schemas.js';
import type { BillingService } from './billing.service.js';

const stripeSignatureSchema = z.string().trim().min(1);

export function createStripeWebhookRouter(
  billingService: BillingService,
  cfg: AppConfig,
  logger: AppLogger
): Router {
  const router = Router();

  router.post('/', express.raw({ type: 'application/json' }), async (req, res) => {
    if (!cfg.STRIPE_WEBHOOK_SECRET) {
      res.status(503).json({ error: 'Stripe Webhook Secret ist nicht konfiguriert.' });
      return;
    }

    const sigParsed = stripeSignatureSchema.safeParse(req.headers['stripe-signature']);
    if (!sigParsed.success || !Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: 'Fehlende oder ungültige Stripe-Signatur.' });
      return;
    }

    let stripeEvent;
    try {
      stripeEvent = billingService.verifyAndConstructEvent(req.body, sigParsed.data);
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Stripe-Webhook-Signaturprüfung fehlgeschlagen'
      );
      res.status(400).json({ error: 'Ungültige Stripe-Signatur.' });
      return;
    }

    await billingService.processStripeEvent(stripeEvent);
    res.status(200).json({ received: true });
  });

  return router;
}

export function createBillingRouter(
  billingService: BillingService,
  limiters: RateLimiters
): Router {
  const router = Router();
  router.use(ensureCsrfToken);

  router.post('/create-checkout', limiters.loginLimiter, verifyCsrfToken, async (req, res) => {
    const parsed = createCheckoutSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).render('error', {
        title: 'Ungültige Anfrage',
        message: parsed.error.issues[0]?.message ?? 'Ungültige Checkout-Daten.',
      });
      return;
    }

    const url = await billingService.createCheckoutSession(parsed.data.plan, parsed.data.email);
    res.redirect(303, url);
  });

  return router;
}
