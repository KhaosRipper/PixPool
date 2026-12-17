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
const pkg = require('../package.json');
const pkgLock = require('../package-lock.json');

after(() => {
  fs.rmSync(tmpDataDir, { recursive: true, force: true });
});

test('Branding, author, and version metadata match PixPool 1.1.0 by KhaosRipper', () => {
  assert.equal(pkg.name, 'pixpool');
  assert.equal(pkg.version, '1.1.0');
  assert.equal(pkg.author, 'KhaosRipper');
  assert.equal(pkgLock.name, 'pixpool');
  assert.equal(pkgLock.version, '1.1.0');
  assert.equal(pkgLock.packages[''].name, 'pixpool');
  assert.equal(pkgLock.packages[''].version, '1.1.0');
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

  await dataStore.saveAdminConfig({ passwordHash: '$2a$10$examplehashvalue' });
  await dataStore.saveUploadLimits({ maxImageMb: 45, maxVideoMb: 250 });

  const updated = await dataStore.getUploadLimits();
  assert.deepEqual(updated, { maxImageMb: 45, maxVideoMb: 250 });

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
    APP_VERSION: '1.1.0',
    baseUrl: 'http://localhost:3005',
    domainError: null,
    domainSaved: false,
    passwordError: null,
    passwordSuccess: false,
    maxImageMb: 35,
    maxVideoMb: 180,
    uploadError: null,
    uploadSuccess: true,
  });
  assert.match(settingsHtml, /PixPool Admin/);
  assert.match(settingsHtml, /name="maxImageMb" value="35"/);
  assert.match(settingsHtml, /name="maxVideoMb" value="180"/);
  assert.match(settingsHtml, /id="theme-toggle"/);

  const formHtml = await render('admin/event-form.ejs', {
    csrfToken: 'tok',
    APP_VERSION: '1.1.0',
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
    APP_VERSION: '1.1.0',
    event: { id: '123', name: 'Test', template: 'winter-wonderland' },
    success: 2,
    total: 2,
    errors: [],
    autoApproved: true,
  });
  assert.match(uploadResHtml, /automatisch freigegeben/);
  assert.match(uploadResHtml, /Zur Galerie/);
});
