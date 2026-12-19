import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import request from 'supertest';
import { createApp, type PixPoolApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { createLogger } from '../../src/infrastructure/logger.js';
import { BackupScheduler } from '../../src/infrastructure/scheduler.js';
import { DataStore } from '../../src/infrastructure/storage/dataStore.js';
import { AdminAuthService } from '../../src/modules/auth/adminAuth.service.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixpool-int-'));
let appCtx: PixPoolApp;
let dataStore: DataStore;

function extractCsrf(html: string): string {
  const match = html.match(/name="_csrf" value="([^"]+)"/);
  assert.ok(match?.[1], 'CSRF token missing in HTML');
  return match[1];
}

before(async () => {
  const cfg = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: tmpDir,
    ADMIN_PASSWORD: 'SuperSecretAdminPassword!',
    SESSION_SECRET: 'integration-test-secret-at-least-32-chars',
    BASE_URL: 'http://localhost:3005',
  });
  const logger = createLogger('silent');
  dataStore = new DataStore(cfg);
  const adminAuth = new AdminAuthService(dataStore, cfg);
  await adminAuth.ensureMigrated();
  const scheduler = new BackupScheduler(dataStore, logger);
  appCtx = createApp({
    cfg,
    logger,
    dataStore,
    adminAuth,
    scheduler,
    disableRateLimits: true,
  });
});

after(() => {
  appCtx.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Healthcheck, favicon, and security headers work', async () => {
  const health = await request(appCtx.app).get('/healthz').expect(200);
  assert.equal(health.body.status, 'ok');
  assert.equal(health.body.version, '3.3.4');
  assert.ok(health.headers['content-security-policy']);
  assert.equal(health.headers['x-frame-options'], 'DENY');
  assert.equal(health.headers['x-content-type-options'], 'nosniff');

  await request(appCtx.app).get('/favicon.ico').expect(200);
});

test('Admin login, CSRF enforcement, settings, event creation, print & NFC export work end-to-end', async () => {
  const adminAgent = request.agent(appCtx.app);

  // Unauthenticated redirects to login
  await adminAgent.get('/admin').expect(302).expect('location', '/admin/login');

  const loginPage = await adminAgent.get('/admin/login').expect(200);
  const csrf = extractCsrf(loginPage.text);

  // Missing CSRF rejected
  await adminAgent
    .post('/admin/login')
    .type('form')
    .send({ password: 'SuperSecretAdminPassword!' })
    .expect(403);

  // Valid login
  await adminAgent
    .post('/admin/login')
    .type('form')
    .send({ _csrf: csrf, password: 'SuperSecretAdminPassword!' })
    .expect(302)
    .expect('location', '/admin');

  const settingsPage = await adminAgent.get('/admin/einstellungen').expect(200);
  const settingsCsrf = extractCsrf(settingsPage.text);
  await adminAgent
    .post('/admin/einstellungen/uploads')
    .type('form')
    .send({ _csrf: settingsCsrf, maxImageMb: '35', maxVideoMb: '150', maxFiles: '45' })
    .expect(200);

  assert.deepEqual(await dataStore.getUploadLimits(), {
    maxImageMb: 35,
    maxVideoMb: 150,
    maxFiles: 45,
  });

  // Create event with autoApprove enabled
  const newForm = await adminAgent.get('/admin/events/new').expect(200);
  const createCsrf = extractCsrf(newForm.text);
  const createdRes = await adminAgent
    .post('/admin/events')
    .type('form')
    .send({
      _csrf: createCsrf,
      name: 'Integration Gala',
      template: 'midnight-gala',
      password: 'gala2026',
      autoApprove: 'on',
      showUploaderNames: 'on',
    })
    .expect(302);

  const location = createdRes.headers.location ?? '';
  assert.match(location, /^\/admin\/events\/[0-9a-f-]+$/);
  const eventId = location.split('/').pop()!;

  const printRes = await adminAgent.get(`/admin/events/${eventId}/print`).expect(200);
  assert.match(printRes.text, /Integration Gala/);

  const ndefRes = await adminAgent
    .get(`/admin/events/${eventId}/nfc.ndef`)
    .buffer(true)
    .parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    })
    .expect(200);
  assert.equal((ndefRes.body as Buffer)[0], 0xd1);
});

test('Guest flow: password login, name, magic-byte check, auto-approve upload, like, and ZIP', async () => {
  const ev = await dataStore.createEvent({
    name: 'Hochzeit Test',
    template: 'botanical-garden',
    password: 'secret',
    autoApprove: true,
    showUploaderNames: true,
  });

  const guestAgent = request.agent(appCtx.app);
  await guestAgent.get(`/e/${ev.id}?pwd=secret`).expect(302).expect('location', `/e/${ev.id}`);

  const namePage = await guestAgent.get(`/e/${ev.id}`).expect(200);
  assert.match(namePage.text, /Datenschutz-Hinweis:/);
  const csrf = extractCsrf(namePage.text);

  await guestAgent
    .post(`/e/${ev.id}/name`)
    .type('form')
    .send({ _csrf: csrf, firstName: 'Lena', lastName: 'Weber' })
    .expect(302)
    .expect('location', `/e/${ev.id}`);

  const uploadPage = await guestAgent.get(`/e/${ev.id}/upload`).expect(200);
  assert.match(uploadPage.text, /Datenschutz-Hinweis:/);
  const uploadCsrf = extractCsrf(uploadPage.text);

  // Real 20x20 PNG created with sharp + spoofed .jpg file
  const realPng = await sharp({
    create: { width: 20, height: 20, channels: 3, background: { r: 20, g: 120, b: 90 } },
  })
    .png()
    .toBuffer();

  const uploadRes = await guestAgent
    .post(`/e/${ev.id}/upload`)
    .field('_csrf', uploadCsrf)
    .attach('photos', realPng, 'urlaub.png')
    .attach('photos', Buffer.from('not-an-image'), 'spoofed.jpg')
    .expect(200);

  assert.match(uploadRes.text, /1 von 2 Dateien hochgeladen/);
  assert.match(uploadRes.text, /automatisch freigegeben/);
  assert.match(uploadRes.text, /spoofed\.jpg/);

  const gallery = await guestAgent.get(`/e/${ev.id}/gallery`).expect(200);
  assert.match(gallery.text, /Lena Weber/);

  const photos = await dataStore.getPhotosByEvent(ev.id, { status: 'approved' });
  assert.equal(photos.length, 1);
  const photoId = photos[0]!.id;

  const likeRes = await guestAgent
    .post(`/e/${ev.id}/photos/${photoId}/like`)
    .set('x-csrf-token', uploadCsrf)
    .expect(200);
  assert.deepEqual(likeRes.body, { likes: 1, liked: true });

  await guestAgent.get(`/e/${ev.id}/media/${photoId}/thumb`).expect(200);
  const zipRes = await guestAgent.get(`/e/${ev.id}/download-all`).expect(200);
  assert.match(String(zipRes.headers['content-type']), /application\/zip/);
});
