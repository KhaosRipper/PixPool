import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import Stripe from 'stripe';
import request from 'supertest';
import { createApp, type PixPoolApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { createLogger } from '../../src/infrastructure/logger.js';
import { MailService } from '../../src/infrastructure/mail/mailService.js';
import { BackupScheduler } from '../../src/infrastructure/scheduler.js';
import { DataStore } from '../../src/infrastructure/storage/dataStore.js';
import { BruteForceGuard } from '../../src/middleware/bruteForce.js';
import { AdminAuthService } from '../../src/modules/auth/adminAuth.service.js';
import { CustomerAuthService } from '../../src/modules/auth/customerAuth.service.js';
import type { StripeClientLike } from '../../src/modules/billing/billing.service.js';
import { uploadWindowOpen } from '../../src/shared/eventWindows.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixpool-mt-'));
const WEBHOOK_SECRET = 'whsec_test_pixpool_secret_123456';
let appCtx: PixPoolApp;
let testCfg: ReturnType<typeof loadConfig>;
let testLogger: ReturnType<typeof createLogger>;
let dataStore: DataStore;
let scheduler: BackupScheduler;
let mailService: MailService;
let checkoutCreateCalls: Array<Record<string, unknown>> = [];

function extractCsrf(html: string): string {
  const match = html.match(/name="_csrf" value="([^"]+)"/);
  assert.ok(match?.[1], 'CSRF token missing in HTML');
  return match[1];
}

function makeSyntheticMp4(seconds: number): Buffer {
  const makeBox = (type: string, payload: Buffer): Buffer => {
    const hdr = Buffer.alloc(8);
    hdr.writeUInt32BE(8 + payload.length, 0);
    hdr.write(type, 4, 4, 'ascii');
    return Buffer.concat([hdr, payload]);
  };
  const ftyp = makeBox('ftyp', Buffer.from('isom\0\0\x02\0isomiso2mp41', 'latin1'));
  const mvhd = Buffer.alloc(100);
  mvhd[0] = 0;
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(Math.round(seconds * 1000), 16);
  const moov = makeBox('moov', makeBox('mvhd', mvhd));
  return Buffer.concat([ftyp, moov]);
}

function buildSignedCheckoutEvent(session: {
  id: string;
  email: string;
  name?: string;
  customer?: string;
  plan?: string;
  priceId?: string;
}): { payload: string; signature: string } {
  const payload = JSON.stringify({
    id: `evt_${session.id}`,
    object: 'event',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: session.id,
        object: 'checkout.session',
        customer: session.customer ?? `cus_${session.id}`,
        customer_details: {
          email: session.email,
          name: session.name ?? null,
        },
        ...(session.plan ? { metadata: { plan: session.plan } } : {}),
        ...(session.priceId ? { line_items: { data: [{ price: { id: session.priceId } }] } } : {}),
      },
    },
  });
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload,
    secret: WEBHOOK_SECRET,
  });
  return { payload, signature };
}

before(async () => {
  const cfg = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: tmpDir,
    ADMIN_PASSWORD: 'SuperSecretAdminPassword!',
    SESSION_SECRET: 'multitenancy-test-secret-at-least-32-chars',
    BASE_URL: 'http://localhost:3005',
    STRIPE_SECRET_KEY: 'sk_test_mock_key',
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    STRIPE_PRICE_ID_LITE: 'price_test_lite',
    STRIPE_PRICE_ID_PLUS: 'price_test_plus',
    STRIPE_PRICE_ID_PREMIUM: 'price_test_premium',
    DEFAULT_EVENT_DURATION_DAYS: '60',
  });
  const logger = createLogger('silent');
  testCfg = cfg;
  testLogger = logger;
  dataStore = new DataStore(cfg);
  const adminAuth = new AdminAuthService(dataStore, cfg);
  await adminAuth.ensureMigrated();
  scheduler = new BackupScheduler(dataStore, logger);
  mailService = new MailService(cfg, logger);

  const mockStripeClient: StripeClientLike = {
    checkout: {
      sessions: {
        create: async (params) => {
          checkoutCreateCalls.push(params as unknown as Record<string, unknown>);
          return {
            id: 'cs_test_checkout_redirect',
            url: 'https://checkout.stripe.com/c/pay/cs_test_checkout_redirect',
          };
        },
      },
    },
    webhooks: Stripe.webhooks,
  };

  appCtx = createApp({
    cfg,
    logger,
    dataStore,
    adminAuth,
    scheduler,
    mailService,
    stripeClient: mockStripeClient,
    disableRateLimits: true,
  });
});

after(() => {
  appCtx.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Stripe checkout creation enforces CSRF, plan selection, legal consent, invoice_creation, and redirects', async () => {
  checkoutCreateCalls = [];
  const agent = request.agent(appCtx.app);
  const landingPage = await agent.get('/').expect(200);
  const csrf = extractCsrf(landingPage.text);

  await agent.post('/api/billing/create-checkout').type('form').send({}).expect(403);

  // Invalid or missing plan / missing required checkboxes rejected with 400
  await agent
    .post('/api/billing/create-checkout')
    .type('form')
    .send({
      _csrf: csrf,
      email: 'buyer@example.com',
      plan: 'invalid',
      acceptLegal: 'true',
    })
    .expect(400);

  await agent
    .post('/api/billing/create-checkout')
    .type('form')
    .send({ _csrf: csrf, email: 'buyer@example.com', plan: 'plus' })
    .expect(400);

  await agent
    .post('/api/billing/create-checkout')
    .type('form')
    .send({ _csrf: csrf, email: 'buyer@example.com', plan: 'plus', acceptLegal: 'false' })
    .expect(400);

  const res = await agent
    .post('/api/billing/create-checkout')
    .type('form')
    .send({
      _csrf: csrf,
      plan: 'plus',
      email: 'buyer@example.com',
      acceptLegal: 'true',
    })
    .expect(303);

  assert.equal(res.headers.location, 'https://checkout.stripe.com/c/pay/cs_test_checkout_redirect');
  assert.equal(checkoutCreateCalls.length, 1);
  assert.equal(checkoutCreateCalls[0]?.customer_email, 'buyer@example.com');
  assert.deepEqual(checkoutCreateCalls[0]?.line_items, [{ price: 'price_test_plus', quantity: 1 }]);
  assert.deepEqual(checkoutCreateCalls[0]?.metadata, { plan: 'plus' });
  assert.deepEqual(checkoutCreateCalls[0]?.invoice_creation, { enabled: true });
  assert.deepEqual(checkoutCreateCalls[0]?.automatic_tax, { enabled: false });
  assert.equal(checkoutCreateCalls[0]?.success_url, 'http://localhost:3005/buchung/erfolg');
  assert.equal(checkoutCreateCalls[0]?.cancel_url, 'http://localhost:3005/buchung/abbruch');
});

