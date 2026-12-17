import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { EventConfig, PhotoRecord, UploadLimits } from '../../domain/types.js';
import type { AppLogger } from '../../infrastructure/logger.js';
import { classifyFile, verifyMagicBytes } from '../../infrastructure/media/fileType.js';
import { processImage } from '../../infrastructure/media/imageProcessor.js';
import { uniqueArchiveNames, type ZipEntry } from '../../infrastructure/media/zipStream.js';
import type { DataStore } from '../../infrastructure/storage/dataStore.js';

export interface UploadResultSummary {
  success: number;
  errors: string[];
  total: number;
  autoApproved: boolean;
}

export class GuestService {
  constructor(
    private readonly dataStore: DataStore,
    private readonly logger: AppLogger
  ) {}

  passwordMatches(input: unknown, expected: string): boolean {
    if (typeof input !== 'string' || !input) return false;
    const a = crypto.createHash('sha256').update(input).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    return crypto.timingSafeEqual(a, b);
  }

  shuffle<T>(items: readonly T[]): T[] {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(0, i + 1);
      const tmp = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = tmp;
    }
    return copy;
  }

  async processUploadedFiles(
    event: EventConfig,
    guest: { guestName: string; guestFolder: string },
    files: readonly Express.Multer.File[],
    limits: UploadLimits
  ): Promise<UploadResultSummary> {
    const paths = this.dataStore.paths(event.id);
    let success = 0;
    const errors: string[] = [];

    for (const file of files) {
      const info = classifyFile(file.originalname);
      if (!info) {
        await fs.rm(file.path, { force: true }).catch(() => undefined);
        errors.push(`${file.originalname}: nicht unterstütztes Dateiformat.`);
        continue;
      }

      const limitMb = info.type === 'image' ? limits.maxImageMb : limits.maxVideoMb;
      const maxBytes = limitMb * 1024 * 1024;
      if (file.size > maxBytes) {
        await fs.rm(file.path, { force: true }).catch(() => undefined);
        errors.push(`${file.originalname}: zu groß (max. ${limitMb} MB).`);
        continue;
      }

      const validMagic = await verifyMagicBytes(file.path, info.type);
      if (!validMagic) {
        await fs.rm(file.path, { force: true }).catch(() => undefined);
        errors.push(
          `${file.originalname}: Dateiinhalt entspricht keinem gültigen Bild- oder Videoformat.`
        );
        continue;
      }

      let storedFilename = path.basename(file.path);
      let thumbFilename: string | null = null;

      if (info.type === 'image') {
        const jpgName = `${path.basename(file.path, path.extname(file.path))}.jpg`;
        const thumbName = `thumb_${jpgName}`;
        const finalPath = path.join(paths.originalDir(guest.guestFolder), jpgName);
        const thumbPath = path.join(paths.thumbsDir(guest.guestFolder), thumbName);
        try {
          await processImage(file.path, thumbPath);
          if (file.path !== finalPath) {
            await fs.rename(file.path, finalPath);
          }
          storedFilename = jpgName;
          thumbFilename = thumbName;
        } catch (err) {
          this.logger.warn(
            { eventId: event.id, file: file.originalname, err: (err as Error).message },
            'Bildverarbeitung fehlgeschlagen'
          );
          await fs.rm(file.path, { force: true }).catch(() => undefined);
          errors.push(
            `${file.originalname}: Bild konnte nicht verarbeitet werden (bitte als JPG oder PNG hochladen).`
          );
          continue;
        }
      }

      const stat = await fs.stat(path.join(paths.originalDir(guest.guestFolder), storedFilename));
      await this.dataStore.addPhoto(event.id, {
        status: event.autoApprove ? 'approved' : 'pending',
        guestName: guest.guestName,
        guestFolder: guest.guestFolder,
        originalFilename: file.originalname,
        storedFilename,
        thumbFilename,
        type: info.type,
        mimeType: file.mimetype,
        size: stat.size,
      });
      success += 1;
    }

    return {
      success,
      errors,
      total: files.length,
      autoApproved: Boolean(event.autoApprove),
    };
  }

  async getGalleryPhotos(
    event: EventConfig,
    viewerFolder: string
  ): Promise<Array<PhotoRecord & { liked: boolean }>> {
    let photos = await this.dataStore.getPhotosByEvent(event.id, { status: 'approved' });
    photos.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
    if (!event.showUploaderNames) {
      photos = this.shuffle(photos);
    }
    return photos.map((p) => ({
      ...p,
      liked: (p.likedBy ?? []).includes(viewerFolder),
    }));
  }

  async buildApprovedZipEntries(
    eventId: string,
    filterIds?: readonly string[]
  ): Promise<ZipEntry[]> {
    const approved = await this.dataStore.getPhotosByEvent(eventId, { status: 'approved' });
    const idSet = filterIds ? new Set(filterIds) : null;
    const selected = idSet ? approved.filter((p) => idSet.has(p.id)) : approved;
    const paths = this.dataStore.paths(eventId);
    return uniqueArchiveNames(selected).map(({ photo, arcName }) => ({
      filePath: path.join(paths.originalDir(photo.guestFolder), photo.storedFilename),
      arcName,
    }));
  }
}
