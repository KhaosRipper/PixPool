const express = require('express');
const path = require('path');
const crypto = require('crypto');

const dataStore = require('../dataStore');
const adminAuth = require('../adminAuth');
const csrf = require('../middleware/csrf');
const { requireAdmin, validateId } = require('../middleware/auth');
const { loginLimiter, settingsLimiter } = require('../middleware/rateLimit');
const { streamZip } = require('../utils/zip');
const { eventQrDataUrl, eventUrl } = require('../utils/qr');
const { buildNdefUriRecord, getNfcInfo } = require('../utils/nfc');
const backupScheduler = require('../backupScheduler');
const config = require('../config');
const { TEMPLATES } = config;

const { asyncSafe } = require('../utils/asyncSafe');
const router = asyncSafe(express.Router());

router.use(csrf.ensureToken);

router.use((req, res, next) => {
  res.locals.templateLabel = (id) => (TEMPLATES.find((t) => t.id === id) || { label: id }).label;
  res.locals.statusLabel = (s) => ({ pending: 'zu prüfen', approved: 'freigegeben', rejected: 'abgelehnt' }[s] || s);
  next();
});

// IDs aus der URL nie ungeprueft in Dateipfade lassen
router.param('id', validateId);
router.param('photoId', validateId);
router.param('guestFolder', (req, res, next, value) => {
  if (!/^[a-z0-9-]{1,80}$/.test(value)) return res.status(404).end();
  next();
});

router.get('/login', (req, res) => {
  if (req.session.isAdmin) return res.redirect('/admin');
  res.render('admin/login', { error: null });
});

router.post('/login', loginLimiter, csrf.verifyToken, async (req, res) => {
  const valid = await adminAuth.verifyPassword(req.body.password);
  if (valid) {
    // Session-ID nach dem Login erneuern (gegen Session Fixation)
    return req.session.regenerate((err) => {
      if (err) return res.status(500).render('error', { title: 'Fehler', message: 'Anmeldung fehlgeschlagen.' });
      req.session.isAdmin = true;
      res.redirect('/admin');
    });
  }
  res.render('admin/login', { error: 'Falsches Passwort.' });
});

router.post('/logout', requireAdmin, csrf.verifyToken, (req, res) => {
  req.session.destroy(() => res.redirect('/admin/login'));
});

router.use(requireAdmin);

router.get('/', async (req, res) => {
  const events = await dataStore.listEvents();
  const withStats = await Promise.all(
    events.map(async (e) => ({ event: e, stats: await dataStore.getEventStats(e.id) }))
  );
  res.render('admin/dashboard', { events: withStats });
});

// ---------- Globale Einstellungen ----------

async function renderSettings(res, overrides = {}) {
  const { maxImageMb, maxVideoMb, maxFiles } = await dataStore.getUploadLimits();
  res.render('admin/settings', {
    baseUrl: config.BASE_URL,
    domainError: null,
    domainSaved: false,
    passwordError: null,
    passwordSuccess: false,
    maxImageMb,
    maxVideoMb,
    maxFiles,
    uploadError: null,
    uploadSuccess: false,
    ...overrides,
  });
}

router.get('/einstellungen', async (req, res) => {
  await renderSettings(res);
});

router.post('/einstellungen/domain', settingsLimiter, csrf.verifyToken, async (req, res) => {
  const value = (req.body.baseUrl || '').trim();
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid protocol');
  } catch (err) {
    return renderSettings(res, {
      baseUrl: value,
      domainError: 'Bitte eine gültige URL eingeben, z.B. https://fotos.meine-domain.de',
    });
  }
  await dataStore.setEnvValue('BASE_URL', value);
  await renderSettings(res, { baseUrl: value, domainSaved: true });
});

router.post('/einstellungen/passwort', settingsLimiter, csrf.verifyToken, async (req, res) => {
  const { currentPassword, newPassword, newPasswordRepeat } = req.body;

  if (!currentPassword || !newPassword || !newPasswordRepeat) {
    return renderSettings(res, { passwordError: 'Bitte alle Felder ausfüllen.' });
  }
  const valid = await adminAuth.verifyPassword(currentPassword);
  if (!valid) {
    return renderSettings(res, { passwordError: 'Aktuelles Passwort ist falsch.' });
  }
  if (newPassword !== newPasswordRepeat) {
    return renderSettings(res, { passwordError: 'Die neuen Passwörter stimmen nicht überein.' });
  }
  if (newPassword.length < 8) {
    return renderSettings(res, { passwordError: 'Das neue Passwort muss mindestens 8 Zeichen lang sein.' });
  }

  await adminAuth.changePassword(newPassword);
  await renderSettings(res, { passwordSuccess: true });
});

