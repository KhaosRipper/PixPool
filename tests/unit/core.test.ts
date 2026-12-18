import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import vm from 'node:vm';
import ejs from 'ejs';
import { loadConfig } from '../../src/config/env.js';
import {
  getDefaultOccasionForTemplate,
  GUESTBOOK_OCCASIONS,
  GUESTBOOK_PROMPTS,
} from '../../src/config/guestbookPrompts.js';
import { addMonths, PLANS, planSupportsGuestbookPrompts } from '../../src/config/plans.js';
import { getTemplateLabel, isValidTemplate, TEMPLATES } from '../../src/config/templates.js';
import { createLogger } from '../../src/infrastructure/logger.js';
import {
  classifyFile,
  verifyGuestbookMagicBytes,
  verifyMagicBytes,
} from '../../src/infrastructure/media/fileType.js';
import {
  buildGuestbookDownloadFilename,
  buildGuestbookMediaMetadata,
  transcodeGuestbookMedia,
} from '../../src/infrastructure/media/guestbookTranscoder.js';
import { getMp4MovDurationSeconds } from '../../src/infrastructure/media/videoDuration.js';
import { BackupScheduler } from '../../src/infrastructure/scheduler.js';
import { DataStore } from '../../src/infrastructure/storage/dataStore.js';
import { FileSessionStore } from '../../src/infrastructure/storage/fileSessionStore.js';
import { BruteForceGuard, formatLockoutMessage } from '../../src/middleware/bruteForce.js';
import {
  domainSchema,
  parseEventForm,
  uploadLimitsSchema,
} from '../../src/modules/admin/admin.schemas.js';
import { AdminService } from '../../src/modules/admin/admin.service.js';
import { AdminAuthService } from '../../src/modules/auth/adminAuth.service.js';
import { buildNdefUriRecord, getNfcInfo } from '../../src/shared/nfc.js';
import { eventQrDataUrl, eventUrl, guestbookQrDataUrl, guestbookUrl } from '../../src/shared/qr.js';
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

test('Package metadata, LICENSE, and Unraid template match PixPool 3.3.3 by KhaosRipper', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(cfg.PROJECT_ROOT, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    author: string;
  };
  const lock = JSON.parse(
    fs.readFileSync(path.join(cfg.PROJECT_ROOT, 'package-lock.json'), 'utf8')
  ) as { name: string; version: string };
  assert.equal(pkg.name, 'pixpool');
  assert.equal(pkg.version, '3.3.3');
  assert.equal(pkg.author, 'KhaosRipper');
  assert.equal(lock.name, 'pixpool');
  assert.equal(lock.version, '3.3.3');

  const lic = fs.readFileSync(path.join(cfg.PROJECT_ROOT, 'LICENSE'), 'utf8');
  assert.match(lic, /Copyright \(c\) 2026 Andreas \(Malorley\)/);
  assert.match(lic, /Copyright \(c\) 2026 KhaosRipper/);
  assert.ok(fs.existsSync(path.join(cfg.PROJECT_ROOT, 'templates', 'pixpool.xml')));
  for (const img of ['hochzeit.webp', 'party.webp', 'firmenevent.webp']) {
    assert.ok(fs.existsSync(path.join(cfg.PUBLIC_DIR, 'img', 'examples', img)));
  }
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
  const gbUrl = guestbookUrl(cfg.BASE_URL, '123', 'abc');
  assert.equal(gbUrl, 'https://fotos.example.com/e/123/gaestebuch?pwd=abc');
  const gbQr = await guestbookQrDataUrl(cfg.BASE_URL, '123', 'abc', 320);
  assert.match(gbQr, /^data:image\/png;base64,/);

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

test('EJS views compile cleanly for v3.3.3', async () => {
  const html = await ejs.renderFile(path.join(cfg.VIEWS_DIR, 'admin', 'event-print.ejs'), {
    APP_VERSION: '3.3.3',
    event: { id: '123', name: 'Testparty', template: 'botanical-garden', password: 'abc' },
    guestUrl: 'https://fotos.example.com/e/123?pwd=abc',
    qr: 'data:image/png;base64,AA==',
    guestbookUrl: 'https://fotos.example.com/e/123/gaestebuch?pwd=abc',
    guestbookQr: 'data:image/png;base64,BB==',
    printTarget: 'gallery',
  });
  assert.match(html, /\/css\/print\.css\?v=3\.3\.3/);
  assert.match(html, /\/js\/print-challenges\.js\?v=3\.3\.3/);
  assert.match(html, /\/js\/print\.js\?v=3\.3\.3/);
  assert.match(html, /id="print-occasion"/);
  assert.match(html, /id="print-target"/);
  void logger;
});

test('Print challenge sets define at least 20 unique challenges per occasion', () => {
  const src = fs.readFileSync(path.join(cfg.PUBLIC_DIR, 'js', 'print-challenges.js'), 'utf8');
  const sandbox: {
    PIXPOOL_CHALLENGES?: Record<string, { label: string; badge: string; items: string[] }>;
  } = {};
  vm.runInNewContext(src, sandbox);
  const sets = sandbox.PIXPOOL_CHALLENGES;
  assert.ok(sets);
  for (const occasion of ['hochzeit', 'geburtstag', 'firmenevent', 'allgemein']) {
    const entry = sets[occasion];
    assert.ok(entry, `Missing occasion ${occasion}`);
    assert.ok(entry.label.length > 0 && entry.badge.length > 0);
    assert.ok(entry.items.length >= 20, `${occasion} has fewer than 20 challenges`);
    const unique = new Set(entry.items.map((item) => item.trim()).filter(Boolean));
    assert.equal(
      unique.size,
      entry.items.length,
      `${occasion} contains duplicate or empty challenges`
    );
  }
});

function makeBox(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, payload]);
}

