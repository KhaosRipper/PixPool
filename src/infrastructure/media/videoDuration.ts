import fs from 'node:fs/promises';
import zlib from 'node:zlib';

const MAX_MOOV_BYTES = 64 * 1024 * 1024;

interface BoxSlice {
  type: string;
  payload: Buffer;
  nextOffset: number;
}

function readBufferBox(buf: Buffer, offset: number): BoxSlice | null {
  if (offset + 8 > buf.length) return null;
  const size32 = buf.readUInt32BE(offset);
  const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
  let boxSize = size32;
  let headerLen = 8;

  if (size32 === 1) {
    if (offset + 16 > buf.length) return null;
    boxSize = Number(buf.readBigUInt64BE(offset + 8));
    headerLen = 16;
  } else if (size32 === 0) {
    boxSize = buf.length - offset;
  }

  if (boxSize < headerLen || offset + boxSize > buf.length) return null;
  return {
    type,
    payload: buf.subarray(offset + headerLen, offset + boxSize),
    nextOffset: offset + boxSize,
  };
}

function parseFullBoxDuration(payload: Buffer): number | null {
  if (payload.length < 20) return null;
  const version = payload[0];
  if (version === 0) {
    const timescale = payload.readUInt32BE(12);
    const duration = payload.readUInt32BE(16);
    if (timescale === 0 || duration === 0xffffffff) return null;
    return duration / timescale;
  }
  if (version === 1) {
    if (payload.length < 32) return null;
    const timescale = payload.readUInt32BE(20);
    const duration64 = payload.readBigUInt64BE(24);
    if (timescale === 0 || duration64 === 0xffffffffffffffffn) return null;
    return Number(duration64) / timescale;
  }
  return null;
}

function findTrackDuration(trakPayload: Buffer): number | null {
  let offset = 0;
  while (offset < trakPayload.length) {
    const box = readBufferBox(trakPayload, offset);
    if (!box) break;
    if (box.type === 'mdia') {
      let inner = 0;
      while (inner < box.payload.length) {
        const mdiaBox = readBufferBox(box.payload, inner);
        if (!mdiaBox) break;
        if (mdiaBox.type === 'mdhd') {
          return parseFullBoxDuration(mdiaBox.payload);
        }
        inner = mdiaBox.nextOffset;
      }
    }
    offset = box.nextOffset;
  }
  return null;
}

function parseCompressedMoov(cmovPayload: Buffer, depth: number): number | null {
  let compression = '';
  let compressedData: Buffer | null = null;
  let offset = 0;

  while (offset < cmovPayload.length) {
    const box = readBufferBox(cmovPayload, offset);
    if (!box) break;
    if (box.type === 'dcom' && box.payload.length >= 4) {
      compression = box.payload.subarray(0, 4).toString('ascii');
    } else if (box.type === 'cmvd' && box.payload.length > 4) {
      compressedData = box.payload.subarray(4);
    }
    offset = box.nextOffset;
  }

  if (compression !== 'zlib' || !compressedData) return null;
  try {
    const inflated = zlib.inflateSync(compressedData, { maxOutputLength: 32 * 1024 * 1024 });
    const outer = readBufferBox(inflated, 0);
    if (outer && outer.type === 'moov') {
      return parseMoovDurationSeconds(outer.payload, depth + 1);
    }
    return parseMoovDurationSeconds(inflated, depth + 1);
  } catch {
    return null;
  }
}

export function parseMoovDurationSeconds(moovPayload: Buffer, depth = 0): number | null {
  if (depth > 2) return null;
  let mvhdSeconds: number | null = null;
  let maxTrackSeconds = 0;
  let offset = 0;

  while (offset < moovPayload.length) {
    const box = readBufferBox(moovPayload, offset);
    if (!box) break;

    if (box.type === 'mvhd') {
      mvhdSeconds = parseFullBoxDuration(box.payload);
    } else if (box.type === 'trak') {
      const trackSec = findTrackDuration(box.payload);
      if (trackSec !== null && trackSec > maxTrackSeconds) {
        maxTrackSeconds = trackSec;
      }
    } else if (box.type === 'cmov') {
      const cmovSec = parseCompressedMoov(box.payload, depth);
      if (cmovSec !== null) return cmovSec;
    }

    offset = box.nextOffset;
  }

  const chosen = mvhdSeconds !== null && mvhdSeconds > 0 ? mvhdSeconds : maxTrackSeconds;
  if (!Number.isFinite(chosen) || chosen <= 0) return null;
  return Math.round(chosen * 100) / 100;
}

export async function getMp4MovDurationSeconds(filePath: string): Promise<number | null> {
  const fh = await fs.open(filePath, 'r');
  try {
    const stat = await fh.stat();
    const hdrBuf = Buffer.alloc(16);
    let offset = 0;

    while (offset + 8 <= stat.size) {
      const { bytesRead } = await fh.read(hdrBuf, 0, 16, offset);
      if (bytesRead < 8) break;

      const size32 = hdrBuf.readUInt32BE(0);
      const type = hdrBuf.subarray(4, 8).toString('ascii');
      let boxSize = size32;
      let headerLen = 8;

      if (size32 === 1) {
        if (bytesRead < 16) break;
        boxSize = Number(hdrBuf.readBigUInt64BE(8));
        headerLen = 16;
      } else if (size32 === 0) {
        boxSize = stat.size - offset;
      }

      if (!Number.isFinite(boxSize) || boxSize < headerLen || offset + boxSize > stat.size) {
        break;
      }

      if (type === 'moov') {
        const payloadLen = boxSize - headerLen;
        if (payloadLen <= 0 || payloadLen > MAX_MOOV_BYTES) return null;
        const moovBuf = Buffer.allocUnsafe(payloadLen);
        let readTotal = 0;
        while (readTotal < payloadLen) {
          const chunk = await fh.read(
            moovBuf,
            readTotal,
            payloadLen - readTotal,
            offset + headerLen + readTotal
          );
          if (chunk.bytesRead === 0) break;
          readTotal += chunk.bytesRead;
        }
        return readTotal === payloadLen ? parseMoovDurationSeconds(moovBuf) : null;
      }

      offset += boxSize;
    }

    return null;
  } finally {
    await fh.close();
  }
}

export const readVideoDurationSeconds = getMp4MovDurationSeconds;