test('Public landing page shows 3-column pricing table, UStG note, booking pages, and German legal pages', async () => {
  const landing = await request(appCtx.app).get('/').expect(200);
  assert.ok(landing.headers['content-security-policy']);
  assert.match(
    landing.text,
    /Alle Fotos &amp; Videos eurer Feier an einem Ort – ohne App-Download\./
  );
  assert.match(landing.text, /\/img\/examples\/hochzeit\.webp/);
  assert.match(landing.text, /\/img\/examples\/party\.webp/);
  assert.match(landing.text, /\/img\/examples\/firmenevent\.webp/);
  await request(appCtx.app).get('/img/examples/hochzeit.webp').expect(200);
  await request(appCtx.app).get('/img/examples/party.webp').expect(200);
  await request(appCtx.app).get('/img/examples/firmenevent.webp').expect(200);
  assert.match(landing.text, /Lite/);
  assert.match(landing.text, /14,90 €/);
  assert.match(landing.text, /Plus/);
  assert.match(landing.text, /Beliebt/);
  assert.match(landing.text, /29,90 €/);
  assert.match(landing.text, /Premium/);
  assert.match(landing.text, /49,90 €/);
  assert.match(
    landing.text,
    /Endpreise\. Gemäß § 19 UStG wird keine Umsatzsteuer berechnet \(Kleinunternehmerregelung\)\./
  );
  assert.match(landing.text, /action="\/api\/billing\/create-checkout"/);
  assert.match(landing.text, /name="acceptLegal"/);
  assert.match(landing.text, /Powered by PixPool – Open Source unter MIT-Lizenz/);
  assert.match(landing.text, /\/impressum/);
  assert.match(landing.text, /\/datenschutz/);
  assert.match(landing.text, /\/agb/);
  assert.match(landing.text, /\/avv/);

  const success = await request(appCtx.app).get('/buchung/erfolg').expect(200);
  assert.match(success.text, /Vielen Dank! Wir haben dir deinen persönlichen Zugangslink/);

  const cancel = await request(appCtx.app).get('/buchung/abbruch').expect(200);
  assert.match(cancel.text, /Zurück zur Buchung/);

  const impressum = await request(appCtx.app).get('/impressum').expect(200);
  assert.match(impressum.text, /§ 5 Digitale-Dienste-Gesetz \(DDG\)/);
  assert.match(impressum.text, /TM Timo Mittenmüller/);
  assert.match(impressum.text, /Schwabweg 22/);
  assert.match(impressum.text, /77767 Appenweier/);
  assert.match(impressum.text, /mittenmueller\.timo@gmail\.com/);
  assert.match(impressum.text, /DE461679070/);
  assert.match(impressum.text, /§ 19 UStG/);
  assert.doesNotMatch(impressum.text, /legal-placeholder/);

  const datenschutz = await request(appCtx.app).get('/datenschutz').expect(200);
  assert.match(datenschutz.text, /Datenschutzerklärung/);
  assert.match(datenschutz.text, /Stripe/);

  const agb = await request(appCtx.app).get('/agb').expect(200);
  assert.match(agb.text, /§ 19 UStG/);
  assert.match(agb.text, /Kulanzfrist von 7 Tagen/);

  const avv = await request(appCtx.app).get('/avv').expect(200);
  assert.match(avv.text, /Art\. 28 DSGVO/);
});

test('Stripe webhook verifies signature, is idempotent, provisions user + event + setup mail', async () => {
  // Invalid signature rejected
  await request(appCtx.app)
    .post('/api/webhooks/stripe')
    .set('Content-Type', 'application/json')
    .set('stripe-signature', 't=123,v1=invalidsig')
    .send(
      JSON.stringify({ id: 'evt_bad', type: 'checkout.session.completed', data: { object: {} } })
    )
    .expect(400);

  const { payload, signature } = buildSignedCheckoutEvent({
    id: 'cs_test_alpha_1',
    email: 'Alice.Meyer@Example.com',
    name: 'Alice Meyer',
    plan: 'plus',
  });

  // Valid webhook provisions customer A + 1 default event with Plus plan limits (12 months)
  const beforeMs = Date.now();
  const okRes = await request(appCtx.app)
    .post('/api/webhooks/stripe')
    .set('Content-Type', 'application/json')
    .set('stripe-signature', signature)
    .send(payload)
    .expect(200);
  assert.deepEqual(okRes.body, { received: true });

  const user = await dataStore.getUserByEmail('alice.meyer@example.com');
  assert.ok(user);
  assert.equal(user.name, 'Alice Meyer');
  assert.equal(user.plan, 'plus');
  assert.equal(user.maxEvents, 1);
  assert.equal(user.maxPhotos, 5000);
  assert.equal(user.maxVideoMinutes, 300);
  const diffDays = (new Date(user.expiresAt).getTime() - beforeMs) / (1000 * 60 * 60 * 24);
  assert.ok(diffDays >= 364 && diffDays <= 367, `Expected ~12 months expiry, got ${diffDays}d`);
  assert.ok(user.setupTokenHash);
  assert.ok(user.setupTokenExpiresAt);

  const eventsA = await dataStore.getEventsByOwner(user.id);
  assert.equal(eventsA.length, 1);
  assert.equal(eventsA[0]!.name, 'Event von Alice Meyer');

  assert.equal(mailService.sentMails.length, 1);
  assert.equal(mailService.sentMails[0]!.planName, 'Plus');
  assert.equal(mailService.sentMails[0]!.priceFormatted, '29,90 €');
  assert.equal(mailService.sentMails[0]!.guestPassword, eventsA[0]!.password);
  const setupUrlA = mailService.sentMails[0]!.setupUrl;
  assert.match(setupUrlA, /\/setup-account\?token=[0-9a-f]{64}$/);

  // Idempotency: replay exact same webhook session -> no duplicate user/event/mail
  await request(appCtx.app)
    .post('/api/webhooks/stripe')
    .set('Content-Type', 'application/json')
    .set('stripe-signature', signature)
    .send(payload)
    .expect(200);

  assert.equal((await dataStore.listUsers()).length, 1);
  assert.equal((await dataStore.getEventsByOwner(user.id)).length, 1);
  assert.equal(mailService.sentMails.length, 1);

  // Account setup flow via token
  const token = new URL(setupUrlA).searchParams.get('token')!;
  const agentA = request.agent(appCtx.app);

  // Invalid token rejected
  await agentA.get('/setup-account?token=deadbeef').expect(400);

  // Valid GET setup page
  const setupPage = await agentA.get(`/setup-account?token=${token}`).expect(200);
  const setupCsrf = extractCsrf(setupPage.text);

  // Password too short rejected
  await agentA
    .post('/setup-account')
    .type('form')
    .send({ _csrf: setupCsrf, token, password: 'short', passwordRepeat: 'short' })
    .expect(400);

  // Valid setup logs customer in directly and clears setup token
  await agentA
    .post('/setup-account')
    .type('form')
    .send({
      _csrf: setupCsrf,
      token,
      password: 'AliceSecurePassword1!',
      passwordRepeat: 'AliceSecurePassword1!',
    })
    .expect(302)
    .expect('location', '/admin');

  const updatedUser = await dataStore.getUserById(user.id);
  assert.ok(updatedUser?.passwordHash);
  assert.equal(updatedUser.setupTokenHash, undefined);

  // Setup token cannot be reused
  await request(appCtx.app).get(`/setup-account?token=${token}`).expect(400);

  // Second purchase by Alice extends expiry & quotas while keeping 1 customer event
  const secondPurchase = buildSignedCheckoutEvent({
    id: 'cs_test_alpha_2',
    email: 'alice.meyer@example.com',
    name: 'Alice Meyer',
    plan: 'lite',
  });
  await request(appCtx.app)
    .post('/api/webhooks/stripe')
    .set('Content-Type', 'application/json')
    .set('stripe-signature', secondPurchase.signature)
    .send(secondPurchase.payload)
    .expect(200);

  const userAfterSecond = await dataStore.getUserById(user.id);
  assert.equal(userAfterSecond?.maxEvents, 1);
  assert.equal(userAfterSecond?.maxPhotos, 6500);
  assert.equal(userAfterSecond?.maxVideoMinutes, 330);
  assert.equal((await dataStore.getEventsByOwner(user.id)).length, 1);
});

