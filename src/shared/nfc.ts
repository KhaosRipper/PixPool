const URI_PREFIXES: ReadonlyArray<readonly [string, number]> = [
  ['http://www.', 0x01],
  ['https://www.', 0x02],
  ['http://', 0x03],
  ['https://', 0x04],
];

export interface NfcTagInfo {
  byteLength: number;
  chipHint: string;
}

export function buildNdefUriRecord(url: string): Buffer {
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    throw new Error('Gültige URL für NFC-Tag erforderlich.');
  }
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
    const header = Buffer.from([0xd1, typeBuf.length, payload.length]);
    return Buffer.concat([header, typeBuf, payload]);
  }

  const header = Buffer.alloc(6);
  header[0] = 0xc1;
  header[1] = typeBuf.length;
  header.writeUInt32BE(payload.length, 2);
  return Buffer.concat([header, typeBuf, payload]);
}

export function getNfcInfo(url: string): NfcTagInfo {
  const byteLength = buildNdefUriRecord(url).length;
  let chipHint = 'Spezial-Tag (> 872 Bytes)';
  if (byteLength <= 137) chipHint = 'NTAG213 / 215 / 216';
  else if (byteLength <= 492) chipHint = 'NTAG215 / 216';
  else if (byteLength <= 872) chipHint = 'NTAG216';
  return { byteLength, chipHint };
}
