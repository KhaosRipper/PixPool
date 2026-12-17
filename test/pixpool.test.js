const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixpool-test-'));
process.env.DATA_DIR = tmpDataDir;
process.env.SESSION_SECRET = 'test-session-secret-at-least-32-chars';

const config = require('../src/config');
const dataStore = require('../src/dataStore');
const { buildNdefUriRecord, getNfcInfo } = require('../src/utils/nfc');
const { eventQrDataUrl } = require('../src/utils/qr');
const pkg = require('../package.json');
const pkgLock = require('../package-lock.json');

after(() => {
  fs.rmSync(tmpDataDir, { recursive: true, force: true });
});

test('Branding, author, and version metadata match PixPool 1.3.1 by KhaosRipper', () => {
  assert.equal(pkg.name, 'pixpool');
  assert.equal(pkg.version, '1.3.1');
  assert.equal(pkg.author, 'KhaosRipper');
  assert.equal(pkgLock.name, 'pixpool');
  assert.equal(pkgLock.version, '1.3.1');
  assert.equal(pkgLock.packages[''].name, 'pixpool');
  assert.equal(pkgLock.packages[''].version, '1.3.1');
});

test('All 8 existing and 6 new templates exist with light and dark mode CSS', () => {
  const expectedIds = [
    'elegant-wedding',
    'vibrant-birthday',
    'corporate-event',
    'modern-minimal',
    'rustikales-fest',
    'bunte-party',
    'bordeaux-gold',
    'petrol-koralle',
    'botanical-garden',
    'midnight-gala',
    'sunset-boho',
    'neon-club',
    'polaroid-retro',
    'winter-wonderland',
  ];
  assert.deepEqual(
    config.TEMPLATES.map((t) => t.id),
    expectedIds
  );

  for (const tpl of config.TEMPLATES) {
    const cssPath = path.join(__dirname, '..', 'public', 'css', 'templates', `${tpl.id}.css`);
    assert.ok(fs.existsSync(cssPath), `Missing CSS for template ${tpl.id}`);
    const css = fs.readFileSync(cssPath, 'utf8');
    assert.match(css, new RegExp(`body\\.tpl-${tpl.id}\\b`), `Missing light selector for ${tpl.id}`);
    assert.match(
      css,
      new RegExp(`html\\[data-theme="dark"\\]\\s+body\\.tpl-${tpl.id}\\b`),
      `Missing dark mode selector for ${tpl.id}`
    );
  }
});

test('Upload limits default and persist without overwriting admin passwordHash', async () => {
  const defaults = await dataStore.getUploadLimits();
  assert.equal(defaults.maxImageMb, config.MAX_UPLOAD_SIZE_IMAGE_MB);
  assert.equal(defaults.maxVideoMb, config.MAX_UPLOAD_SIZE_VIDEO_MB);
  assert.equal(defaults.maxFiles, config.MAX_UPLOAD_FILES);

  await dataStore.saveAdminConfig({ passwordHash: '$2a$10$examplehashvalue' });
  await dataStore.saveUploadLimits({ maxImageMb: 45, maxVideoMb: 250, maxFiles: 75 });

  const updated = await dataStore.getUploadLimits();
  assert.deepEqual(updated, { maxImageMb: 45, maxVideoMb: 250, maxFiles: 75 });

  const cfg = await dataStore.getAdminConfig();
  assert.equal(cfg.passwordHash, '$2a$10$examplehashvalue');
});

test('Event autoApprove controls initial photo status', async () => {
  const autoEvent = await dataStore.createEvent({
    name: 'Auto Event',
    template: 'botanical-garden',
    password: 'secret',
    autoApprove: true,
  });
  const manualEvent = await dataStore.createEvent({
    name: 'Manual Event',
    template: 'elegant-wedding',
    password: 'secret',
    autoApprove: false,
  });

  assert.equal(autoEvent.autoApprove, true);
  assert.equal(manualEvent.autoApprove, false);

  const p1 = await dataStore.addPhoto(autoEvent.id, {
    status: autoEvent.autoApprove ? 'approved' : 'pending',
    guestName: 'Max Muster',
    guestFolder: 'max-muster',
    originalFilename: 'a.jpg',
    storedFilename: 'a.jpg',
    thumbFilename: 'thumb_a.jpg',
    type: 'image',
    mimeType: 'image/jpeg',
    size: 1234,
  });
  const p2 = await dataStore.addPhoto(manualEvent.id, {
    status: manualEvent.autoApprove ? 'approved' : 'pending',
    guestName: 'Max Muster',
    guestFolder: 'max-muster',
    originalFilename: 'b.jpg',
    storedFilename: 'b.jpg',
    thumbFilename: 'thumb_b.jpg',
    type: 'image',
    mimeType: 'image/jpeg',
    size: 1234,
  });

  assert.equal(p1.status, 'approved');
  assert.equal(p2.status, 'pending');
});