test('Expired setup token cannot be used', async () => {
  const customerAuth = new CustomerAuthService(dataStore);
  const past = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
  const { rawToken, tokenHash, expiresAt } = customerAuth.generateSetupToken(7, past);

  await dataStore.createUser({
    email: 'expired-token@example.com',
    stripeSessionId: 'cs_expired_tok',
    setupTokenHash: tokenHash,
    setupTokenExpiresAt: expiresAt,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });

  await request(appCtx.app).get(`/setup-account?token=${rawToken}`).expect(400);
});

test('Multi-tenancy isolation, quotas, and superadmin access work strictly', async () => {
  // Provision Customer B via webhook & set password
  const hookB = buildSignedCheckoutEvent({
    id: 'cs_test_beta_1',
    email: 'bob@example.com',
    name: 'Bob',
  });
  await request(appCtx.app)
    .post('/api/webhooks/stripe')
    .set('Content-Type', 'application/json')
    .set('stripe-signature', hookB.signature)
    .send(hookB.payload)
    .expect(200);

  const bobUser = (await dataStore.getUserByEmail('bob@example.com'))!;
  const bobEvents = await dataStore.getEventsByOwner(bobUser.id);
  assert.equal(bobEvents.length, 1);
  const bobEventId = bobEvents[0]!.id;

  const bobSetupUrl = mailService.sentMails.find((m) => m.to === 'bob@example.com')!.setupUrl;
  const bobToken = new URL(bobSetupUrl).searchParams.get('token')!;
  const agentB = request.agent(appCtx.app);
  const setupPageB = await agentB.get(`/setup-account?token=${bobToken}`).expect(200);
  await agentB
    .post('/setup-account')
    .type('form')
    .send({
      _csrf: extractCsrf(setupPageB.text),
      token: bobToken,
      password: 'BobPassword123!',
      passwordRepeat: 'BobPassword123!',
    })
    .expect(302)
    .expect('location', '/admin');

  // Create Super-Admin event directly
  const superAdminEvent = await dataStore.createEvent({
    name: 'SuperAdmin Private Event',
    template: 'midnight-gala',
    password: 'sa1',
  });

  // Alice logs in explicitly via /admin/login with email + password
  const aliceUser = (await dataStore.getUserByEmail('alice.meyer@example.com'))!;
  const aliceEvents = await dataStore.getEventsByOwner(aliceUser.id);
  const agentA = request.agent(appCtx.app);
  const loginA = await agentA.get('/admin/login').expect(200);
  await agentA
    .post('/admin/login')
    .type('form')
    .send({
      _csrf: extractCsrf(loginA.text),
      email: 'alice.meyer@example.com',
      password: 'AliceSecurePassword1!',
    })
    .expect(302)
    .expect('location', '/admin');

  // Alice dashboard shows only her events, hides global settings
  const dashA = await agentA.get('/admin').expect(200);
  assert.match(dashA.text, new RegExp(aliceEvents[0]!.id));
  assert.doesNotMatch(dashA.text, new RegExp(bobEventId));
  assert.doesNotMatch(dashA.text, new RegExp(superAdminEvent.id));
  assert.doesNotMatch(dashA.text, /\/admin\/einstellungen/);

  // Alice is forbidden from accessing /admin/einstellungen
  await agentA.get('/admin/einstellungen').expect(403);
  await agentA
    .post('/admin/einstellungen/uploads')
    .type('form')
    .send({ _csrf: extractCsrf(dashA.text), maxImageMb: '10', maxVideoMb: '50', maxFiles: '10' })
    .expect(403);

  // Alice is forbidden from accessing Bob's or Super-Admin's events
  await agentA.get(`/admin/events/${bobEventId}`).expect(403);
  await agentA.get(`/admin/events/${bobEventId}/moderate`).expect(403);
  await agentA.get(`/admin/events/${bobEventId}/print`).expect(403);
  await agentA.get(`/admin/events/${bobEventId}/nfc.ndef`).expect(403);
  await agentA.get(`/admin/events/${bobEventId}/download-all`).expect(403);
  await agentA
    .post(`/admin/events/${bobEventId}/delete`)
    .type('form')
    .send({ _csrf: extractCsrf(dashA.text) })
    .expect(403);
  await agentA.get(`/admin/events/${superAdminEvent.id}`).expect(403);

  // Alice quota check: already has 2 events for maxEvents = 2 -> cannot create more
  await agentA.get('/admin/events/new').expect(403);
  await agentA
    .post('/admin/events')
    .type('form')
    .send({ _csrf: extractCsrf(dashA.text), name: 'Overflow', password: 'abc' })
    .expect(403);

  // Alice CAN access her own event
  await agentA.get(`/admin/events/${aliceEvents[0]!.id}`).expect(200);

  // Super-Admin logs in without email, sees ALL events + owner labels + /admin/einstellungen
  const superAgent = request.agent(appCtx.app);
  const saLogin = await superAgent.get('/admin/login').expect(200);
  await superAgent
    .post('/admin/login')
    .type('form')
    .send({ _csrf: extractCsrf(saLogin.text), email: '', password: 'SuperSecretAdminPassword!' })
    .expect(302)
    .expect('location', '/admin');

  const saDash = await superAgent.get('/admin').expect(200);
  assert.match(saDash.text, new RegExp(aliceEvents[0]!.id));
  assert.match(saDash.text, new RegExp(bobEventId));
  assert.match(saDash.text, new RegExp(superAdminEvent.id));
  assert.match(saDash.text, /alice\.meyer@example\.com/);
  await superAgent.get('/admin/einstellungen').expect(200);
});