function makeSyntheticMp4(seconds: number, version: 0 | 1 = 0): Buffer {
  const ftyp = makeBox('ftyp', Buffer.from('isom\0\0\x02\0isomiso2mp41', 'latin1'));
  const mdat = makeBox('mdat', Buffer.from('0123456789abcdef'));
  const mvhdPayload = Buffer.alloc(version === 0 ? 100 : 112);
  mvhdPayload[0] = version;
  const timescale = 1000;
  if (version === 0) {
    mvhdPayload.writeUInt32BE(timescale, 12);
    mvhdPayload.writeUInt32BE(Math.round(seconds * timescale), 16);
  } else {
    mvhdPayload.writeUInt32BE(timescale, 20);
    mvhdPayload.writeBigUInt64BE(BigInt(Math.round(seconds * timescale)), 24);
  }
  const moov = makeBox('moov', makeBox('mvhd', mvhdPayload));
  return Buffer.concat([ftyp, mdat, moov]);
}

test('PLANS definitions and addMonths handle tiers and month-end clamping', () => {
  assert.equal(PLANS.lite.durationMonths, 6);
  assert.equal(PLANS.lite.maxPhotos, 1500);
  assert.equal(PLANS.lite.maxVideoMinutes, 30);

  assert.equal(PLANS.plus.durationMonths, 12);
  assert.equal(PLANS.plus.maxPhotos, 5000);
  assert.equal(PLANS.plus.maxVideoMinutes, 300);

  assert.equal(PLANS.premium.durationMonths, 24);
  assert.equal(PLANS.premium.maxPhotos, null);
  assert.equal(PLANS.premium.maxVideoMinutes, 720);

  const jan31 = new Date('2026-01-31T10:00:00.000Z');
  assert.equal(addMonths(jan31, 1).toISOString(), '2026-02-28T10:00:00.000Z');
  assert.equal(addMonths(jan31, 6).toISOString(), '2026-07-31T10:00:00.000Z');
});

