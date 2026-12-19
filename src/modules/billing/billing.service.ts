import crypto from 'node:crypto';
import Stripe from 'stripe';
import type { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import { addMonths, higherPlan, isValidPlanId, type PlanId, PLANS } from '../../config/plans.js';
import { TEMPLATES } from '../../config/templates.js';
import type { AppLogger } from '../../infrastructure/logger.js';
import type { MailService } from '../../infrastructure/mail/mailService.js';
import type { DataStore } from '../../infrastructure/storage/dataStore.js';
import { AppError } from '../../middleware/errorHandler.js';
import { stripControlChars } from '../../shared/sanitize.js';
import type { AdminService } from '../admin/admin.service.js';
import type { CustomerAuthService } from '../auth/customerAuth.service.js';
import { stripeCheckoutCompletedSessionSchema } from './billing.schemas.js';

export interface StripeClientLike {
  checkout: {
    sessions: {
      create: (
        params: Stripe.Checkout.SessionCreateParams
      ) => Promise<Pick<Stripe.Checkout.Session, 'id' | 'url'>>;
    };
  };
  webhooks: {
    constructEvent: (
      payload: string | Buffer,
      header: string | Buffer | Array<string>,
      secret: string
    ) => Stripe.Event;
  };
}

export interface BillingServiceDeps {
  cfg: AppConfig;
  dataStore: DataStore;
  adminService: AdminService;
  customerAuth: CustomerAuthService;
  mailService: MailService;
  logger: AppLogger;
  stripeClient?: StripeClientLike;
}

export class BillingService {
  private readonly stripe: StripeClientLike | null;
  private webhookQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: BillingServiceDeps) {
    if (deps.stripeClient) {
      this.stripe = deps.stripeClient;
    } else if (deps.cfg.STRIPE_SECRET_KEY) {
      this.stripe = new Stripe(deps.cfg.STRIPE_SECRET_KEY);
    } else {
      this.stripe = null;
    }
  }

  private getPriceIdForPlan(plan: PlanId): string | null {
    const { cfg } = this.deps;
    switch (plan) {
      case 'lite':
        return cfg.STRIPE_PRICE_ID_LITE ?? cfg.STRIPE_PRICE_ID_EVENT;
      case 'plus':
        return cfg.STRIPE_PRICE_ID_PLUS;
      case 'premium':
        return cfg.STRIPE_PRICE_ID_PREMIUM;
    }
  }

  private resolvePlanFromSession(
    session: z.infer<typeof stripeCheckoutCompletedSessionSchema>
  ): PlanId {
    const metaPlan = session.metadata?.plan;
    if (isValidPlanId(metaPlan)) {
      return metaPlan;
    }

    const priceId = session.line_items?.data?.[0]?.price?.id;
    const { cfg } = this.deps;
    if (priceId) {
      if (priceId === cfg.STRIPE_PRICE_ID_PREMIUM) return 'premium';
      if (priceId === cfg.STRIPE_PRICE_ID_PLUS) return 'plus';
      if (priceId === cfg.STRIPE_PRICE_ID_LITE || priceId === cfg.STRIPE_PRICE_ID_EVENT) {
        return 'lite';
      }
    }
    return 'lite';
  }

  async createCheckoutSession(plan: PlanId, customerEmail?: string): Promise<string> {
    const { cfg } = this.deps;
    const priceId = this.getPriceIdForPlan(plan);
    if (!this.stripe || !priceId) {
      throw new AppError(
        503,
        'Zahlung nicht konfiguriert',
        `Stripe Checkout ist für das Paket „${PLANS[plan].name}“ aktuell nicht konfiguriert.`
      );
    }

    const session = await this.stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ price: priceId, quantity: 1 }],
      metadata: { plan },
      invoice_creation: { enabled: true },
      automatic_tax: { enabled: false },
      ...(customerEmail ? { customer_email: customerEmail } : {}),
      success_url: `${cfg.BASE_URL}/buchung/erfolg`,
      cancel_url: `${cfg.BASE_URL}/buchung/abbruch`,
    });

    if (!session.url) {
      throw new Error('Stripe hat keine Checkout-URL zurückgegeben.');
    }
    return session.url;
  }

  verifyAndConstructEvent(rawBody: Buffer, signature: string): Stripe.Event {
    const secret = this.deps.cfg.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
      throw new AppError(
        503,
        'Webhook nicht konfiguriert',
        'Stripe Webhook Secret ist nicht konfiguriert.'
      );
    }
    const webhookApi = this.stripe?.webhooks ?? Stripe.webhooks;
    return webhookApi.constructEvent(rawBody, signature, secret);
  }

  processStripeEvent(
    event: Stripe.Event
  ): Promise<{ duplicate?: boolean; ignored?: boolean; userId?: string; eventId?: string }> {
    if (event.type !== 'checkout.session.completed') {
      return Promise.resolve({ ignored: true });
    }

    const task = () => this.handleCheckoutCompleted(event.data.object);
    const next = this.webhookQueue.then(task, task);
    this.webhookQueue = next.catch(() => undefined);
    return next;
  }

  private async handleCheckoutCompleted(
    rawSession: unknown
  ): Promise<{ duplicate?: boolean; userId: string; eventId?: string }> {
    const parsed = stripeCheckoutCompletedSessionSchema.safeParse(rawSession);
    if (!parsed.success) {
      throw new Error(`Ungültiges Stripe-Session-Payload: ${parsed.error.message}`);
    }

    const session = parsed.data;
    const { cfg, dataStore, adminService, customerAuth, mailService, logger } = this.deps;

    const existingSessionUser = await dataStore.getUserByStripeSessionId(session.id);
    if (existingSessionUser) {
      logger.info({ sessionId: session.id }, 'Doppelter Stripe-Webhook ignoriert (Idempotenz)');
      return { duplicate: true, userId: existingSessionUser.id };
    }

    const rawEmail = session.customer_details?.email ?? session.customer_email;
    if (!rawEmail) {
      throw new Error('Keine Kunden-E-Mail in abgeschlossener Stripe-Session vorhanden.');
    }

    const planId = this.resolvePlanFromSession(session);
    const planDef = PLANS[planId];

    const email = rawEmail.trim().toLowerCase();
    const cleanName = session.customer_details?.name
      ? stripControlChars(session.customer_details.name).trim().slice(0, 80) || undefined
      : undefined;
    const stripeCustomerId =
      typeof session.customer === 'string' ? session.customer : session.customer?.id || undefined;

    const { rawToken, tokenHash, expiresAt: tokenExpiresAt } = customerAuth.generateSetupToken(7);
    const nowDate = new Date();

    const existingUser = await dataStore.getUserByEmail(email);
    const isExtension = Boolean(existingUser);
    const hasExistingPassword = Boolean(existingUser?.passwordHash);
    let user;
    let targetEvent;
    if (!existingUser) {
      const expiresAt = addMonths(nowDate, planDef.durationMonths).toISOString();
      user = await dataStore.createUser({
        email,
        ...(cleanName ? { name: cleanName } : {}),
        ...(stripeCustomerId ? { stripeCustomerId } : {}),
        stripeSessionId: session.id,
        processedStripeSessionIds: [session.id],
        setupTokenHash: tokenHash,
        setupTokenExpiresAt: tokenExpiresAt,
        plan: planDef.id,
        maxEvents: 1,
        maxPhotos: planDef.maxPhotos,
        maxVideoMinutes: planDef.maxVideoMinutes,
        expiresAt,
      });
      const defaultEventName = cleanName ? `Event von ${cleanName}` : 'Mein Event';
      targetEvent = await adminService.createEvent({
        name: defaultEventName,
        template: TEMPLATES[0]?.id ?? 'elegant-wedding',
        password: crypto.randomBytes(4).toString('hex'),
        ownerId: user.id,
      });
    } else {
      const existingExpiryMs = new Date(existingUser.expiresAt).getTime();
      const baseDate =
        Number.isFinite(existingExpiryMs) && existingExpiryMs > nowDate.getTime()
          ? new Date(existingExpiryMs)
          : nowDate;
      const expiresAt = addMonths(baseDate, planDef.durationMonths).toISOString();
      const processedIds = Array.from(
        new Set([
          ...(existingUser.processedStripeSessionIds ?? [existingUser.stripeSessionId]),
          session.id,
        ])
      );
      const combinedMaxPhotos =
        existingUser.maxPhotos === null || planDef.maxPhotos === null
          ? null
          : existingUser.maxPhotos + planDef.maxPhotos;
      user = await dataStore.updateUser(existingUser.id, {
        ...(cleanName ? { name: cleanName } : {}),
        ...(stripeCustomerId ? { stripeCustomerId } : {}),
        stripeSessionId: session.id,
        processedStripeSessionIds: processedIds,
        ...(existingUser.passwordHash
          ? {}
          : { setupTokenHash: tokenHash, setupTokenExpiresAt: tokenExpiresAt }),
        plan: higherPlan(existingUser.plan, planDef.id),
        maxEvents: 1,
        maxPhotos: combinedMaxPhotos,
        maxVideoMinutes: existingUser.maxVideoMinutes + planDef.maxVideoMinutes,
        expiresAt,
      });
      const existingEvents = await dataStore.getEventsByOwner(user.id);
      if (existingEvents[0]) {
        targetEvent = existingEvents[0];
      } else {
        const defaultEventName = user.name ? `Event von ${user.name}` : 'Mein Event';
        targetEvent = await adminService.createEvent({
          name: defaultEventName,
          template: TEMPLATES[0]?.id ?? 'elegant-wedding',
          password: crypto.randomBytes(4).toString('hex'),
          ownerId: user.id,
        });
      }
    }

    const setupUrl = user.passwordHash
      ? `${cfg.BASE_URL}/admin/login`
      : `${cfg.BASE_URL}/setup-account?token=${rawToken}`;

    try {
      await mailService.sendAccountSetupEmail({
        to: user.email,
        ...(user.name ? { name: user.name } : {}),
        setupUrl,
        eventName: targetEvent.name,
        guestPassword: targetEvent.password,
        expiresAt: user.expiresAt,
        planName: planDef.name,
        priceFormatted: planDef.priceFormatted,
        durationMonths: planDef.durationMonths,
        maxPhotos: user.maxPhotos,
        maxVideoMinutes: user.maxVideoMinutes,
        isExtension,
        hasExistingPassword,
      });
    } catch (err) {
      logger.error(
        { userId: user.id, err: err instanceof Error ? err.message : String(err) },
        'Versand der Setup-E-Mail fehlgeschlagen'
      );
    }

    logger.info(
      { userId: user.id, eventId: targetEvent.id, sessionId: session.id, plan: planDef.id },
      'Kunden-Account und Standard-Event nach Stripe-Zahlung erstellt'
    );

    return { userId: user.id, eventId: targetEvent.id };
  }
}
