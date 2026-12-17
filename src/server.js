const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs-extra');

const config = require('./config');
const { version: APP_VERSION } = require('../package.json');
const adminAuth = require('./adminAuth');
const backupScheduler = require('./backupScheduler');
const guestRouter = require('./routes/guest');
const adminRouter = require('./routes/admin');

const app = express();

if (config.TRUST_PROXY) {
  app.set('trust proxy', 1);
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.disable('x-powered-by');

// Health-Check (ohne Sitzung, fuer Docker/Reverse Proxy)
app.get('/healthz', (req, res) => res.json({ status: 'ok' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.get('/favicon.ico', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'img', 'pixpool-icon.png'));
});
app.use(
  express.static(path.join(__dirname, '..', 'public'), {
    maxAge: '1h',
    setHeaders: (res, file) => {
      if (/\.(css|js)$/.test(file)) res.setHeader('Cache-Control', 'public, max-age=300');
    },
  })
);

app.use(
  session({
    name: 'pixpool.sid',
    secret: config.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: 'auto', // nur ueber HTTPS gesetzt (mit TRUST_PROXY hinter Proxy)
      maxAge: 1000 * 60 * 60 * 24 * 14, // 14 Tage
    },
  })
);

app.use((req, res, next) => {
  res.locals.BASE_URL = config.BASE_URL;
  res.locals.APP_VERSION = APP_VERSION;
  next();
});

app.get('/', (req, res) => res.redirect('/admin'));

app.use('/admin', adminRouter);
app.use('/e/:eventId', guestRouter);

app.use((req, res) => {
  res.status(404).render('error', { title: 'Seite nicht gefunden', message: 'Diese Seite existiert nicht.' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('error', { title: 'Fehler', message: 'Es ist ein unerwarteter Fehler aufgetreten.' });
});

async function start() {
  await fs.ensureDir(config.EVENTS_DIR);
  await fs.ensureDir(config.BACKUPS_DIR);
  await adminAuth.ensureMigrated();
  await backupScheduler.initSchedules();

  const server = app.listen(config.PORT, '0.0.0.0', () => {
    console.log(`PixPool läuft auf http://0.0.0.0:${config.PORT}`);
  });
  const shutdown = (signal) => {
    console.log(`${signal} empfangen, fahre herunter ...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error('Start fehlgeschlagen:', err);
  process.exit(1);
});