router.post('/einstellungen/uploads', settingsLimiter, csrf.verifyToken, async (req, res) => {
  const bounds = config.UPLOAD_LIMITS_BOUNDS;
  const maxImageMb = Number(req.body.maxImageMb);
  const maxVideoMb = Number(req.body.maxVideoMb);
  const maxFiles = Number(req.body.maxFiles);

  if (
    !Number.isInteger(maxImageMb) ||
    maxImageMb < bounds.imageMin ||
    maxImageMb > bounds.imageMax ||
    !Number.isInteger(maxVideoMb) ||
    maxVideoMb < bounds.videoMin ||
    maxVideoMb > bounds.videoMax ||
    !Number.isInteger(maxFiles) ||
    maxFiles < bounds.filesMin ||
    maxFiles > bounds.filesMax
  ) {
    return renderSettings(res, {
      maxImageMb: req.body.maxImageMb,
      maxVideoMb: req.body.maxVideoMb,
      maxFiles: req.body.maxFiles,
      uploadError: `Bitte gültige Ganzzahlen eingeben (Bilder: ${bounds.imageMin}–${bounds.imageMax} MB, Videos: ${bounds.videoMin}–${bounds.videoMax} MB, Dateien: ${bounds.filesMin}–${bounds.filesMax}).`,
    });
  }

  await dataStore.saveUploadLimits({ maxImageMb, maxVideoMb, maxFiles });
  await renderSettings(res, { maxImageMb, maxVideoMb, maxFiles, uploadSuccess: true });
});

router.get('/events/new', (req, res) => {
  res.render('admin/event-form', {
    mode: 'create',
    event: {
      name: '',
      template: TEMPLATES[0].id,
      password: crypto.randomBytes(4).toString('hex'),
      uploadWindow: { start: '', end: '' },
      visibilityWindow: { start: '', end: '' },
      showUploaderNames: false,
      autoApprove: false,
      backup: { enabled: false, intervalHours: 24 },
    },
    templates: TEMPLATES,
  });
});

router.post('/events', csrf.verifyToken, async (req, res) => {
  const event = await dataStore.createEvent(parseEventForm(req.body));
  backupScheduler.scheduleEvent(event);
  res.redirect(`/admin/events/${event.id}`);
});

router.get('/events/:id', async (req, res) => {
  const event = await dataStore.getEvent(req.params.id);
  if (!event) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
  const stats = await dataStore.getEventStats(event.id);
  const guestUrl = eventUrl(event.id, event.password);
  const qr = await eventQrDataUrl(event.id, event.password);
  const nfcInfo = getNfcInfo(guestUrl);
  res.render('admin/event-form', {
    mode: 'edit',
    event,
    templates: TEMPLATES,
    stats,
    qr,
    guestUrl,
    nfcInfo,
  });
});

router.get('/events/:id/print', async (req, res) => {
  const event = await dataStore.getEvent(req.params.id);
  if (!event) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
  const guestUrl = eventUrl(event.id, event.password);
  const qr = await eventQrDataUrl(event.id, event.password, 640);
  res.render('admin/event-print', {
    event,
    template: event.template,
    guestUrl,
    qr,
  });
});