test('EJS views render without syntax errors when ejs is installed', async (t) => {
  let ejs;
  try {
    ejs = require('ejs');
  } catch {
    t.skip('ejs not installed');
    return;
  }

  const viewsDir = path.join(__dirname, '..', 'src', 'views');
  const render = (rel, data) => ejs.renderFile(path.join(viewsDir, rel), data);

  const settingsHtml = await render('admin/settings.ejs', {
    csrfToken: 'tok',
    APP_VERSION: '1.3.1',
    baseUrl: 'http://localhost:3005',
    domainError: null,
    domainSaved: false,
    passwordError: null,
    passwordSuccess: false,
    maxImageMb: 35,
    maxVideoMb: 180,
    maxFiles: 60,
    uploadError: null,
    uploadSuccess: true,
  });
  assert.match(settingsHtml, /PixPool Admin/);
  assert.match(settingsHtml, /\/img\/pixpool-icon\.png\?v=1\.3\.1/);
  assert.match(settingsHtml, /name="maxImageMb" value="35"/);
  assert.match(settingsHtml, /name="maxVideoMb" value="180"/);
  assert.match(settingsHtml, /name="maxFiles" value="60"/);
  assert.match(settingsHtml, /id="theme-toggle"/);

  const loginHtml = await render('admin/login.ejs', {
    csrfToken: 'tok',
    APP_VERSION: '1.3.1',
    error: null,
  });
  assert.match(loginHtml, /\/img\/pixpool-icon\.png\?v=1\.3\.1/);
  assert.match(loginHtml, /width="64" height="64"/);

  const formHtml = await render('admin/event-form.ejs', {
    csrfToken: 'tok',
    APP_VERSION: '1.3.1',
    mode: 'create',
    templates: config.TEMPLATES,
    event: {
      name: 'Testparty',
      template: 'neon-club',
      password: 'abc',
      uploadWindow: { start: '', end: '' },
      visibilityWindow: { start: '', end: '' },
      showUploaderNames: false,
      autoApprove: true,
      archived: false,
      backup: { enabled: false, intervalHours: 24 },
    },
  });
  assert.match(formHtml, /name="autoApprove" checked/);
  assert.match(formHtml, /Botanischer Garten/);
  assert.match(formHtml, /Winterzauber/);

  const uploadResHtml = await render('guest/upload-result.ejs', {
    APP_VERSION: '1.3.1',
    event: { id: '123', name: 'Test', template: 'winter-wonderland' },
    success: 2,
    total: 2,
    errors: [],
    autoApproved: true,
  });
  assert.match(uploadResHtml, /automatisch freigegeben/);
  assert.match(uploadResHtml, /Zur Galerie/);

  const uploadHtml = await render('guest/upload.ejs', {
    csrfToken: 'tok',
    APP_VERSION: '1.3.1',
    event: { id: '123', name: 'Test', template: 'winter-wonderland' },
    open: true,
    maxImageMb: 25,
    maxVideoMb: 150,
    maxFiles: 50,
  });
  assert.match(uploadHtml, /Bis zu 50 Dateien pro Upload\./);
  assert.match(uploadHtml, /window\.MAX_FILES = 50;/);
  assert.match(uploadHtml, /\/js\/upload\.js\?v=1\.3\.1/);

  const editFormHtml = await render('admin/event-form.ejs', {
    csrfToken: 'tok',
    APP_VERSION: '1.3.1',
    mode: 'edit',
    templates: config.TEMPLATES,
    guestUrl: 'https://fotos.example.com/e/123?pwd=abc',
    qr: 'data:image/png;base64,AA==',
    nfcInfo: getNfcInfo('https://fotos.example.com/e/123?pwd=abc'),
    stats: { totalUploads: 3, approved: 2, pending: 1, guestCount: 1, totalBytes: 1024 },
    event: {
      id: '123',
      name: 'Testparty',
      template: 'neon-club',
      password: 'abc',
      uploadWindow: { start: '', end: '' },
      visibilityWindow: { start: '', end: '' },
      showUploaderNames: false,
      autoApprove: true,
      archived: false,
      backup: { enabled: false, intervalHours: 24 },
    },
  });
  assert.match(editFormHtml, /NFC-Tag erstellen/);
  assert.match(editFormHtml, /\/admin\/events\/123\/nfc\.ndef/);
  assert.match(editFormHtml, /NTAG213/);
  assert.match(editFormHtml, /\/js\/admin\.js\?v=1\.3\.1/);
  assert.match(editFormHtml, /\/admin\/events\/123\/print/);
  assert.match(editFormHtml, /width="28" height="28"/);

  const printHtml = await render('admin/event-print.ejs', {
    APP_VERSION: '1.3.1',
    event: { id: '123', name: 'Testparty', template: 'botanical-garden', password: 'abc' },
    guestUrl: 'https://fotos.example.com/e/123?pwd=abc',
    qr: 'data:image/png;base64,AA==',
  });
  assert.match(printHtml, /id="print-format"/);
  assert.match(printHtml, /table-tent/);
  assert.match(printHtml, /\/css\/print\.css\?v=1\.3\.1/);
  assert.match(printHtml, /\/js\/print\.js\?v=1\.3\.1/);
});