test('Scheduler locks uploads upon expiry and deletes events after 7-day grace period', async () => {
  const baseNow = new Date('2026-06-01T12:00:00.000Z');
  const expiryIso = new Date('2026-06-01T00:00:00.000Z').toISOString();

  const user = await dataStore.createUser({
    email: 'expiry-check@example.com',
    stripeSessionId: 'cs_expiry_check',
    passwordHash: (await dataStore.getUserByEmail('alice.meyer@example.com'))!.passwordHash!,
    expiresAt: expiryIso,
  });

  const ev = await dataStore.createEvent({
    name: 'Ablauf Test Event',
    template: 'winter-wonder',
    password: 'pass',
    ownerId: user.id,
  });

  // 12 hours after expiry -> still inside 7-day grace period
  const insideGrace = await scheduler.processExpiredAccounts(baseNow);
  assert.ok(insideGrace.lockedEvents >= 1);
  assert.equal(insideGrace.deletedEvents, 0);

  const lockedEv = await dataStore.getEvent(ev.id);
  assert.ok(lockedEv);
  assert.equal(lockedEv.uploadWindow.end, expiryIso);
  assert.equal(uploadWindowOpen(lockedEv, baseNow), false);

  // Customer can still log in and download ZIP during 7-day grace period
  const agent = request.agent(appCtx.app);
  const loginRes = await agent.get('/admin/login').expect(200);
  await agent
    .post('/admin/login')
    .type('form')
    .send({
      _csrf: extractCsrf(loginRes.text),
      email: 'expiry-check@example.com',
      password: 'AliceSecurePassword1!',
    })
    .expect(302);

  const zipRes = await agent.get(`/admin/events/${ev.id}/download-all`).expect(200);
  assert.match(String(zipRes.headers['content-type']), /application\/zip/);

  // 8 days after expiry -> grace period elapsed, event deleted
  const afterGraceDate = new Date('2026-06-09T12:00:00.000Z');
  const afterGrace = await scheduler.processExpiredAccounts(afterGraceDate);
  assert.ok(afterGrace.deletedEvents >= 1);
  assert.equal(await dataStore.getEvent(ev.id), null);
});

test('Guest uploads enforce photo count and video duration quotas and dashboard displays progress', async () => {
  // Provision Premium user via priceId fallback & verify maxPhotos = null
  const premHook = buildSignedCheckoutEvent({
    id: 'cs_test_prem_quota',
    email: 'premium-quota@example.com',
    name: 'Paula Premium',
    priceId: 'price_test_premium',
  });
  await request(appCtx.app)
    .post('/api/webhooks/stripe')
    .set('Content-Type', 'application/json')
    .set('stripe-signature', premHook.signature)
    .send(premHook.payload)
    .expect(200);

  const premUser = (await dataStore.getUserByEmail('premium-quota@example.com'))!;
  assert.equal(premUser.plan, 'premium');
  assert.equal(premUser.maxPhotos, null);
  assert.equal(premUser.maxVideoMinutes, 720);

  // Create customer with tight quotas: maxPhotos=2, maxVideoMinutes=1 (60s)
  const passwordHash = (await dataStore.getUserByEmail('alice.meyer@example.com'))!.passwordHash!;
  const quotaUser = await dataStore.createUser({
    email: 'quota-limited@example.com',
    stripeSessionId: 'cs_quota_limited',
    passwordHash,
    plan: 'lite',
    maxPhotos: 2,
    maxVideoMinutes: 1,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });
  const quotaEvent = await dataStore.createEvent({
    name: 'Quota Event',
    template: 'modern-minimal',
    password: 'pass',
    ownerId: quotaUser.id,
    autoApprove: true,
  });

  const guestAgent = request.agent(appCtx.app);
  await guestAgent.get(`/e/${quotaEvent.id}?pwd=pass`).expect(302);
  const namePage = await guestAgent.get(`/e/${quotaEvent.id}`).expect(200);
  await guestAgent
    .post(`/e/${quotaEvent.id}/name`)
    .type('form')
    .send({ _csrf: extractCsrf(namePage.text), firstName: 'Tim', lastName: 'Gast' })
    .expect(302);

  const uploadPage = await guestAgent.get(`/e/${quotaEvent.id}/upload`).expect(200);
  const csrf = extractCsrf(uploadPage.text);

  const realPng = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 30, g: 90, b: 140 } },
  })
    .png()
    .toBuffer();

  // Batch of 3 photos when maxPhotos = 2 is rejected before saving (0 of 3)
  const batchRejectRes = await guestAgent
    .post(`/e/${quotaEvent.id}/upload`)
    .field('_csrf', csrf)
    .attach('photos', realPng, 'p1.png')
    .attach('photos', realPng, 'p2.png')
    .attach('photos', realPng, 'p3.png')
    .expect(200);

  assert.match(batchRejectRes.text, /0 von 3 Dateien hochgeladen/);
  assert.match(batchRejectRes.text, /Das Foto-Kontingent für dieses Event ist leider erreicht\./);

  // Batch of 2 photos fits within maxPhotos = 2
  const photoRes = await guestAgent
    .post(`/e/${quotaEvent.id}/upload`)
    .field('_csrf', csrf)
    .attach('photos', realPng, 'p1.png')
    .attach('photos', realPng, 'p2.png')
    .expect(200);

  assert.match(photoRes.text, /2 von 2 Dateien hochgeladen/);

  // 3rd single photo exceeds quota
  const extraPhotoRes = await guestAgent
    .post(`/e/${quotaEvent.id}/upload`)
    .field('_csrf', csrf)
    .attach('photos', realPng, 'p3.png')
    .expect(200);

  assert.match(extraPhotoRes.text, /0 von 1 Dateien hochgeladen/);
  assert.match(extraPhotoRes.text, /Das Foto-Kontingent für dieses Event ist leider erreicht\./);

  // Upload 40s MP4 + 30s MP4 when maxVideoMinutes = 1 (60s) -> 40s succeeds, 30s rejected
  const vid40 = makeSyntheticMp4(40);
  const vid30 = makeSyntheticMp4(30);
  const videoRes = await guestAgent
    .post(`/e/${quotaEvent.id}/upload`)
    .field('_csrf', csrf)
    .attach('photos', vid40, 'clip40.mp4')
    .attach('photos', vid30, 'clip30.mp4')
    .expect(200);

  assert.match(videoRes.text, /1 von 2 Dateien hochgeladen/);
  assert.match(videoRes.text, /Das Video-Zeitlimit für dieses Event ist erreicht\./);

  const stats = await dataStore.getEventStats(quotaEvent.id);
  assert.equal(stats.photoCount, 2);
  assert.equal(stats.videoCount, 1);
  assert.equal(stats.totalVideoSeconds, 40);

  // Customer dashboard shows quota progress bars & formatted usage
  const custAgent = request.agent(appCtx.app);
  const loginPage = await custAgent.get('/admin/login').expect(200);
  await custAgent
    .post('/admin/login')
    .type('form')
    .send({
      _csrf: extractCsrf(loginPage.text),
      email: 'quota-limited@example.com',
      password: 'AliceSecurePassword1!',
    })
    .expect(302);

  const dash = await custAgent.get('/admin').expect(200);
  assert.match(dash.text, /Paket: <strong>Lite<\/strong>/);
  assert.match(dash.text, /Aktiv bis:/);
  assert.match(dash.text, /<strong>2 \/ 2<\/strong>/);
  assert.match(dash.text, /<strong>0,7 \/ 1 Min\.<\/strong>/);
});

