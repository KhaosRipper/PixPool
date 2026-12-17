const crypto = require('crypto');
const express = require('express');
const path = require('path');
const fs = require('fs-extra');
const multer = require('multer');
const { v4: uuid } = require('uuid');

const dataStore = require('../dataStore');
const csrf = require('../middleware/csrf');
const { validateId, requireGuestAuth, requireGuestName } = require('../middleware/auth');
const { loginLimiter } = require('../middleware/rateLimit');
const { sanitizeDisplayName, makeGuestFolderName } = require('../utils/sanitize');
const { classify } = require('../utils/fileType');
const { processImage } = require('../utils/imageProcessing');
const { uploadWindowOpen, galleryVisible } = require('../utils/eventWindows');
const { streamZip } = require('../utils/zip');

const { asyncSafe } = require('../utils/asyncSafe');
const router = asyncSafe(express.Router({ mergeParams: true }));

router.use(csrf.ensureToken);

// Einfache Begrenzung fehlgeschlagener Passwortversuche per Link (GET ?pwd=)
const guestPwdLimiter = (() => {
  const fails = new Map();
  const WINDOW = 15 * 60 * 1000;
  const MAX = 20;
  const recent = (key) => (fails.get(key) || []).filter((t) => Date.now() - t < WINDOW);
  return {
    isLimited: (req) => recent(`${req.ip}|${req.params.eventId}`).length >= MAX,
    hit: (req) => {
      const key = `${req.ip}|${req.params.eventId}`;
      fails.set(key, [...recent(key), Date.now()]);
      if (fails.size > 5000) fails.clear();
    },
  };
})();

router.use(async (req, res, next) => {
  validateId(req, res, async () => {
    try {
      await loadEvent(req, res, next);
    } catch (err) {
      next(err);
    }
  }, req.params.eventId);
});

async function loadEvent(req, res, next) {
  const event = await dataStore.getEvent(req.params.eventId);
  if (!event) {
    return res.status(404).render('error', {
      title: 'Event nicht gefunden',
      message: 'Dieser Link ist ungültig oder das Event wurde entfernt.',
    });
  }
  req.event = event;
  res.locals.event = event;
  res.locals.template = event.template;
  next();
}

// Zeitkonstanter Passwortvergleich
function passwordMatches(input, expected) {
  const a = crypto.createHash('sha256').update(String(input || '')).digest();
  const b = crypto.createHash('sha256').update(String(expected || '')).digest();
  return !!input && crypto.timingSafeEqual(a, b);
}

function guestSessionOf(req) {
  req.session.events = req.session.events || {};
  req.session.events[req.event.id] = req.session.events[req.event.id] || {};
  return req.session.events[req.event.id];
}

// ---------- Login / Namenseingabe ----------

router.get('/', async (req, res) => {
  const gs = guestSessionOf(req);
  const pwd = req.query.pwd;

  if (pwd && !gs.authenticated) {
    if (guestPwdLimiter.isLimited(req)) {
      return res.status(429).render('guest/login', { error: 'Zu viele Versuche. Bitte später erneut versuchen.', prefillPwd: '' });
    }
    if (passwordMatches(pwd, req.event.password)) {
      gs.authenticated = true;
      return res.redirect(`/e/${req.event.id}`);
    }
    guestPwdLimiter.hit(req);
    return res.render('guest/login', { error: 'Falsches Passwort.', prefillPwd: '' });
  }

  if (!gs.authenticated) {
    return res.render('guest/login', { error: null, prefillPwd: '' });
  }
  if (!gs.guestName) {
    return res.render('guest/name', { error: null });
  }
  return res.render('guest/menu', { guestName: gs.guestName });
});

router.post('/login', loginLimiter, csrf.verifyToken, (req, res) => {
  const gs = guestSessionOf(req);
  const { password } = req.body;
  if (passwordMatches(password, req.event.password)) {
    gs.authenticated = true;
    return res.redirect(`/e/${req.event.id}`);
  }
  return res.render('guest/login', { error: 'Falsches Passwort.', prefillPwd: '' });
});

router.post('/name', requireGuestAuth, csrf.verifyToken, async (req, res) => {
  const gs = guestSessionOf(req);
  const first = sanitizeDisplayName(req.body.firstName);
  const last = sanitizeDisplayName(req.body.lastName);
  if (!first || !last) {
    return res.render('guest/name', { error: 'Bitte Vor- und Nachname angeben.' });
  }
  const displayName = `${first} ${last}`;
  const folderName = makeGuestFolderName(displayName);
  gs.guestName = displayName;
  gs.guestFolder = folderName;

  const paths = dataStore.paths(req.event.id);
  await fs.ensureDir(paths.originalDir(folderName));
  await fs.ensureDir(paths.thumbsDir(folderName));

  res.redirect(`/e/${req.event.id}`);
});

router.post('/logout-name', requireGuestAuth, csrf.verifyToken, (req, res) => {
  const gs = guestSessionOf(req);
  delete gs.guestName;
  delete gs.guestFolder;
  res.redirect(`/e/${req.event.id}`);
});

