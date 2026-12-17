/**
 * Erzeugt einen standardkonformen NFC Forum NDEF URI Record (RTD "U").
 */

const URI_PREFIXES = [
  ['http://www.', 0x01],
  ['https://www.', 0x02],
  ['http://', 0x03],
  ['https://', 0x04],
];

function buildNdefUriRecord(url) {
  if (typeof url !== 'string' || !url.trim()) {
    throw new Error('Gültige URL für NFC-Tag erforderlich.');
  }
  const cleanUrl = url.trim();
  let code = 0x00;
  let rest = cleanUrl;
  for (const [prefix, prefixCode] of URI_PREFIXES) {
    if (cleanUrl.startsWith(prefix)) {
      code = prefixCode;
      rest = cleanUrl.slice(prefix.length);
      break;
    }
  }

  const body = Buffer.from(rest, 'utf8');
  const payload = Buffer.concat([Buffer.from([code]), body]);
  const typeBuf = Buffer.from('U', 'ascii');

  if (payload.length <= 255) {
    // MB=1, ME=1, CF=0, SR=1, IL=0, TNF=0x01 (Well-Known) -> 0xD1
    const header = Buffer.from([0xd1, typeBuf.length, payload.length]);
    return Buffer.concat([header, typeBuf, payload]);
  }

  // Long Record (SR=0 -> 0xC1) mit 4-Byte-Payloadlaenge
  const header = Buffer.alloc(6);
  header[0] = 0xc1;
  header[1] = typeBuf.length;
  header.writeUInt32BE(payload.length, 2);
  return Buffer.concat([header, typeBuf, payload]);
}

function getNfcInfo(url) {
  const record = buildNdefUriRecord(url);
  const byteLength = record.length;
  let chipHint = 'Spezial-Tag (> 872 Bytes)';
  if (byteLength <= 137) chipHint = 'NTAG213 / 215 / 216';
  else if (byteLength <= 492) chipHint = 'NTAG215 / 216';
  else if (byteLength <= 872) chipHint = 'NTAG216';
  return { byteLength, chipHint };
}

module.exports = { buildNdefUriRecord, getNfcInfo };