test('Brute-force protection blocks repeated failed logins on admin, setup-account, and guest routes', async () => {
  const bfDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixpool-bf-'));
  const bfCfg = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: bfDir,
    ADMIN_PASSWORD: 'StrongAdminPassword!',
    SESSION_SECRET: 'brute-force-test-secret-at-least-32-chars',
    BASE_URL: 'http://localhost:3005',
    TRUST_PROXY: 'true',
  });
  const bfLogger = createLogger('silent');
  const bfStore = new DataStore(bfCfg);
  const bfAdminAuth = new AdminAuthService(bfStore, bfCfg);
  await bfAdminAuth.ensureMigrated();
  const bfScheduler = new BackupScheduler(bfStore, bfLogger);
  const bfApp = createApp({
    cfg: bfCfg,
    logger: bfLogger,
    dataStore: bfStore,
    adminAuth: bfAdminAuth,
    scheduler: bfScheduler,
    bruteForce: new BruteForceGuard({ maxAttempts: 5, baseLockMs: 60_000 }),
    disableRateLimits: true,
  });

  try {
    const adminAgent = request.agent(bfApp.app);
    const loginPage = await adminAgent.get('/admin/login').expect(200);
    const csrf = extractCsrf(loginPage.text);

    // 4 wrong Super-Admin passwords -> 401
    for (let i = 0; i < 4; i += 1) {
      await adminAgent
        .post('/admin/login')
        .set('X-Forwarded-For', '203.0.113.10')
        .type('form')
        .send({ _csrf: csrf, email: '', password: `wrong-${i}` })
        .expect(401);
    }

    // 5th wrong attempt triggers 429 lockout with Retry-After
    const lockedRes = await adminAgent
      .post('/admin/login')
      .set('X-Forwarded-For', '203.0.113.10')
      .type('form')
      .send({ _csrf: csrf, email: '', password: 'wrong-final' })
      .expect(429);
    assert.ok(Number(lockedRes.headers['retry-after']) >= 1);

    // Even the CORRECT password from a DIFFERENT IP is blocked while superadmin account is locked
    const otherIpAgent = request.agent(bfApp.app);
    const otherLoginPage = await otherIpAgent
      .get('/admin/login')
      .set('X-Forwarded-For', '198.51.100.22')
      .expect(200);
    await otherIpAgent
      .post('/admin/login')
      .set('X-Forwarded-For', '198.51.100.22')
      .type('form')
      .send({
        _csrf: extractCsrf(otherLoginPage.text),
        email: '',
        password: 'StrongAdminPassword!',
      })
      .expect(429);

    // Setup-account token brute-force locks after 5 invalid probes
    for (let i = 0; i < 4; i += 1) {
      await request(bfApp.app)
        .get(`/setup-account?token=${'a'.repeat(64)}`)
        .set('X-Forwarded-For', '198.51.100.55')
        .expect(400);
    }
    const setupLocked = await request(bfApp.app)
      .get(`/setup-account?token=${'b'.repeat(64)}`)
      .set('X-Forwarded-For', '198.51.100.55')
      .expect(429);
    assert.ok(Number(setupLocked.headers['retry-after']) >= 1);

    // Guest login brute-force locks after 5 wrong event passwords
    const ev = await bfStore.createEvent({
      name: 'Locked Guest Event',
      template: 'modern-minimal',
      password: 'correct-event-pwd',
    });
    const guestAgent = request.agent(bfApp.app);
    const guestLoginPage = await guestAgent
      .get(`/e/${ev.id}`)
      .set('X-Forwarded-For', '192.0.2.77')
      .expect(200);
    const guestCsrf = extractCsrf(guestLoginPage.text);

    for (let i = 0; i < 4; i += 1) {
      await guestAgent
        .post(`/e/${ev.id}/login`)
        .set('X-Forwarded-For', '192.0.2.77')
        .type('form')
        .send({ _csrf: guestCsrf, password: `bad-${i}` })
        .expect(401);
    }
    const guestLocked = await guestAgent
      .post(`/e/${ev.id}/login`)
      .set('X-Forwarded-For', '192.0.2.77')
      .type('form')
      .send({ _csrf: guestCsrf, password: 'bad-5' })
      .expect(429);
    assert.ok(Number(guestLocked.headers['retry-after']) >= 1);
  } finally {
    bfApp.close();
    fs.rmSync(bfDir, { recursive: true, force: true });
  }
});