// ---------- Upload ----------

const storage = multer.diskStorage({
  destination: async (req, file, cb) => {
    try {
      const gs = guestSessionOf(req);
      const dir = dataStore.paths(req.event.id).originalDir(gs.guestFolder);
      await fs.ensureDir(dir);
      cb(null, dir);
    } catch (err) {
      cb(err);
    }
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuid()}${ext}`);
  },
});

function createUploadMiddleware(maxImageMb, maxVideoMb, maxFiles) {
  return multer({
    storage,
    limits: {
      fileSize: Math.max(maxImageMb, maxVideoMb) * 1024 * 1024,
      files: maxFiles,
    },
    fileFilter: (req, file, cb) => {
      const info = classify(file.originalname);
      cb(null, !!info);
    },
  });
}

router.get('/upload', requireGuestName, async (req, res) => {
  const open = uploadWindowOpen(req.event);
  const { maxImageMb, maxVideoMb, maxFiles } = await dataStore.getUploadLimits();
  res.render('guest/upload', {
    open,
    maxImageMb,
    maxVideoMb,
    maxFiles,
  });
});

// Entfernt bereits gespeicherte Upload-Dateien (bei abgelehnten Anfragen).
async function discardUploadedFiles(req) {
  await Promise.all((req.files || []).map((f) => fs.remove(f.path).catch(() => {})));
}

router.post(
  '/upload',
  requireGuestName,
  // Zeitfenster vor dem Speichern pruefen, damit nichts auf die Platte gelangt
  (req, res, next) => {
    if (uploadWindowOpen(req.event)) return next();
    return res.status(403).render('error', {
      title: 'Upload nicht möglich',
      message: 'Das Upload-Zeitfenster für dieses Event ist derzeit geschlossen.',
    });
  },
  async (req, res, next) => {
    const limits = await dataStore.getUploadLimits();
    req.uploadLimits = limits;
    createUploadMiddleware(limits.maxImageMb, limits.maxVideoMb, limits.maxFiles).array('photos', limits.maxFiles)(req, res, (err) => {
      if (err) {
        let msg = err.message;
        if (err.code === 'LIMIT_FILE_SIZE') {
          msg = `Eine Datei überschreitet das maximale Upload-Limit (Bilder max. ${limits.maxImageMb} MB, Videos max. ${limits.maxVideoMb} MB).`;
        } else if (err.code === 'LIMIT_FILE_COUNT') {
          msg = `Höchstens ${limits.maxFiles} ${limits.maxFiles === 1 ? 'Datei' : 'Dateien'} pro Upload erlaubt.`;
        }
        return res.status(400).render('guest/upload', {
          open: uploadWindowOpen(req.event),
          maxImageMb: limits.maxImageMb,
          maxVideoMb: limits.maxVideoMb,
          maxFiles: limits.maxFiles,
          error: 'Fehler beim Hochladen: ' + msg,
        });
      }
      next();
    });
  },
  async (req, res, next) => {
    const sent = req.body._csrf || req.headers['x-csrf-token'];
    if (!sent || sent !== req.session.csrfToken) await discardUploadedFiles(req);
    next();
  },
  csrf.verifyToken,
  async (req, res) => {

    const gs = guestSessionOf(req);
    const paths = dataStore.paths(req.event.id);
    const { maxImageMb, maxVideoMb } = req.uploadLimits;
    const files = req.files || [];
    let success = 0;
    const errors = [];

    for (const file of files) {
      const info = classify(file.originalname);
      const limitMb = info.type === 'image' ? maxImageMb : maxVideoMb;
      const maxBytes = limitMb * 1024 * 1024;

      if (file.size > maxBytes) {
        await fs.remove(file.path).catch(() => {});
        errors.push(`${file.originalname}: zu groß (max. ${limitMb} MB).`);
        continue;
      }

      let storedFilename = path.basename(file.path);
      let thumbFilename = null;

      if (info.type === 'image') {
        const jpgName = `${path.basename(file.path, path.extname(file.path))}.jpg`;
        const thumbName = `thumb_${jpgName}`;
        const finalPath = path.join(paths.originalDir(gs.guestFolder), jpgName);
        const thumbPath = path.join(paths.thumbsDir(gs.guestFolder), thumbName);
        try {
          await processImage(file.path, thumbPath);
          if (file.path !== finalPath) {
            await fs.move(file.path, finalPath, { overwrite: true });
          }
          storedFilename = jpgName;
          thumbFilename = thumbName;
        } catch (err) {
          // Nicht verarbeitbare Bilder (z.B. HEIC-Varianten ohne Decoder) wuerden
          // in der Galerie nicht angezeigt: lieber klar ablehnen.
          console.error('Bildverarbeitung fehlgeschlagen:', err.message);
          await fs.remove(file.path).catch(() => {});
          errors.push(`${file.originalname}: Bild konnte nicht verarbeitet werden (bitte als JPG oder PNG hochladen).`);
          continue;
        }
      }

      const finalSize = (await fs.stat(path.join(paths.originalDir(gs.guestFolder), storedFilename))).size;

      await dataStore.addPhoto(req.event.id, {
        status: req.event.autoApprove ? 'approved' : 'pending',
        guestName: gs.guestName,
        guestFolder: gs.guestFolder,
        originalFilename: file.originalname,
        storedFilename,
        thumbFilename,
        type: info.type,
        mimeType: file.mimetype,
        size: finalSize,
      });
      success += 1;
    }

    res.render('guest/upload-result', {
      success,
      errors,
      total: files.length,
      autoApproved: !!req.event.autoApprove,
    });
  }
);

// ---------- Galerie ----------

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

router.get('/gallery', requireGuestName, async (req, res) => {
  const now = new Date();
  const win = req.event.visibilityWindow || {};
  if (win.start && now < new Date(win.start)) {
    return res.render('guest/gallery-closed', {
      message: 'Die Galerie ist noch nicht freigeschaltet. Bitte später erneut vorbeischauen.',
    });
  }
  if (win.end && now > new Date(win.end)) {
    return res.render('guest/gallery-closed', {
      message: 'Dieses Event ist beendet. Bitte wende dich an den Gastgeber, falls du Fragen hast.',
    });
  }

  let photos = await dataStore.getPhotosByEvent(req.event.id, { status: 'approved' });
  photos.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
  if (!req.event.showUploaderNames) {
    photos = shuffle(photos);
  }

  const me = guestSessionOf(req).guestFolder;
  res.render('guest/gallery', {
    photos: photos.map((p) => ({ ...p, liked: (p.likedBy || []).includes(me) })),
    showNames: req.event.showUploaderNames,
  });
});

router.post('/photos/:photoId/like', requireGuestName, csrf.verifyToken, async (req, res) => {
  const photo = await dataStore.getPhoto(req.event.id, req.params.photoId);
  if (!photo || photo.status !== 'approved') {
    return res.status(404).json({ error: 'Foto nicht gefunden.' });
  }
  const gs = guestSessionOf(req);
  const result = await dataStore.toggleLike(req.event.id, req.params.photoId, gs.guestFolder);
  res.json(result);
});

// ---------- Medien ausliefern ----------

router.get('/media/:photoId/:variant(thumb|original)', requireGuestName, async (req, res) => {
  const photo = await dataStore.getPhoto(req.event.id, req.params.photoId);
  if (!photo || photo.status !== 'approved') return res.status(404).end();

  const paths = dataStore.paths(req.event.id);
  // Dateinamen enthalten eine UUID und aendern sich nie: privat cachen
  res.setHeader('Cache-Control', 'private, max-age=86400');
  if (req.params.variant === 'thumb' && photo.thumbFilename) {
    return res.sendFile(path.join(paths.thumbsDir(photo.guestFolder), photo.thumbFilename));
  }
  return res.sendFile(path.join(paths.originalDir(photo.guestFolder), photo.storedFilename));
});

router.get('/photos/:photoId/download', requireGuestName, async (req, res) => {
  const photo = await dataStore.getPhoto(req.event.id, req.params.photoId);
  if (!photo || photo.status !== 'approved') return res.status(404).end();
  const paths = dataStore.paths(req.event.id);
  const filePath = path.join(paths.originalDir(photo.guestFolder), photo.storedFilename);
  res.download(filePath, photo.originalFilename);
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

router.post('/download-zip', requireGuestName, csrf.verifyToken, async (req, res) => {
  // Formular-Post liefert bei genau einer Auswahl einen String, JSON ein Array
  const raw = req.body.photoIds;
  const ids = (Array.isArray(raw) ? raw : [raw]).filter((v) => typeof v === 'string');
  const approved = await dataStore.getPhotosByEvent(req.event.id, { status: 'approved' });
  const selected = approved.filter((p) => ids.includes(p.id));
  if (!selected.length) return res.status(400).send('Keine gültigen Fotos ausgewählt.');

  const paths = dataStore.paths(req.event.id);
  const files = uniqueArcNames(selected).map(({ photo, arcName }) => ({
    filePath: path.join(paths.originalDir(photo.guestFolder), photo.storedFilename),
    arcName,
  }));
  await streamZip(res, `${req.event.name.replace(/[^a-z0-9]+/gi, '_')}_auswahl.zip`, files);
});

router.get('/download-all', requireGuestName, async (req, res) => {
  const approved = await dataStore.getPhotosByEvent(req.event.id, { status: 'approved' });
  if (!approved.length) return res.status(400).send('Es gibt noch keine freigegebenen Fotos.');

  const paths = dataStore.paths(req.event.id);
  const files = uniqueArcNames(approved).map(({ photo, arcName }) => ({
    filePath: path.join(paths.originalDir(photo.guestFolder), photo.storedFilename),
    arcName,
  }));
  await streamZip(res, `${req.event.name.replace(/[^a-z0-9]+/gi, '_')}_alle.zip`, files);
});

module.exports = router;
