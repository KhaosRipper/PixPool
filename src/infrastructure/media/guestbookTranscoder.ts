import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GuestbookEntry, GuestbookMediaType } from '../../domain/types.js';
import type { AppLogger } from '../logger.js';

const execFileAsync = promisify(execFile);

export interface TranscodeResult {
  storedPath: string;
  storedFilename: string;
  mimeType: string;
  size: number;
  transcoded: boolean;
}

function targetSpecFor(mediaType: GuestbookMediaType): { ext: '.mp3' | '.mp4'; mimeType: string } {
  return mediaType === 'video'
    ? { ext: '.mp4', mimeType: 'video/mp4' }
    : { ext: '.mp3', mimeType: 'audio/mpeg' };
}

function buildFfmpegArgs(
  inputPath: string,
  outputPath: string,
  mediaType: GuestbookMediaType
): string[] {
  if (mediaType === 'audio') {
    return ['-y', '-i', inputPath, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', outputPath];
  }
  return [
    '-y',
    '-i',
    inputPath,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '24',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    outputPath,
  ];
}

export async function transcodeGuestbookMedia(
  inputPath: string,
  mediaType: GuestbookMediaType,
  currentMime: string,
  logger?: AppLogger,
  ffmpegBin = 'ffmpeg'
): Promise<TranscodeResult> {
  const inputStat = await fs.stat(inputPath);
  const currentExt = path.extname(inputPath).toLowerCase();
  const target = targetSpecFor(mediaType);

  if (currentExt === target.ext) {
    return {
      storedPath: inputPath,
      storedFilename: path.basename(inputPath),
      mimeType: target.mimeType,
      size: inputStat.size,
      transcoded: false,
    };
  }

  const outputFilename = `${crypto.randomUUID()}${target.ext}`;
  const outputPath = path.join(path.dirname(inputPath), outputFilename);

  try {
    await execFileAsync(ffmpegBin, buildFfmpegArgs(inputPath, outputPath, mediaType), {
      timeout: mediaType === 'video' ? 120_000 : 60_000,
    });
    const outStat = await fs.stat(outputPath);
    if (outStat.size === 0) {
      throw new Error('Transkodierte Zieldatei ist leer');
    }
    await fs.rm(inputPath, { force: true }).catch(() => undefined);
    return {
      storedPath: outputPath,
      storedFilename: outputFilename,
      mimeType: target.mimeType,
      size: outStat.size,
      transcoded: true,
    };
  } catch (err) {
    await fs.rm(outputPath, { force: true }).catch(() => undefined);
    logger?.warn(
      { err, mediaType, currentExt, targetExt: target.ext },
      'Gästebuch-Transkodierung nicht verfügbar oder fehlgeschlagen – Originaldatei wird behalten'
    );
    return {
      storedPath: inputPath,
      storedFilename: path.basename(inputPath),
      mimeType: currentMime,
      size: inputStat.size,
      transcoded: false,
    };
  }
}

export function buildGuestbookDownloadFilename(
  entry: Pick<GuestbookEntry, 'guestName' | 'type' | 'storedFilename'>
): string {
  const asciiName = entry.guestName
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  const safeGuest = asciiName || 'gast';
  const kind = entry.type === 'video' ? 'Videobotschaft' : 'Sprachnachricht';
  const ext =
    path.extname(entry.storedFilename).toLowerCase() || (entry.type === 'video' ? '.mp4' : '.mp3');
  return `${safeGuest}_${kind}${ext}`;
}