test('Customer password reset prevents enumeration, enforces cooldown & brute-force lockout, and updates password', async () => {
  const rstDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixpool-reset-'));
  const rstCfg = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: rstDir,
    ADMIN_PASSWORD: 'StrongAdminPassword!',
    SESSION_SECRET: 'reset-test-secret-must-be-at-least-32-chars',
    BASE_URL: 'http://localhost:3006',
    TRUST_PROXY: 'true',
  });
  const rstLogger = createLogger('silent');
  const rstStore = new DataStore(rstCfg);
  const rstAdminAuth = new AdminAuthService(rstStore, rstCfg);
  await rstAdminAuth.ensureMigrated();
  const rstScheduler = new BackupScheduler(rstStore, rstLogger);
  const rstMail = new MailService(rstCfg, rstLogger);
  const rstCustomerAuth = new CustomerAuthService(rstStore);
  const { rawToken: setupToken, tokenHash, expiresAt } = rstCustomerAuth.generateSetupToken();
  await rstStore.createUser({
    email: 'reset-user@example.com',
    name: 'Reset Kunde',
    stripeSessionId: 'cs_reset_test_1',
    setupTokenHash: tokenHash,
    setupTokenExpiresAt: expiresAt,
    plan: 'lite',
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });
  await rstCustomerAuth.completeAccountSetup(setupToken, 'OldPassword123!');

  const rstApp = createApp({
    cfg: rstCfg,
    logger: rstLogger,
    dataStore: rstStore,
    adminAuth: rstAdminAuth,
    scheduler: rstScheduler,
    mailService: rstMail,
    bruteForce: new BruteForceGuard({ maxAttempts: 5, baseLockMs: 60_000 }),
    disableRateLimits: false,
  });

  try {
    // Login-Seite verlinkt auf Passwort-vergessen
    const loginHtml = await request(rstApp.app)
      .get('/admin/login')
      .set('X-Forwarded-For', '203.0.113.50')
      .expect(200);
    assert.match(loginHtml.text, /href="\/forgot-password"/);

    // 1. Unbekannte E-Mail -> identische neutrale 200-Antwort, keine E-Mail versendet
    const forgotAgent = request.agent(rstApp.app);
    const forgotPage = await forgotAgent
      .get('/forgot-password')
      .set('X-Forwarded-For', '203.0.113.50')
      .expect(200);
    const forgotCsrf = extractCsrf(forgotPage.text);

    const unknownRes = await forgotAgent
      .post('/forgot-password')
      .set('X-Forwarded-For', '203.0.113.50')
      .type('form')
      .send({ _csrf: forgotCsrf, email: 'nobody@example.com' })
      .expect(200);
    assert.match(unknownRes.text, /Falls zu dieser E-Mail-Adresse ein Kundenkonto hinterlegt ist/);
    assert.equal(rstMail.sentResetMails.length, 0);

    // 2. Bekannter Kunde -> neutrale 200-Antwort + 1 Reset-E-Mail
    const knownRes = await forgotAgent
      .post('/forgot-password')
      .set('X-Forwarded-For', '203.0.113.50')
      .type('form')
      .send({ _csrf: forgotCsrf, email: 'RESET-USER@example.com' })
      .expect(200);
    assert.match(knownRes.text, /Falls zu dieser E-Mail-Adresse ein Kundenkonto hinterlegt ist/);
    assert.equal(rstMail.sentResetMails.length, 1);

    // 3. Account-Cooldown verhindert E-Mail-Bombing bei sofortigem zweitem Request
    await forgotAgent
      .post('/forgot-password')
      .set('X-Forwarded-For', '203.0.113.51')
      .type('form')
      .send({ _csrf: forgotCsrf, email: 'reset-user@example.com' })
      .expect(200);
    assert.equal(rstMail.sentResetMails.length, 1);

    // 4. IP-Rate-Limiter blockiert nach 5 POSTs an /forgot-password mit 429
    const rateAgent = request.agent(rstApp.app);
    const ratePage = await rateAgent
      .get('/forgot-password')
      .set('X-Forwarded-For', '198.51.100.88')
      .expect(200);
    const rateCsrf = extractCsrf(ratePage.text);
    for (let i = 0; i < 5; i += 1) {
      await rateAgent
        .post('/forgot-password')
        .set('X-Forwarded-For', '198.51.100.88')
        .type('form')
        .send({ _csrf: rateCsrf, email: `spam-${i}@example.com` })
        .expect(200);
    }
    await rateAgent
      .post('/forgot-password')
      .set('X-Forwarded-For', '198.51.100.88')
      .type('form')
      .send({ _csrf: rateCsrf, email: 'spam-6@example.com' })
      .expect(429);

    // 5. Token-Brute-Force auf /reset-password sperrt nach 5 ungültigen Tokens mit 429
    for (let i = 0; i < 4; i += 1) {
      await request(rstApp.app)
        .get(`/reset-password?token=${'c'.repeat(64)}`)
        .set('X-Forwarded-For', '192.0.2.99')
        .expect(400);
    }
    const resetLocked = await request(rstApp.app)
      .get(`/reset-password?token=${'d'.repeat(64)}`)
      .set('X-Forwarded-For', '192.0.2.99')
      .expect(429);
    assert.ok(Number(resetLocked.headers['retry-after']) >= 1);

    // 6. Gültiger Reset-Link setzt neues Passwort, loggt ein und entwertet Token
    const resetUrl = new URL(rstMail.sentResetMails[0]!.resetUrl);
    const rawResetToken = resetUrl.searchParams.get('token');
    assert.ok(rawResetToken);

    const resetAgent = request.agent(rstApp.app);
    const resetPage = await resetAgent
      .get(`/reset-password?token=${rawResetToken}`)
      .set('X-Forwarded-For', '192.0.2.100')
      .expect(200);
    assert.match(resetPage.text, /reset-user@example\.com/);

    const resetRes = await resetAgent
      .post('/reset-password')
      .set('X-Forwarded-For', '192.0.2.100')
      .type('form')
      .send({
        _csrf: extractCsrf(resetPage.text),
        token: rawResetToken,
        password: 'NewSecurePassword1!',
        passwordRepeat: 'NewSecurePassword1!',
      })
      .expect(302);
    assert.equal(resetRes.headers.location, '/admin');

    await resetAgent.get('/admin').set('X-Forwarded-For', '192.0.2.100').expect(200);

    // Einmal-Token ist danach ungültig
    await request(rstApp.app)
      .get(`/reset-password?token=${rawResetToken}`)
      .set('X-Forwarded-For', '192.0.2.101')
      .expect(400);

    // Altes Passwort abgelehnt, neues akzeptiert
    const verifyAgent = request.agent(rstApp.app);
    const verifyLoginPage = await verifyAgent
      .get('/admin/login')
      .set('X-Forwarded-For', '192.0.2.102')
      .expect(200);
    const verifyCsrf = extractCsrf(verifyLoginPage.text);

    await verifyAgent
      .post('/admin/login')
      .set('X-Forwarded-For', '192.0.2.102')
      .type('form')
      .send({ _csrf: verifyCsrf, email: 'reset-user@example.com', password: 'OldPassword123!' })
      .expect(401);

    const okLogin = await verifyAgent
      .post('/admin/login')
      .set('X-Forwarded-For', '192.0.2.102')
      .type('form')
      .send({
        _csrf: verifyCsrf,
        email: 'reset-user@example.com',
        password: 'NewSecurePassword1!',
      })
      .expect(302);
    assert.equal(okLogin.headers.location, '/admin');
  } finally {
    rstApp.close();
    fs.rmSync(rstDir, { recursive: true, force: true });
  }
});

