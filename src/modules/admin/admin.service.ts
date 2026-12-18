import path from 'node:path';
import type { AppConfig } from '../../config/env.js';
import type { EventConfig, EventStats, PhotoRecord } from '../../domain/types.js';
import { uniqueArchiveNames, type ZipEntry } from '../../infrastructure/media/zipStream.js';
import type { BackupScheduler } from '../../infrastructure/scheduler.js';
import type { DataStore } from '../../infrastructure/storage/dataStore.js';
import { buildNdefUriRecord, getNfcInfo, type NfcTagInfo } from '../../shared/nfc.js';
import { eventQrDataUrl, eventUrl } from '../../shared/qr.js';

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
    nfcInfo: NfcTagInfo;
  }> {
    const guestUrl = eventUrl(this.cfg.BASE_URL, event.id, event.password);
    const [stats, qr] = await Promise.all([
      this.dataStore.getEventStats(event.id),
      eventQrDataUrl(this.cfg.BASE_URL, event.id, event.password),
    ]);
    return { stats, guestUrl, qr, nfcInfo: getNfcInfo(guestUrl) };
  }

  async getEventPrintPayload(event: EventConfig): Promise<{ guestUrl: string; qr: string }> {
    const guestUrl = eventUrl(this.cfg.BASE_URL, event.id, event.password);
    const qr = await eventQrDataUrl(this.cfg.BASE_URL, event.id, event.password, 640);
    return { guestUrl, qr };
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
