import path from 'node:path';
import type { AppConfig } from '../../config/env.js';
import type { EventConfig, EventStats, GuestbookEntry, PhotoRecord } from '../../domain/types.js';
import type { AppLogger } from '../../infrastructure/logger.js';
import {
  buildGuestbookDownloadFilename,
  buildGuestbookMediaMetadata,
  transcodeGuestbookMedia,
} from '../../infrastructure/media/guestbookTranscoder.js';
import { uniqueArchiveNames, type ZipEntry } from '../../infrastructure/media/zipStream.js';
import type { BackupScheduler } from '../../infrastructure/scheduler.js';
import type { DataStore } from '../../infrastructure/storage/dataStore.js';
import { buildNdefUriRecord, getNfcInfo, type NfcTagInfo } from '../../shared/nfc.js';
import { eventQrDataUrl, eventUrl, guestbookQrDataUrl, guestbookUrl } from '../../shared/qr.js';

export interface GuestPhotoGroup {
  guestName: string;
  guestFolder: string;
  photos: PhotoRecord[];
}

export class AdminService {
  constructor(
    private readonly dataStore: DataStore,
    private readonly scheduler: BackupScheduler,
    private readonly cfg: AppConfig
  ) {}

  async listEventsWithStats(
    ownerId?: string
  ): Promise<Array<{ event: EventConfig; stats: EventStats }>> {
    const events = ownerId
      ? await this.dataStore.getEventsByOwner(ownerId)
      : await this.dataStore.listEvents();
    return Promise.all(
      events.map(async (event) => ({
        event,
        stats: await this.dataStore.getEventStats(event.id),
      }))
    );
  }

  async getEventEditPayload(event: EventConfig): Promise<{
    stats: EventStats;
    guestUrl: string;
    qr: string;
    guestbookUrl: string;
    guestbookQr: string;
    guestbookCount: number;
    nfcInfo: NfcTagInfo;
  }> {
    const guestUrl = eventUrl(this.cfg.BASE_URL, event.id, event.password);
    const gbUrl = guestbookUrl(this.cfg.BASE_URL, event.id, event.password);
    const [stats, qr, gbQr, gbEntries] = await Promise.all([
      this.dataStore.getEventStats(event.id),
      eventQrDataUrl(this.cfg.BASE_URL, event.id, event.password),
      guestbookQrDataUrl(this.cfg.BASE_URL, event.id, event.password),
      this.dataStore.getGuestbookEntries(event.id),
    ]);
    return {
      stats,
      guestUrl,
      qr,
      guestbookUrl: gbUrl,
      guestbookQr: gbQr,
      guestbookCount: gbEntries.length,
      nfcInfo: getNfcInfo(guestUrl),
    };
  }

  async getEventPrintPayload(
    event: EventConfig
  ): Promise<{ guestUrl: string; qr: string; guestbookUrl: string; guestbookQr: string }> {
    const guestUrl = eventUrl(this.cfg.BASE_URL, event.id, event.password);
    const gbUrl = guestbookUrl(this.cfg.BASE_URL, event.id, event.password);
    const [qr, gbQr] = await Promise.all([
      eventQrDataUrl(this.cfg.BASE_URL, event.id, event.password, 640),
      guestbookQrDataUrl(this.cfg.BASE_URL, event.id, event.password, 640),
    ]);
    return { guestUrl, qr, guestbookUrl: gbUrl, guestbookQr: gbQr };
  }

  getEventNdefBuffer(event: EventConfig): Buffer {
    return buildNdefUriRecord(eventUrl(this.cfg.BASE_URL, event.id, event.password));
  }

  async createEvent(input: Parameters<DataStore['createEvent']>[0]): Promise<EventConfig> {
    const event = await this.dataStore.createEvent(input);
    this.scheduler.scheduleEvent(event);
    return event;
  }

  async updateEvent(eventId: string, patch: Partial<EventConfig>): Promise<EventConfig> {
    const event = await this.dataStore.updateEvent(eventId, patch);
    this.scheduler.scheduleEvent(event);
    return event;
  }

  async deleteEvent(eventId: string): Promise<void> {
    this.scheduler.clearSchedule(eventId);
    await this.dataStore.deleteEvent(eventId);
  }