test('Audio & video guestbook provides separate QR access, media upload, admin playback/ZIP, and plan-gated prompts', async () => {
  const { CustomerAuthService: CAuth } =
    await import('../../src/modules/auth/customerAuth.service.js');
  const custAuth = new CAuth(dataStore);

  // 1. Lite-Kunde darf Gästebuch nutzen, aber keine Aufgaben aktivieren
  const liteTok = custAuth.generateSetupToken();
  const liteUser = await dataStore.createUser({
    email: 'gb-lite@example.com',
    stripeSessionId: 'cs_gb_lite',
    setupTokenHash: liteTok.tokenHash,
    setupTokenExpiresAt: liteTok.expiresAt,
    plan: 'lite',
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });
  await custAuth.completeAccountSetup(liteTok.rawToken, 'LitePass123!');
  const liteEvent = await dataStore.createEvent({
    ownerId: liteUser.id,
    name: 'Lite Feier',
    template: 'fun-birthday',
    password: 'lite-pwd',
  });

  const liteAgent = request.agent(appCtx.app);
  const liteLogin = await liteAgent.get('/admin/login').expect(200);
  await liteAgent
    .post('/admin/login')
    .type('form')
    .send({
      _csrf: extractCsrf(liteLogin.text),
      email: 'gb-lite@example.com',
      password: 'LitePass123!',
    })
    .expect(302);

  const liteEditPage = await liteAgent.get(`/admin/events/${liteEvent.id}`).expect(200);
  assert.match(liteEditPage.text, /Audio- &amp; Video-Gästebuch/);
  assert.match(liteEditPage.text, /target=guestbook/);

  // Versuch, guestbookPrompts als Lite-Kunde per POST einzuschmuggeln -> serverseitig abgelehnt (false)
  await liteAgent
    .post(`/admin/events/${liteEvent.id}`)
    .type('form')
    .send({
      _csrf: extractCsrf(liteEditPage.text),
      name: 'Lite Feier',
      template: 'fun-birthday',
      password: 'lite-pwd',
      guestbookEnabled: 'on',
      guestbookOccasion: 'geburtstag',
      guestbookPrompts: 'on',
    })
    .expect(302);

  const liteReloaded = await dataStore.getEvent(liteEvent.id);
  assert.equal(liteReloaded?.guestbook.enabled, true);
  assert.equal(liteReloaded?.guestbook.enablePrompts, false);

  // 2. Plus-Kunde darf Gästebuch-Aufgaben explizit aktivieren
  const plusTok = custAuth.generateSetupToken();
  const plusUser = await dataStore.createUser({
    email: 'gb-plus@example.com',
    stripeSessionId: 'cs_gb_plus',
    setupTokenHash: plusTok.tokenHash,
    setupTokenExpiresAt: plusTok.expiresAt,
    plan: 'plus',
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });
  await custAuth.completeAccountSetup(plusTok.rawToken, 'PlusPass123!');
  const plusEvent = await dataStore.createEvent({
    ownerId: plusUser.id,
    name: 'Hochzeit Anna & Ben',
    template: 'elegant-wedding',
    password: 'wedding-pwd',
  });

  const plusAgent = request.agent(appCtx.app);
  const plusLogin = await plusAgent.get('/admin/login').expect(200);
  await plusAgent
    .post('/admin/login')
    .type('form')
    .send({
      _csrf: extractCsrf(plusLogin.text),
      email: 'gb-plus@example.com',
      password: 'PlusPass123!',
    })
    .expect(302);

  const plusEdit = await plusAgent.get(`/admin/events/${plusEvent.id}`).expect(200);
  await plusAgent
    .post(`/admin/events/${plusEvent.id}`)
    .type('form')
    .send({
      _csrf: extractCsrf(plusEdit.text),
      name: 'Hochzeit Anna & Ben',
      template: 'elegant-wedding',
      password: 'wedding-pwd',
      guestbookEnabled: 'on',
      guestbookOccasion: 'hochzeit',
      guestbookPrompts: 'on',
    })
    .expect(302);

  const plusReloaded = await dataStore.getEvent(plusEvent.id);
  assert.equal(plusReloaded?.guestbook.enablePrompts, true);
  assert.equal(plusReloaded?.guestbook.occasion, 'hochzeit');

  // Druckansicht enthält Ziel-Umschalter Foto-Galerie / Audio- & Video-Gästebuch
  const printPage = await plusAgent
    .get(`/admin/events/${plusEvent.id}/print?target=guestbook`)
    .expect(200);
  assert.match(printPage.text, /id="print-target"/);
  assert.match(printPage.text, /\/e\/.*\/gaestebuch\?pwd=wedding-pwd/);

  // 3. Gast scannt separaten Gästebuch-QR-Code (?pwd=...) -> Permissions-Policy + Aufgaben sichtbar
  const guestAgent = request.agent(appCtx.app);
  const autoLoginRes = await guestAgent
    .get(`/e/${plusEvent.id}/gaestebuch?pwd=wedding-pwd`)
    .expect(302);
  assert.equal(autoLoginRes.headers.location, `/e/${plusEvent.id}/gaestebuch`);

  const gbPage = await guestAgent.get(`/e/${plusEvent.id}/gaestebuch`).expect(200);
  assert.match(gbPage.headers['permissions-policy'] ?? '', /camera=\(self\), microphone=\(self\)/);
  assert.match(gbPage.text, /Hochzeits-Audio- &amp; Videogästebuch/);
  assert.match(gbPage.text, /data-prompts-enabled="true"/);

  const guestCsrf = extractCsrf(gbPage.text);

  // Spoof-Upload wird über Magic Bytes abgelehnt
  await guestAgent
    .post(`/e/${plusEvent.id}/gaestebuch/upload`)
    .set('X-CSRF-Token', guestCsrf)
    .field('guestName', 'Tante Erna')
    .field('mediaType', 'audio')
    .attach('recording', Buffer.from('not-a-real-webm-audio'), 'fake.webm')
    .expect(400);

  // Gültiger WebM-Audio-Upload mit ausgewählter Aufgabe
  const validWebm = Buffer.from([
    0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x00, 0x01,
  ]);
  const uploadRes = await guestAgent
    .post(`/e/${plusEvent.id}/gaestebuch/upload`)
    .set('X-CSRF-Token', guestCsrf)
    .field('guestName', 'Tante Erna')
    .field('mediaType', 'audio')
    .field('durationSeconds', '14.5')
    .field('promptText', 'Was wünschst du dem Brautpaar für die nächsten 10 gemeinsamen Jahre?')
    .attach('recording', validWebm, 'botschaft.webm')
    .expect(200);
  assert.equal(uploadRes.body.ok, true);
  const entryId = String(uploadRes.body.id);

  // 4. Admin sieht Eintrag auf Dashboard, in Moderation und im Gästebuch, kann Datei streamen, als ZIP laden und löschen
  const adminDash = await plusAgent.get('/admin').expect(200);
  assert.match(adminDash.text, /Gästebuch \(1\)/);

  const adminMod = await plusAgent.get(`/admin/events/${plusEvent.id}/moderate`).expect(200);
  assert.match(adminMod.text, /Audio- &amp; Video-Gästebuch \(1\)/);
  assert.match(adminMod.text, /Tante Erna/);
  assert.match(
    adminMod.text,
    new RegExp(`/admin/events/${plusEvent.id}/gaestebuch/${entryId}/media`)
  );

  const adminGb = await plusAgent.get(`/admin/events/${plusEvent.id}/gaestebuch`).expect(200);
  assert.match(adminGb.text, /Tante Erna/);
  assert.match(adminGb.text, /Sprachnachricht/);
  assert.match(adminGb.text, /Was wünschst du dem Brautpaar/);

  await plusAgent.get(`/admin/events/${plusEvent.id}/gaestebuch/${entryId}/media`).expect(200);

  const dlRes = await plusAgent
    .get(`/admin/events/${plusEvent.id}/gaestebuch/${entryId}/media?download=1`)
    .expect(200);
  assert.match(
    dlRes.headers['content-disposition'] ?? '',
    /attachment; filename="?Tante_Erna_Sprachnachricht_-_Was_wuenschst_du_dem_Brautpaar/
  );

  const zipRes = await plusAgent
    .get(`/admin/events/${plusEvent.id}/gaestebuch/download-all`)
    .expect(200);
  assert.match(zipRes.headers['content-type'] ?? '', /application\/zip/);

  await plusAgent
    .post(`/admin/events/${plusEvent.id}/gaestebuch/${entryId}/delete`)
    .type('form')
    .send({ _csrf: extractCsrf(adminGb.text) })
    .expect(302);

  const remaining = await dataStore.getGuestbookEntries(plusEvent.id);
  assert.equal(remaining.length, 0);
});