router.get('/events/:id/nfc.ndef', async (req, res) => {
  const event = await dataStore.getEvent(req.params.id);
  if (!event) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
  const ndefBuffer = buildNdefUriRecord(eventUrl(event.id, event.password));
  res.setHeader('Content-Type', 'application/vnd.nfc.ndef');
  res.setHeader('Content-Disposition', 'attachment; filename="pixpool-nfc.ndef"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(ndefBuffer);
});

router.post('/events/:id', csrf.verifyToken, async (req, res) => {
  if (!(await dataStore.getEvent(req.params.id))) {
    return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
  }
  const event = await dataStore.updateEvent(req.params.id, parseEventForm(req.body));
  backupScheduler.scheduleEvent(event);
  res.redirect(`/admin/events/${event.id}`);
});

router.post('/events/:id/delete', csrf.verifyToken, async (req, res) => {
  backupScheduler.clearSchedule(req.params.id);
  await dataStore.deleteEvent(req.params.id);
  res.redirect('/admin');
});

router.post('/events/:id/backup-now', csrf.verifyToken, async (req, res) => {
  if (!(await dataStore.getEvent(req.params.id))) {
    return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
  }
  await dataStore.backupEvent(req.params.id);
  res.redirect(`/admin/events/${req.params.id}`);
});

function parseEventForm(body) {
  const toIso = (v) => {
    const d = v ? new Date(v) : null;
    return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
  };
  const template = TEMPLATES.some((t) => t.id === body.template) ? body.template : TEMPLATES[0].id;
  const name = String(body.name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) || 'Neues Event';
  const password = String(body.password || '').trim().slice(0, 60) || crypto.randomBytes(4).toString('hex');
  return {
    name,
    template,
    password,
    uploadWindow: { start: toIso(body.uploadStart), end: toIso(body.uploadEnd) },
    visibilityWindow: { start: toIso(body.visibilityStart), end: toIso(body.visibilityEnd) },
    showUploaderNames: body.showUploaderNames === 'on',
    autoApprove: body.autoApprove === 'on',
    archived: body.archived === 'on',
    backup: {
      enabled: body.backupEnabled === 'on',
      intervalHours: parseInt(body.backupIntervalHours, 10) || 24,
    },
  };
}

// ---------- Foto-Moderation ----------

router.get('/events/:id/moderate', async (req, res) => {
  const event = await dataStore.getEvent(req.params.id);
  if (!event) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
  const photos = await dataStore.getMetadata(event.id);

  const groups = new Map();
  for (const p of photos) {
    if (!groups.has(p.guestFolder)) groups.set(p.guestFolder, { guestName: p.guestName, guestFolder: p.guestFolder, photos: [] });
    groups.get(p.guestFolder).photos.push(p);
  }
  const guestGroups = Array.from(groups.values()).sort((a, b) => a.guestName.localeCompare(b.guestName));
  for (const g of guestGroups) {
    g.photos.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
  }

  res.render('admin/moderate', { event, guestGroups });
});

router.post('/events/:id/photos/:photoId/approve', csrf.verifyToken, async (req, res) => {
  await dataStore.updatePhotoStatus(req.params.id, req.params.photoId, 'approved');
  res.redirect(req.get('referer') || `/admin/events/${req.params.id}/moderate`);
});

router.post('/events/:id/photos/:photoId/reject', csrf.verifyToken, async (req, res) => {
  await dataStore.updatePhotoStatus(req.params.id, req.params.photoId, 'rejected');
  res.redirect(req.get('referer') || `/admin/events/${req.params.id}/moderate`);
});

router.post('/events/:id/photos/:photoId/delete', csrf.verifyToken, async (req, res) => {
  await dataStore.deletePhoto(req.params.id, req.params.photoId);
  res.redirect(req.get('referer') || `/admin/events/${req.params.id}/moderate`);
});

router.post('/events/:id/bulk', csrf.verifyToken, async (req, res) => {
  const ids = Array.isArray(req.body.photoIds) ? req.body.photoIds : [req.body.photoIds].filter(Boolean);
  const { action } = req.body;
  if (action === 'approve') await dataStore.updatePhotosStatusBulk(req.params.id, ids, 'approved');
  else if (action === 'reject') await dataStore.updatePhotosStatusBulk(req.params.id, ids, 'rejected');
  else if (action === 'delete') await dataStore.deletePhotosBulk(req.params.id, ids);
  res.redirect(req.get('referer') || `/admin/events/${req.params.id}/moderate`);
});

// ---------- Medien & Downloads ----------

router.get('/events/:id/media/:photoId/:variant(thumb|original)', async (req, res) => {
  const photo = await dataStore.getPhoto(req.params.id, req.params.photoId);
  if (!photo) return res.status(404).end();
  const paths = dataStore.paths(req.params.id);
  if (req.params.variant === 'thumb' && photo.thumbFilename) {
    return res.sendFile(path.join(paths.thumbsDir(photo.guestFolder), photo.thumbFilename));
  }
  return res.sendFile(path.join(paths.originalDir(photo.guestFolder), photo.storedFilename));
});

function uniqueArcNames(photos) {
  const seen = new Map();
  return photos.map((p) => {
    let name = p.originalFilename;
    const count = seen.get(name) || 0;
    seen.set(name, count + 1);
    if (count > 0) {
      const ext = path.extname(name);
      const base = path.basename(name, ext);
      name = `${base}_${count}${ext}`;
    }
    return { photo: p, arcName: name };
  });
}

router.get('/events/:id/download-all', async (req, res) => {
  const event = await dataStore.getEvent(req.params.id);
  if (!event) return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Event existiert nicht.' });
  const photos = await dataStore.getMetadata(req.params.id);
  const paths = dataStore.paths(req.params.id);
  const files = uniqueArcNames(photos).map(({ photo, arcName }) => ({
    filePath: path.join(paths.originalDir(photo.guestFolder), photo.storedFilename),
    arcName: `${photo.guestName}/${arcName}`,
  }));
  await streamZip(res, `${event.name.replace(/[^a-z0-9]+/gi, '_')}_alle.zip`, files);
});

router.get('/events/:id/download-guest/:guestFolder', async (req, res) => {
  const photos = await dataStore.getPhotosByEvent(req.params.id, { guestFolder: req.params.guestFolder });
  if (!photos.length) return res.status(404).send('Keine Fotos gefunden.');
  const paths = dataStore.paths(req.params.id);
  const files = uniqueArcNames(photos).map(({ photo, arcName }) => ({
    filePath: path.join(paths.originalDir(photo.guestFolder), photo.storedFilename),
    arcName,
  }));
  await streamZip(res, `${photos[0].guestName.replace(/[^a-z0-9]+/gi, '_')}.zip`, files);
});

module.exports = router;
