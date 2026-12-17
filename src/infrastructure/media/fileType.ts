import fs from 'node:fs/promises';
import path from 'node:path';
import { ALLOWED_IMAGE_EXT, ALLOWED_VIDEO_EXT } from '../../config/env.js';
import type { MediaType } from '../../domain/types.js';

export interface FileClassification {
  type: MediaType;
  ext: string;
}

const HEIF_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'mif1',
  'msf1',
  'avif',
]);
const QT_LEGACY_ATOMS = new Set(['moov', 'mdat', 'wide', 'free', 'pnot']);

export function classifyFile(originalName: string): FileClassification | null {
  const ext = path.extname(originalName).toLowerCase();
  if ((ALLOWED_IMAGE_EXT as readonly string[]).includes(ext)) return { type: 'image', ext };
  if ((ALLOWED_VIDEO_EXT as readonly string[]).includes(ext)) return { type: 'video', ext };
  return null;
}

export function detectMagicType(buf: Buffer): MediaType | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image';
  }
  const boxType = buf.subarray(4, 8).toString('ascii');
  if (boxType === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    return HEIF_BRANDS.has(brand) ? 'image' : 'video';
  }
  if (QT_LEGACY_ATOMS.has(boxType)) return 'video';
  return null;
}

export async function verifyMagicBytes(
  filePath: string,
  expectedType: MediaType
): Promise<boolean> {
  const fh = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await fh.read(buf, 0, 16, 0);
    return detectMagicType(buf.subarray(0, bytesRead)) === expectedType;
  } finally {
    await fh.close();
  }
}