test('Repeat booking on same email updates name consistently, preserves higher plan, extends expiry, and renders extension email copy', async () => {
  const email = 'repeat-kunde@example.com';

  // 1. Erstbuchung Plus als Max Mustermann
  const firstPayload = JSON.stringify({
    id: 'evt_repeat_1',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_repeat_1',
        customer: 'cus_repeat_1',
        customer_details: { email, name: 'Max Mustermann' },
        metadata: { plan: 'plus' },
      },
    },
  });
  const sig1 = Stripe.webhooks.generateTestHeaderString({
    payload: firstPayload,
    secret: WEBHOOK_SECRET,
  });
  await request(appCtx.app)
    .post('/api/webhooks/stripe')
    .set('Content-Type', 'application/json')
    .set('stripe-signature', sig1)
    .send(firstPayload)
    .expect(200);

  const userAfterFirst = await dataStore.getUserByEmail(email);
  assert.ok(userAfterFirst);
  assert.equal(userAfterFirst.name, 'Max Mustermann');
  assert.equal(userAfterFirst.plan, 'plus');
  assert.equal(userAfterFirst.maxPhotos, 5000);
  assert.equal(userAfterFirst.maxVideoMinutes, 300);

  // Passwort setzen und altes Event löschen (simuliert Szenario aus Produktion)
  const firstMail = mailService.sentMails[mailService.sentMails.length - 1]!;
  assert.equal(firstMail.isExtension, false);
  assert.equal(firstMail.hasExistingPassword, false);
  const setupToken = new URL(firstMail.setupUrl).searchParams.get('token')!;
  const agent = request.agent(appCtx.app);
  const setupPage = await agent.get(`/setup-account?token=${setupToken}`).expect(200);
  await agent
    .post('/setup-account')
    .type('form')
    .send({
      _csrf: extractCsrf(setupPage.text),
      token: setupToken,
      password: 'RepeatPassword123!',
      passwordRepeat: 'RepeatPassword123!',
    })
    .expect(302);

  const oldEvents = await dataStore.getEventsByOwner(userAfterFirst.id);
  assert.equal(oldEvents.length, 1);
  await dataStore.deleteEvent(oldEvents[0]!.id);

  // 2. Zweitbuchung Lite auf dieselbe E-Mail als Timo Mittenmüller
  const beforeSecondMs = new Date(userAfterFirst.expiresAt).getTime();
  const secondPayload = JSON.stringify({
    id: 'evt_repeat_2',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_repeat_2',
        customer: 'cus_repeat_1',
        customer_details: { email, name: 'Timo Mittenmüller' },
        metadata: { plan: 'lite' },
      },
    },
  });
  const sig2 = Stripe.webhooks.generateTestHeaderString({
    payload: secondPayload,
    secret: WEBHOOK_SECRET,
  });
  await request(appCtx.app)
    .post('/api/webhooks/stripe')
    .set('Content-Type', 'application/json')
    .set('stripe-signature', sig2)
    .send(secondPayload)
    .expect(200);

  const userAfterSecond = await dataStore.getUserByEmail(email);
  assert.ok(userAfterSecond);
  assert.equal(userAfterSecond.name, 'Timo Mittenmüller');
  assert.equal(userAfterSecond.plan, 'plus'); // kein Downgrade von plus -> lite
  assert.equal(userAfterSecond.maxPhotos, 6500);
  assert.equal(userAfterSecond.maxVideoMinutes, 330);
  const extendedDays =
    (new Date(userAfterSecond.expiresAt).getTime() - beforeSecondMs) / 86_400_000;
  assert.ok(
    extendedDays >= 180 && extendedDays <= 185,
    `Expected +6 months (~182d) extension, got ${extendedDays}d`
  );

  const newEvents = await dataStore.getEventsByOwner(userAfterSecond.id);
  assert.equal(newEvents.length, 1);
  assert.equal(newEvents[0]!.name, 'Event von Timo Mittenmüller');

  const secondMail = mailService.sentMails[mailService.sentMails.length - 1]!;
  assert.equal(secondMail.name, 'Timo Mittenmüller');
  assert.equal(secondMail.eventName, 'Event von Timo Mittenmüller');
  assert.equal(secondMail.isExtension, true);
  assert.equal(secondMail.hasExistingPassword, true);
  assert.match(secondMail.setupUrl, /\/admin\/login$/);

  // Prüfe tatsächlich gerenderten HTML-/Text-Inhalt der Erweiterungs-E-Mail
  const delivered: Array<{ subject: string; text: string; html: string }> = [];
  const captureMailService = new MailService(testCfg, testLogger, {
    sendMail: (msg: { subject: string; text: string; html: string }) => {
      delivered.push(msg);
      return Promise.resolve({ messageId: 'test-id' });
    },
  } as never);
  await captureMailService.sendAccountSetupEmail(secondMail);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0]!.subject, 'Dein PixPool-Account wurde erweitert – jetzt anmelden');
  assert.match(delivered[0]!.html, /Hallo Timo Mittenmüller,/);
  assert.match(delivered[0]!.html, /Event von Timo Mittenmüller/);
  assert.match(delivered[0]!.html, /Erweiterung: \+Lite \(14,90 €, \+6 Monate\)/);
  assert.match(delivered[0]!.html, /Gesamt-Kontingent: 6\.500 Fotos · 330 Min\./);
  assert.match(delivered[0]!.html, /Zum Kundenbereich anmelden/);
  assert.doesNotMatch(delivered[0]!.html, /Passwort jetzt einrichten/);
  assert.doesNotMatch(delivered[0]!.html, /Max Mustermann/);
});
