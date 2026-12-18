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

export interface GuestbookMediaMetadata {
  artist?: string;
  title?: string;
  comment?: string;
}

function targetSpecFor(mediaType: GuestbookMediaType): { ext: '.mp3' | '.mp4'; mimeType: string } {
  return mediaType === 'video'
    ? { ext: '.mp4', mimeType: 'video/mp4' }
    : { ext: '.mp3', mimeType: 'audio/mpeg' };
}

function sanitizeMetaValue(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\r\n\0]+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 300) : null;
}

export function buildGuestbookMediaMetadata(
  guestName: string,
  mediaType: GuestbookMediaType,
  promptText?: string
): GuestbookMediaMetadata {
  const kindLabel = mediaType === 'video' ? 'Videobotschaft' : 'Sprachnachricht';
  const cleanPrompt = promptText?.trim();
  return {
    artist: guestName,
    title: cleanPrompt || `${kindLabel} von ${guestName}`,
    ...(cleanPrompt ? { comment: `Aufgabe: ${cleanPrompt}` } : {}),
  };
}

function buildMetadataArgs(
  mediaType: GuestbookMediaType,
  metadata?: GuestbookMediaMetadata
): string[] {
  const args: string[] = [];
  if (mediaType === 'audio') {
    args.push('-id3v2_version', '3');
  }
  const artist = sanitizeMetaValue(metadata?.artist);
  const title = sanitizeMetaValue(metadata?.title);
  const comment = sanitizeMetaValue(metadata?.comment);
  if (artist) args.push('-metadata', `artist=${artist}`);
  if (title) args.push('-metadata', `title=${title}`);
  if (comment) args.push('-metadata', `comment=${comment}`);
  return args;
}

function buildFfmpegArgs(
  inputPath: string,
  outputPath: string,
  mediaType: GuestbookMediaType,
  metadata?: GuestbookMediaMetadata
): string[] {
  const metaArgs = buildMetadataArgs(mediaType, metadata);
  if (mediaType === 'audio') {
    return [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '128k',
      ...metaArgs,
      outputPath,
    ];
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
    ...metaArgs,
    outputPath,
  ];
}

export async function transcodeGuestbookMedia(
  inputPath: string,
  mediaType: GuestbookMediaType,
  currentMime: string,
  logger?: AppLogger,
  ffmpegBin = 'ffmpeg',
  metadata?: GuestbookMediaMetadata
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
    await execFileAsync(ffmpegBin, buildFfmpegArgs(inputPath, outputPath, mediaType, metadata), {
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

export function slugifyGerman(raw: string, maxLength: number): string {
  return raw
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLength)
    .replace(/_+$/g, '');
}

export function buildGuestbookDownloadFilename(
  entry: Pick<GuestbookEntry, 'guestName' | 'type' | 'storedFilename' | 'promptText'>
): string {
  const safeGuest = slugifyGerman(entry.guestName, 48) || 'gast';
  const kind = entry.type === 'video' ? 'Videobotschaft' : 'Sprachnachricht';
  const promptSlug = entry.promptText ? slugifyGerman(entry.promptText, 60) : '';
  const ext =
    path.extname(entry.storedFilename).toLowerCase() || (entry.type === 'video' ? '.mp4' : '.mp3');
  return promptSlug ? `${safeGuest}_${kind}_-_${promptSlug}${ext}` : `${safeGuest}_${kind}${ext}`;
}
