const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
require('dotenv').config();

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

// Session-Geheimnis: aus der Umgebung, sonst ein einmalig erzeugter Zufallswert
// unter data/ (nie ein fester Standardwert im Code).
function resolveSessionSecret() {
  const fromEnv = process.env.SESSION_SECRET;
  if (fromEnv && fromEnv.length >= 16 && !/^change-me|insecure-dev/.test(fromEnv)) return fromEnv;
  const file = path.join(DATA_DIR, '.session-secret');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(file, `${generated}\n`, { mode: 0o600 });
  console.warn('SESSION_SECRET fehlt oder ist ein Platzhalter: verwende zufaelliges Geheimnis aus data/.session-secret.');
  return generated;
}

module.exports = {
  DATA_DIR,
  EVENTS_DIR: path.join(DATA_DIR, 'events'),
  BACKUPS_DIR: path.join(DATA_DIR, 'backups'),
  ADMIN_CONFIG_PATH: path.join(DATA_DIR, 'admin-config.json'),
  ENV_PATH: path.join(__dirname, '..', '.env'),

  PORT: parseInt(process.env.PORT, 10) || 3005,
  // Nur fuer die Erstmigration relevant, siehe adminAuth.js: Danach lebt das
  // gehashte Passwort in data/admin-config.json und dieser Wert wird ignoriert.
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || null,
  SESSION_SECRET: resolveSessionSecret(),
  BASE_URL: process.env.BASE_URL || `http://localhost:${process.env.PORT || 3005}`,
  TRUST_PROXY: process.env.TRUST_PROXY === 'true',

  MAX_UPLOAD_SIZE_IMAGE_MB: parseInt(process.env.MAX_UPLOAD_SIZE_IMAGE, 10) || 20,
  MAX_UPLOAD_SIZE_VIDEO_MB: parseInt(process.env.MAX_UPLOAD_SIZE_VIDEO, 10) || 100,
  MAX_UPLOAD_FILES: parseInt(process.env.MAX_UPLOAD_FILES, 10) || 30,
  UPLOAD_LIMITS_BOUNDS: { imageMin: 1, imageMax: 500, videoMin: 1, videoMax: 2048, filesMin: 1, filesMax: 200 },

  TEMPLATES: [
    { id: 'elegant-wedding', label: 'Elegante Hochzeit' },
    { id: 'vibrant-birthday', label: 'Fröhliche Geburtstagsparty' },
    { id: 'corporate-event', label: 'Firmenevent' },
    { id: 'modern-minimal', label: 'Modern & Minimalistisch' },
    { id: 'rustikales-fest', label: 'Rustikales Fest' },
    { id: 'bunte-party', label: 'Bunte Party' },
    { id: 'bordeaux-gold', label: 'Bordeaux & Gold' },
    { id: 'petrol-koralle', label: 'Petrol & Koralle' },
    { id: 'botanical-garden', label: 'Botanischer Garten' },
    { id: 'midnight-gala', label: 'Mitternachtsgala' },
    { id: 'sunset-boho', label: 'Boho & Sonnenuntergang' },
    { id: 'neon-club', label: 'Neon & Clubnacht' },
    { id: 'polaroid-retro', label: 'Retro & Polaroid' },
    { id: 'winter-wonderland', label: 'Winterzauber' },
  ],

  ALLOWED_IMAGE_EXT: ['.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp'],
  ALLOWED_VIDEO_EXT: ['.mp4', '.mov'],
};
