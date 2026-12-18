import fs from 'node:fs/promises';
import path from 'node:path';
import { ALLOWED_IMAGE_EXT, ALLOWED_VIDEO_EXT } from '../../config/env.js';
import type { GuestbookMediaType, MediaType } from '../../domain/types.js';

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

export function detectGuestbookFormat(
  buf: Buffer,
  expectedType: GuestbookMediaType
): { ext: string; mimeType: string } | null {
  if (buf.length < 12) return null;

  // WebM / Matroska EBML header: 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: '.webm', mimeType: expectedType === 'audio' ? 'audio/webm' : 'video/webm' };
  }

  // Ogg container (Opus / Vorbis / Theora): OggS
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return { ext: '.ogg', mimeType: expectedType === 'audio' ? 'audio/ogg' : 'video/ogg' };
  }

  // ISO-BMFF / MP4 / M4A / MOV
  const boxType = buf.subarray(4, 8).toString('ascii');
  if (boxType === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (HEIF_BRANDS.has(brand)) return null;
    if (expectedType === 'audio') {
      return { ext: brand === 'm4a ' ? '.m4a' : '.mp4', mimeType: 'audio/mp4' };
    }
    return brand === 'qt  '
      ? { ext: '.mov', mimeType: 'video/quicktime' }
      : { ext: '.mp4', mimeType: 'video/mp4' };
  }

  if (expectedType === 'video' && QT_LEGACY_ATOMS.has(boxType)) {
    return { ext: '.mov', mimeType: 'video/quicktime' };
  }

  if (expectedType === 'audio') {
    // WAV: RIFF....WAVE
    if (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE'
    ) {
      return { ext: '.wav', mimeType: 'audio/wav' };
    }
    // MP3: ID3 tag oder MPEG audio frame sync
    const b0 = buf[0] ?? 0;
    const b1 = buf[1] ?? 0;
    if (
      buf.subarray(0, 3).toString('ascii') === 'ID3' ||
      (b0 === 0xff && (b1 & 0xe0) === 0xe0 && (b1 & 0x06) !== 0x00)
    ) {
      return { ext: '.mp3', mimeType: 'audio/mpeg' };
    }
  }

  return null;
}

export async function verifyGuestbookMagicBytes(
  filePath: string,
  expectedType: GuestbookMediaType
): Promise<{ ok: boolean; ext: string; mimeType: string }> {
  const fh = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await fh.read(buf, 0, 16, 0);
    const detected = detectGuestbookFormat(buf.subarray(0, bytesRead), expectedType);
    return detected ? { ok: true, ...detected } : { ok: false, ext: '', mimeType: '' };
  } finally {
    await fh.close();
  }
}