test('getMp4MovDurationSeconds extracts mvhd duration (v0/v1) and rejects invalid payloads', async () => {
  const dir = fs.mkdtempSync(path.join(tmpDir, 'vid-'));
  const v0Path = path.join(dir, 'clip-v0.mp4');
  const v1Path = path.join(dir, 'clip-v1.mp4');
  const badPath = path.join(dir, 'broken.mp4');

  fs.writeFileSync(v0Path, makeSyntheticMp4(42.5, 0));
  fs.writeFileSync(v1Path, makeSyntheticMp4(125.25, 1));
  fs.writeFileSync(badPath, Buffer.from('not-an-mp4'));

  assert.equal(await getMp4MovDurationSeconds(v0Path), 42.5);
  assert.equal(await getMp4MovDurationSeconds(v1Path), 125.25);
  assert.equal(await getMp4MovDurationSeconds(badPath), null);
});

test('BruteForceGuard locks after 5 failures with exponential backoff and resets on success', () => {
  const guard = new BruteForceGuard({
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000,
    baseLockMs: 15 * 60 * 1000,
    maxLockMs: 24 * 60 * 60 * 1000,
  });

  const t0 = 1_700_000_000_000;
  const keys = ['login-ip:1.2.3.4', 'account:superadmin'];

  for (let i = 0; i < 4; i += 1) {
    const r = guard.recordFailure(keys, t0 + i * 1000);
    assert.equal(r.locked, false);
    assert.equal(guard.check(keys, t0 + i * 1000).blocked, false);
  }

  // 5th failure locks for 15 minutes (900s)
  const fifth = guard.recordFailure(keys, t0 + 4000);
  assert.equal(fifth.locked, true);
  assert.equal(fifth.retryAfterSeconds, 900);
  assert.equal(guard.check(keys, t0 + 5000).blocked, true);
  assert.match(formatLockoutMessage(fifth.retryAfterSeconds), /15 Minuten/);

  // Account remains blocked from a different IP during lockout
  assert.equal(guard.check(['login-ip:9.9.9.9', 'account:superadmin'], t0 + 5000).blocked, true);

  // After 15 min lockout expires, another 5 failures double lockout to 30 min (1800s)
  const t1 = t0 + 4000 + 15 * 60 * 1000 + 1000;
  assert.equal(guard.check(keys, t1).blocked, false);
  for (let i = 0; i < 4; i += 1) {
    assert.equal(guard.recordFailure(keys, t1 + i * 1000).locked, false);
  }
  const secondLock = guard.recordFailure(keys, t1 + 4000);
  assert.equal(secondLock.locked, true);
  assert.equal(secondLock.retryAfterSeconds, 1800);

  // Successful login clears keys
  guard.recordSuccess(keys);
  assert.equal(guard.check(keys, t1 + 5000).blocked, false);
});

