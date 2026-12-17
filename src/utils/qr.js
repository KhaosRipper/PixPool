const QRCode = require('qrcode');
const { BASE_URL } = require('../config');

function eventUrl(eventId, password) {
  const url = new URL(`/e/${eventId}`, BASE_URL);
  url.searchParams.set('pwd', password);
  return url.toString();
}

async function eventQrDataUrl(eventId, password, width = 320) {
  return QRCode.toDataURL(eventUrl(eventId, password), { margin: 1, width });
}

module.exports = { eventUrl, eventQrDataUrl };