test('NDEF URI encoder builds valid NFC Forum records with prefix compression', () => {
  const httpsRec = buildNdefUriRecord('https://pixpool.example.com/e/1?pwd=abc');
  assert.equal(httpsRec[0], 0xd1);
  assert.equal(httpsRec[1], 0x01);
  assert.equal(httpsRec[3], 0x55); // 'U'
  assert.equal(httpsRec[4], 0x04); // https://
  assert.equal(httpsRec.subarray(5).toString('utf8'), 'pixpool.example.com/e/1?pwd=abc');
  assert.equal(httpsRec[2], httpsRec.length - 4);

  assert.equal(buildNdefUriRecord('https://www.example.com/x')[4], 0x02);
  assert.equal(buildNdefUriRecord('http://www.example.com/x')[4], 0x01);
  assert.equal(buildNdefUriRecord('http://localhost:3005/e/1')[4], 0x03);
  assert.equal(buildNdefUriRecord('custom://host/path')[4], 0x00);

  const longUrl = 'https://example.com/' + 'a'.repeat(270);
  const longRec = buildNdefUriRecord(longUrl);
  assert.equal(longRec[0], 0xc1); // SR=0
  assert.equal(longRec[1], 0x01);
  assert.equal(longRec.readUInt32BE(2), 1 + 'example.com/'.length + 270);
  assert.equal(longRec[6], 0x55);

  const info = getNfcInfo('https://example.com/e/123?pwd=abcd');
  assert.equal(info.chipHint, 'NTAG213 / 215 / 216');
  assert.ok(info.byteLength > 0 && info.byteLength <= 137);
});

test('PixPool icon PNGs and Unraid template exist with valid PNG headers', async () => {
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const rel of ['pixpool-icon.png', 'photo-upload-privat-icon.png', path.join('public', 'img', 'pixpool-icon.png')]) {
    const filePath = path.join(__dirname, '..', rel);
    assert.ok(fs.existsSync(filePath), `Missing icon file ${rel}`);
    const header = fs.readFileSync(filePath).subarray(0, 8);
    assert.ok(header.equals(pngMagic), `Invalid PNG magic header for ${rel}`);
  }
  const mainIcon = fs.readFileSync(path.join(__dirname, '..', 'pixpool-icon.png'));
  const legacyIcon = fs.readFileSync(path.join(__dirname, '..', 'photo-upload-privat-icon.png'));
  assert.ok(mainIcon.equals(legacyIcon), 'Legacy icon should match pixpool-icon.png');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'templates', 'pixpool.xml')), 'Missing templates/pixpool.xml');
  const qr640 = await eventQrDataUrl('123', 'abc', 640);
  assert.match(qr640, /^data:image\/png;base64,/);
});
