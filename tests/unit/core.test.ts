import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import ejs from 'ejs';
import { loadConfig } from '../../src/config/env.js';
import { getTemplateLabel, isValidTemplate, TEMPLATES } from '../../src/config/templates.js';
import { createLogger } from '../../src/infrastructure/logger.js';
import { classifyFile, verifyMagicBytes } from '../../src/infrastructure/media/fileType.js';
import { DataStore } from '../../src/infrastructure/storage/dataStore.js';
import { FileSessionStore } from '../../src/infrastructure/storage/fileSessionStore.js';
import {
  domainSchema,
  parseEventForm,
  uploadLimitsSchema,
} from '../../src/modules/admin/admin.schemas.js';
import { AdminAuthService } from '../../src/modules/auth/adminAuth.service.js';
import { buildNdefUriRecord, getNfcInfo } from '../../src/shared/nfc.js';
import { eventQrDataUrl, eventUrl } from '../../src/shared/qr.js';
import { makeGuestFolderName, sanitizeDisplayName } from '../../src/shared/sanitize.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixpool-unit-'));
const cfg = loadConfig({
  NODE_ENV: 'test',
  DATA_DIR: tmpDir,
  ADMIN_PASSWORD: 'UnitTestPassword123!',
  SESSION_SECRET: 'unit-test-session-secret-32-chars-min',
  BASE_URL: 'https://fotos.example.com',
});
const dataStore = new DataStore(cfg);
const logger = createLogger('silent');

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Package metadata, LICENSE, and Unraid template match PixPool 2.0.0 by KhaosRipper', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(cfg.PROJECT_ROOT, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    author: string;
  };
  const lock = JSON.parse(
    fs.readFileSync(path.join(cfg.PROJECT_ROOT, 'package-lock.json'), 'utf8')
  ) as { name: string; version: string };
  assert.equal(pkg.name, 'pixpool');
  assert.equal(pkg.version, '2.0.0');
  assert.equal(pkg.author, 'KhaosRipper');
  assert.equal(lock.name, 'pixpool');
  assert.equal(lock.version, '2.0.0');

  const lic = fs.readFileSync(path.join(cfg.PROJECT_ROOT, 'LICENSE'), 'utf8');
  assert.match(lic, /Copyright \(c\) 2026 Andreas \(Malorley\)/);
  assert.match(lic, /Copyright \(c\) 2026 KhaosRipper/);
  assert.ok(fs.existsSync(path.join(cfg.PROJECT_ROOT, 'templates', 'pixpool.xml')));
});

test('All 14 design templates exist with light and dark mode CSS', () => {
  assert.equal(TEMPLATES.length, 14);
  assert.equal(isValidTemplate('botanical-garden'), true);
  assert.equal(isValidTemplate('non-existent'), false);
  assert.equal(getTemplateLabel('winter-wonderland'), 'Winterzauber');

  for (const tpl of TEMPLATES) {
    const cssPath = path.join(cfg.PUBLIC_DIR, 'css', 'templates', `${tpl.id}.css`);
    assert.ok(fs.existsSync(cssPath), `Missing CSS for ${tpl.id}`);
    const css = fs.readFileSync(cssPath, 'utf8');
    assert.match(css, new RegExp(`body\\.tpl-${tpl.id}\\b`));
    assert.match(css, new RegExp(`html\\[data-theme="dark"\\]\\s+body\\.tpl-${tpl.id}\\b`));
  }
});

test('DataStore persists upload limits, events, atomic batch deletes, and backup cleanup', async () => {
  const adminAuth = new AdminAuthService(dataStore, cfg);
  await adminAuth.ensureMigrated();
  assert.equal(await adminAuth.verifyPassword('UnitTestPassword123!'), true);
  assert.equal(await adminAuth.verifyPassword('wrong'), false);

  const defaults = await dataStore.getUploadLimits();
  assert.deepEqual(defaults, { maxImageMb: 20, maxVideoMb: 100, maxFiles: 30 });

  await dataStore.saveUploadLimits({ maxImageMb: 45, maxVideoMb: 250, maxFiles: 75 });
  assert.deepEqual(await dataStore.getUploadLimits(), {
    maxImageMb: 45,
    maxVideoMb: 250,
    maxFiles: 75,
  });
  assert.equal(await adminAuth.verifyPassword('UnitTestPassword123!'), true);

  const ev = await dataStore.createEvent({
    name: 'Batch Test',
    template: 'botanical-garden',
    password: 'pw',
    autoApprove: true,
  });
  const p1 = await dataStore.addPhoto(ev.id, {
    status: 'approved',
    guestName: 'Anna',
    guestFolder: 'anna-1',
    originalFilename: '1.jpg',
    storedFilename: '1.jpg',
    thumbFilename: null,
    type: 'image',
    mimeType: 'image/jpeg',
    size: 100,
  });
  const p2 = await dataStore.addPhoto(ev.id, {
    status: 'approved',
    guestName: 'Anna',
    guestFolder: 'anna-1',
    originalFilename: '2.jpg',
    storedFilename: '2.jpg',
    thumbFilename: null,
    type: 'image',
    mimeType: 'image/jpeg',
    size: 200,
  });
  await dataStore.deletePhotosBulk(ev.id, [p1.id, p2.id]);
  assert.equal((await dataStore.getMetadata(ev.id)).length, 0);

  const backupDir = await dataStore.backupEvent(ev.id);
  assert.ok(fs.existsSync(backupDir));
  await dataStore.deleteEvent(ev.id);
  assert.equal(fs.existsSync(backupDir), false);
  assert.equal(await dataStore.getEvent(ev.id), null);
});