test('Guestbook magic bytes, plan gates, and occasion prompts validate cleanly', async () => {
  assert.equal(planSupportsGuestbookPrompts('lite'), false);
  assert.equal(planSupportsGuestbookPrompts('plus'), true);
  assert.equal(planSupportsGuestbookPrompts('premium'), true);
  assert.equal(PLANS.lite.guestbookPrompts, false);
  assert.equal(PLANS.plus.guestbookPrompts, true);
  assert.equal(getDefaultOccasionForTemplate('elegant-wedding'), 'hochzeit');
  assert.equal(getDefaultOccasionForTemplate('corporate-event'), 'firmenevent');

  for (const occ of GUESTBOOK_OCCASIONS) {
    const set = GUESTBOOK_PROMPTS[occ];
    assert.ok(set.headline.length > 0 && set.subtitle.length > 0);
    assert.ok(set.prompts.length >= 20, `${occ} has fewer than 20 guestbook prompts`);
    assert.equal(new Set(set.prompts).size, set.prompts.length);
  }

  const dir = fs.mkdtempSync(path.join(tmpDir, 'gb-magic-'));
  const webmPath = path.join(dir, 'voice.webm');
  const wavPath = path.join(dir, 'voice.wav');
  const fakePath = path.join(dir, 'fake.webm');

  fs.writeFileSync(
    webmPath,
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81])
  );
  fs.writeFileSync(wavPath, Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1'));
  fs.writeFileSync(fakePath, Buffer.from('not-audio-or-video-at-all'));

  assert.deepEqual(await verifyGuestbookMagicBytes(webmPath, 'audio'), {
    ok: true,
    ext: '.webm',
    mimeType: 'audio/webm',
  });
  assert.deepEqual(await verifyGuestbookMagicBytes(webmPath, 'video'), {
    ok: true,
    ext: '.webm',
    mimeType: 'video/webm',
  });
  assert.deepEqual(await verifyGuestbookMagicBytes(wavPath, 'audio'), {
    ok: true,
    ext: '.wav',
    mimeType: 'audio/wav',
  });
  assert.equal((await verifyGuestbookMagicBytes(wavPath, 'video')).ok, false);
  assert.equal((await verifyGuestbookMagicBytes(fakePath, 'audio')).ok, false);

  assert.equal(
    buildGuestbookDownloadFilename({
      guestName: 'Timo Mittenmüller',
      type: 'audio',
      storedFilename: 'abc.mp3',
    }),
    'Timo_Mittenmueller_Sprachnachricht.mp3'
  );
  assert.equal(
    buildGuestbookDownloadFilename({
      guestName: 'Max & Moritz',
      type: 'video',
      storedFilename: 'xyz.mp4',
      promptText: 'Beschreibe das Brautpaar in genau drei Worten!',
    }),
    'Max_Moritz_Videobotschaft_-_Beschreibe_das_Brautpaar_in_genau_drei_Worten.mp4'
  );
  assert.deepEqual(buildGuestbookMediaMetadata('Timo', 'audio', 'Lieblingsmoment erzählen'), {
    artist: 'Timo',
    title: 'Lieblingsmoment erzählen',
    comment: 'Aufgabe: Lieblingsmoment erzählen',
  });

  // Wenn bereits Zielformat (.mp3), bleibt Datei unverändert; bei fehlendem ffmpeg greift sicherer Fallback
  const mp3Path = path.join(dir, 'already.mp3');
  fs.writeFileSync(mp3Path, Buffer.from('ID3-sample-data'));
  const unchanged = await transcodeGuestbookMedia(mp3Path, 'audio', 'audio/mpeg', logger);
  assert.equal(unchanged.storedFilename, 'already.mp3');
  assert.equal(unchanged.mimeType, 'audio/mpeg');
  assert.equal(unchanged.transcoded, false);

  const fallback = await transcodeGuestbookMedia(
    webmPath,
    'audio',
    'audio/webm',
    logger,
    'non-existent-ffmpeg-binary-check'
  );
  assert.equal(fallback.storedFilename, 'voice.webm');
  assert.equal(fallback.mimeType, 'audio/webm');
  assert.equal(fallback.transcoded, false);

  // ZIP-Export enthält 00_Uebersicht_und_Aufgaben.txt mit dem vollständigen Aufgabentext
  const zipStore = new DataStore(cfg);
  const zipSched = new BackupScheduler(zipStore, logger);
  const zipAdmin = new AdminService(zipStore, zipSched, cfg);
  const ev = await zipStore.createEvent({
    name: 'ZIP Aufgaben Test',
    template: 'botanical-garden',
    password: 'pwd',
  });
  const storedMp3 = 'entry-test.mp3';
  fs.writeFileSync(path.join(zipStore.paths(ev.id).guestbookDir, storedMp3), Buffer.from('ID3'));
  await zipStore.addGuestbookEntry(ev.id, {
    guestName: 'Lisa',
    type: 'audio',
    mimeType: 'audio/mpeg',
    storedFilename: storedMp3,
    size: 3,
    promptText: 'Welche Reise sollte das Brautpaar als Nächstes machen?',
  });
  const zipEntries = await zipAdmin.buildGuestbookZipEntries(ev.id, logger);
  assert.equal(zipEntries.length, 2);
  const manifest = zipEntries[0]!;
  assert.equal(manifest.arcName, '00_Uebersicht_und_Aufgaben.txt');
  assert.ok('content' in manifest);
  const manifestText = Buffer.from(manifest.content).toString('utf8');
  assert.match(
    manifestText,
    /01_Lisa_Sprachnachricht_-_Welche_Reise_sollte_das_Brautpaar_als_Naechstes_machen\.mp3/
  );
  assert.match(manifestText, /Welche Reise sollte das Brautpaar als Nächstes machen\?/);
});