  async getGroupedPhotos(eventId: string): Promise<GuestPhotoGroup[]> {
    const photos = await this.dataStore.getMetadata(eventId);
    const groups = new Map<string, GuestPhotoGroup>();
    for (const photo of photos) {
      let group = groups.get(photo.guestFolder);
      if (!group) {
        group = { guestName: photo.guestName, guestFolder: photo.guestFolder, photos: [] };
        groups.set(photo.guestFolder, group);
      }
      group.photos.push(photo);
    }
    const sorted = Array.from(groups.values()).sort((a, b) =>
      a.guestName.localeCompare(b.guestName)
    );
    for (const group of sorted) {
      group.photos.sort(
        (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
      );
    }
    return sorted;
  }

  async buildAllEventZipEntries(eventId: string): Promise<ZipEntry[]> {
    const photos = await this.dataStore.getMetadata(eventId);
    const paths = this.dataStore.paths(eventId);
    return uniqueArchiveNames(photos).map(({ photo, arcName }) => ({
      filePath: path.join(paths.originalDir(photo.guestFolder), photo.storedFilename),
      arcName: `${photo.guestName}/${arcName}`,
    }));
  }

  async ensureStandardGuestbookEntry(
    eventId: string,
    entry: GuestbookEntry,
    logger?: AppLogger
  ): Promise<GuestbookEntry> {
    const targetExt = entry.type === 'video' ? '.mp4' : '.mp3';
    if (path.extname(entry.storedFilename).toLowerCase() === targetExt) {
      return entry;
    }
    const filePath = path.join(this.dataStore.paths(eventId).guestbookDir, entry.storedFilename);
    const result = await transcodeGuestbookMedia(
      filePath,
      entry.type,
      entry.mimeType,
      logger,
      undefined,
      buildGuestbookMediaMetadata(entry.guestName, entry.type, entry.promptText)
    );
    if (result.transcoded) {
      const updated = await this.dataStore.updateGuestbookEntry(eventId, entry.id, {
        storedFilename: result.storedFilename,
        mimeType: result.mimeType,
        size: result.size,
      });
      if (updated) return updated;
    }
    return entry;
  }

  async buildGuestbookZipEntries(eventId: string, logger?: AppLogger): Promise<ZipEntry[]> {
    const entries = await this.dataStore.getGuestbookEntries(eventId);
    const paths = this.dataStore.paths(eventId);
    const used = new Set<string>();
    const out: ZipEntry[] = [];
    const overviewLines: string[] = [
      'PixPool Audio- & Video-Gästebuch – Übersicht & Aufgaben',
      '=====================================================',
      '',
    ];

    for (let idx = 0; idx < entries.length; idx += 1) {
      const ready = await this.ensureStandardGuestbookEntry(eventId, entries[idx]!, logger);
      const baseDownloadName = buildGuestbookDownloadFilename(ready);
      const ext = path.extname(baseDownloadName);
      const stem = path.basename(baseDownloadName, ext);
      let arcName = `${String(idx + 1).padStart(2, '0')}_${baseDownloadName}`;
      let suffix = 2;
      while (used.has(arcName)) {
        arcName = `${String(idx + 1).padStart(2, '0')}_${stem}_${suffix}${ext}`;
        suffix += 1;
      }
      used.add(arcName);
      out.push({
        filePath: path.join(paths.guestbookDir, ready.storedFilename),
        arcName,
      });

      const kindLabel = ready.type === 'video' ? 'Videobotschaft' : 'Sprachnachricht';
      overviewLines.push(
        arcName,
        `  Gast: ${ready.guestName}`,
        `  Typ: ${kindLabel}`,
        `  Datum: ${new Date(ready.createdAt).toLocaleString('de-DE')}`,
        `  Aufgabe / Challenge: ${ready.promptText || 'Freie Botschaft (ohne Aufgabe)'}`,
        ''
      );
    }

    if (out.length > 0) {
      out.unshift({
        content: Buffer.from(overviewLines.join('\n'), 'utf8'),
        arcName: '00_Uebersicht_und_Aufgaben.txt',
      });
    }
    return out;
  }

  async buildGuestZipEntries(
    eventId: string,
    guestFolder: string
  ): Promise<{ guestName: string; files: ZipEntry[] } | null> {
    const photos = await this.dataStore.getPhotosByEvent(eventId, { guestFolder });
    const first = photos[0];
    if (!first) return null;
    const paths = this.dataStore.paths(eventId);
    return {
      guestName: first.guestName,
      files: uniqueArchiveNames(photos).map(({ photo, arcName }) => ({
        filePath: path.join(paths.originalDir(photo.guestFolder), photo.storedFilename),
        arcName,
      })),
    };
  }
}