test('verifyMagicBytes validates real image/video headers and rejects spoofed payloads', async () => {
  const dir = fs.mkdtempSync(path.join(tmpDir, 'magic-'));
  const jpg = path.join(dir, 'a.jpg');
  const png = path.join(dir, 'b.png');
  const webp = path.join(dir, 'c.webp');
  const mp4 = path.join(dir, 'd.mp4');
  const fake = path.join(dir, 'fake.jpg');

  fs.writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]));
  fs.writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]));
  fs.writeFileSync(webp, Buffer.from('RIFF1234WEBP'));
  fs.writeFileSync(mp4, Buffer.from([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]));
  fs.writeFileSync(fake, Buffer.from('<html>evil</html>'));

  assert.equal(classifyFile('photo.JPG')?.type, 'image');
  assert.equal(classifyFile('clip.mov')?.type, 'video');
  assert.equal(classifyFile('script.exe'), null);

  assert.equal(await verifyMagicBytes(jpg, 'image'), true);
  assert.equal(await verifyMagicBytes(png, 'image'), true);
  assert.equal(await verifyMagicBytes(webp, 'image'), true);
  assert.equal(await verifyMagicBytes(mp4, 'video'), true);
  assert.equal(await verifyMagicBytes(mp4, 'image'), false);
  assert.equal(await verifyMagicBytes(fake, 'image'), false);
});

test('NDEF URI encoder, QR helper, sanitization, and Zod schemas work as expected', async () => {
  const url = eventUrl(cfg.BASE_URL, '123', 'abc');
  assert.equal(url, 'https://fotos.example.com/e/123?pwd=abc');
  const rec = buildNdefUriRecord(url);
  assert.equal(rec[0], 0xd1);
  assert.equal(rec[3], 0x55);
  assert.equal(rec[4], 0x04);
  assert.equal(getNfcInfo(url).chipHint, 'NTAG213 / 215 / 216');

  const qr = await eventQrDataUrl(cfg.BASE_URL, '123', 'abc', 640);
  assert.match(qr, /^data:image\/png;base64,/);

  assert.equal(sanitizeDisplayName('  <b>Max</b>\u0000 '), 'bMax/b');
  assert.match(makeGuestFolderName('Max Müller'), /^max-muller-[0-9a-f]{8}$/);

  assert.equal(domainSchema.safeParse('https://pixpool.example.com').success, true);
  assert.equal(domainSchema.safeParse('ftp://pixpool.example.com').success, false);
  assert.equal(
    uploadLimitsSchema.safeParse({ maxImageMb: '30', maxVideoMb: '200', maxFiles: '50' }).success,
    true
  );
  assert.equal(
    uploadLimitsSchema.safeParse({ maxImageMb: '0', maxVideoMb: '200', maxFiles: '50' }).success,
    false
  );
  const parsedForm = parseEventForm({ name: 'Feier', template: 'neon-club', autoApprove: 'on' });
  assert.equal(parsedForm.template, 'neon-club');
  assert.equal(parsedForm.autoApprove, true);
});

test('FileSessionStore persists and expires sessions cleanly', async () => {
  const store = new FileSessionStore({
    dir: path.join(tmpDir, 'sessions'),
    pruneIntervalMs: 60_000,
  });
  const set = (sid: string, sess: Parameters<FileSessionStore['set']>[1]) =>
    new Promise<void>((res, rej) => store.set(sid, sess, (e) => (e ? rej(e as Error) : res())));
  const get = (sid: string) =>
    new Promise<Awaited<Parameters<Parameters<FileSessionStore['get']>[1]>[1]>>((res, rej) =>
      store.get(sid, (e, d) => (e ? rej(e as Error) : res(d)))
    );

  await set('sid-123456', { cookie: { maxAge: 60_000, originalMaxAge: 60_000 }, isAdmin: true });
  assert.equal((await get('sid-123456'))?.isAdmin, true);

  await set('sid-expired', {
    cookie: { expires: new Date(Date.now() - 1000), originalMaxAge: null },
    isAdmin: true,
  });
  assert.equal(await get('sid-expired'), null);
  store.stop();
});

test('EJS views compile cleanly for v2.0.0', async () => {
  const html = await ejs.renderFile(path.join(cfg.VIEWS_DIR, 'admin', 'event-print.ejs'), {
    APP_VERSION: '2.0.0',
    event: { id: '123', name: 'Testparty', template: 'botanical-garden', password: 'abc' },
    guestUrl: 'https://fotos.example.com/e/123?pwd=abc',
    qr: 'data:image/png;base64,AA==',
  });
  assert.match(html, /\/css\/print\.css\?v=2\.0\.0/);
  assert.match(html, /\/js\/print\.js\?v=2\.0\.0/);
  void logger;
});
