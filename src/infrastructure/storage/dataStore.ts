import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AppConfig } from '../../config/env.js';
import {
  getDefaultOccasionForTemplate,
  isValidGuestbookOccasion,
} from '../../config/guestbookPrompts.js';
import { isValidPlanId, PLANS } from '../../config/plans.js';
import type {
  AdminConfig,
  CreateCustomerUserInput,
  CreateEventInput,
  CustomerUser,
  EventConfig,
  EventStats,
  GuestbookConfig,
  GuestbookEntry,
  PhotoRecord,
  PhotoStatus,
  UploadLimits,
} from '../../domain/types.js';
import { JsonStore } from './jsonStore.js';

export interface EventPaths {
  eventDir: string;
  uploadsDir: string;
  guestbookDir: string;
  guestDir: (guestFolder: string) => string;
  originalDir: (guestFolder: string) => string;
  thumbsDir: (guestFolder: string) => string;
}

export class DataStore {
  private readonly store = new JsonStore();
  private envWriteQueue: Promise<void> = Promise.resolve();

  constructor(private readonly cfg: AppConfig) {}

  private eventDir(eventId: string): string {
    return path.join(this.cfg.EVENTS_DIR, eventId);
  }

  private configPath(eventId: string): string {
    return path.join(this.eventDir(eventId), 'config.json');
  }

  private metadataPath(eventId: string): string {
    return path.join(this.eventDir(eventId), 'metadata.json');
  }

  private uploadsDir(eventId: string): string {
    return path.join(this.eventDir(eventId), 'uploads');
  }

  private guestbookDir(eventId: string): string {
    return path.join(this.eventDir(eventId), 'guestbook');
  }

  private guestbookPath(eventId: string): string {
    return path.join(this.eventDir(eventId), 'guestbook.json');
  }

  private guestDir(eventId: string, guestFolder: string): string {
    return path.join(this.uploadsDir(eventId), guestFolder);
  }

  paths(eventId: string): EventPaths {
    return {
      eventDir: this.eventDir(eventId),
      uploadsDir: this.uploadsDir(eventId),
      guestbookDir: this.guestbookDir(eventId),
      guestDir: (gf) => this.guestDir(eventId, gf),
      originalDir: (gf) => path.join(this.guestDir(eventId, gf), 'original'),
      thumbsDir: (gf) => path.join(this.guestDir(eventId, gf), 'thumbs'),
    };
  }

  // ---------- Admin-Konfiguration ----------

  async getAdminConfig(): Promise<AdminConfig | null> {
    return this.store.readJson<AdminConfig | null>(this.cfg.ADMIN_CONFIG_PATH, null);
  }

  async saveAdminConfig(data: AdminConfig): Promise<AdminConfig> {
    return this.store.updateJson<AdminConfig>(this.cfg.ADMIN_CONFIG_PATH, {}, () => data);
  }

  async getUploadLimits(): Promise<UploadLimits> {
    const adminCfg = await this.getAdminConfig();
    const saved = adminCfg?.uploadLimits ?? {};
    const validInt = (v: unknown): v is number =>
      typeof v === 'number' && Number.isInteger(v) && v > 0;
    return {
      maxImageMb: validInt(saved.maxImageMb) ? saved.maxImageMb : this.cfg.MAX_UPLOAD_SIZE_IMAGE_MB,
      maxVideoMb: validInt(saved.maxVideoMb) ? saved.maxVideoMb : this.cfg.MAX_UPLOAD_SIZE_VIDEO_MB,
      maxFiles: validInt(saved.maxFiles) ? saved.maxFiles : this.cfg.MAX_UPLOAD_FILES,
    };
  }

  async saveUploadLimits(limits: UploadLimits): Promise<AdminConfig> {
    return this.store.updateJson<AdminConfig>(this.cfg.ADMIN_CONFIG_PATH, {}, (current) => ({
      ...current,
      uploadLimits: limits,
      uploadLimitsUpdatedAt: new Date().toISOString(),
    }));
  }

  setEnvValue(key: string, value: string): Promise<void> {
    const safeVal = value.replace(/[\r\n\0]/g, '');
    const task = async () => {
      let content = '';
      try {
        content = await fs.readFile(this.cfg.ENV_PATH, 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
      const lines = content.length ? content.split(/\r?\n/) : [];
      let found = false;
      const updated = lines.map((line) => {
        if (line.startsWith(`${key}=`)) {
          found = true;
          return `${key}=${safeVal}`;
        }
        return line;
      });
      while (updated.length > 0 && updated[updated.length - 1] === '') updated.pop();
      if (!found) updated.push(`${key}=${safeVal}`);
      await fs.writeFile(this.cfg.ENV_PATH, `${updated.join('\n')}\n`, 'utf8');
    };
    const next = this.envWriteQueue.then(task, task);
    this.envWriteQueue = next.catch(() => undefined);
    return next;
  }

  // ---------- Kunden-Accounts (Multi-Tenancy) ----------

  private normalizeUser(raw: CustomerUser): CustomerUser {
    const planId = isValidPlanId(raw.plan) ? raw.plan : 'lite';
    const def = PLANS[planId];
    return {
      ...raw,
      plan: planId,
      maxPhotos: raw.maxPhotos === undefined ? def.maxPhotos : raw.maxPhotos,
      maxVideoMinutes:
        typeof raw.maxVideoMinutes === 'number' && Number.isFinite(raw.maxVideoMinutes)
          ? raw.maxVideoMinutes
          : def.maxVideoMinutes,
    };
  }

  async listUsers(): Promise<CustomerUser[]> {
    const users = await this.store.readJson<CustomerUser[]>(this.cfg.USERS_PATH, []);
    return users.map((u) => this.normalizeUser(u));
  }

  async getUserByEmail(email: string): Promise<CustomerUser | null> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return null;
    const users = await this.listUsers();
    return users.find((u) => u.email.toLowerCase() === normalized) ?? null;
  }

  async getUserById(id: string): Promise<CustomerUser | null> {
    if (!id) return null;
    const users = await this.listUsers();
    return users.find((u) => u.id === id) ?? null;
  }

  async getUserByStripeSessionId(sessionId: string): Promise<CustomerUser | null> {
    if (!sessionId) return null;
    const users = await this.listUsers();
    return (
      users.find(
        (u) => u.stripeSessionId === sessionId || u.processedStripeSessionIds?.includes(sessionId)
      ) ?? null
    );
  }

  async createUser(input: CreateCustomerUserInput): Promise<CustomerUser> {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new Error('E-Mail-Adresse darf nicht leer sein');
    }
    let created: CustomerUser | undefined;
    await this.store.updateJson<CustomerUser[]>(this.cfg.USERS_PATH, [], (users) => {
      if (users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
        throw new Error('Ein Benutzer mit dieser E-Mail existiert bereits');
      }
      const planId = isValidPlanId(input.plan) ? input.plan : 'lite';
      const planDef = PLANS[planId];
      const user: CustomerUser = {
        id: input.id ?? crypto.randomUUID(),
        email: normalizedEmail,
        stripeSessionId: input.stripeSessionId,
        processedStripeSessionIds: input.processedStripeSessionIds ?? [input.stripeSessionId],
        plan: planId,
        maxEvents: input.maxEvents ?? 1,
        maxPhotos: input.maxPhotos !== undefined ? input.maxPhotos : planDef.maxPhotos,
        maxVideoMinutes: input.maxVideoMinutes ?? planDef.maxVideoMinutes,
        expiresAt: input.expiresAt,
        createdAt: input.createdAt ?? new Date().toISOString(),
        ...(input.name ? { name: input.name } : {}),
        ...(input.passwordHash ? { passwordHash: input.passwordHash } : {}),
        ...(input.stripeCustomerId ? { stripeCustomerId: input.stripeCustomerId } : {}),
        ...(input.setupTokenHash ? { setupTokenHash: input.setupTokenHash } : {}),
        ...(input.setupTokenExpiresAt ? { setupTokenExpiresAt: input.setupTokenExpiresAt } : {}),
      };
      created = user;
      users.push(user);
      return users;
    });
    return created!;
  }

  async updateUser(id: string, patch: Partial<CustomerUser>): Promise<CustomerUser> {
    let updated: CustomerUser | undefined;
    await this.store.updateJson<CustomerUser[]>(this.cfg.USERS_PATH, [], (users) => {
      const idx = users.findIndex((u) => u.id === id);
      if (idx === -1) throw new Error('Benutzer nicht gefunden');
      const existing = users[idx]!;
      const merged: CustomerUser = { ...existing };
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) {
          delete (merged as unknown as Record<string, unknown>)[key];
        } else {
          (merged as unknown as Record<string, unknown>)[key] = value;
        }
      }
      merged.id = existing.id;
      merged.createdAt = existing.createdAt;
      if (patch.email) {
        merged.email = patch.email.trim().toLowerCase();
      }
      users[idx] = merged;
      updated = merged;
      return users;
    });
    return updated!;
  }

  // ---------- Events ----------

  async listEvents(): Promise<EventConfig[]> {
    await fs.mkdir(this.cfg.EVENTS_DIR, { recursive: true });
    const entries = await fs.readdir(this.cfg.EVENTS_DIR, { withFileTypes: true });
    const ids = entries.filter((e) => e.isDirectory()).map((e) => e.name);
    const events = await Promise.all(ids.map((id) => this.getEvent(id)));
    return events
      .filter((e): e is EventConfig => e !== null)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getEventsByOwner(ownerId: string): Promise<EventConfig[]> {
    const events = await this.listEvents();
    return events.filter((e) => e.ownerId === ownerId);
  }

  private normalizeGuestbookConfig(
    raw: Partial<GuestbookConfig> | undefined,
    template: string
  ): GuestbookConfig {
    return {
      enabled: raw?.enabled ?? true,
      occasion: isValidGuestbookOccasion(raw?.occasion)
        ? raw.occasion
        : getDefaultOccasionForTemplate(template),
      enablePrompts: Boolean(raw?.enablePrompts),
    };
  }

  private normalizeEvent(raw: EventConfig | null): EventConfig | null {
    if (!raw) return null;
    return {
      ...raw,
      guestbook: this.normalizeGuestbookConfig(raw.guestbook, raw.template),
    };
  }

  async getEvent(eventId: string): Promise<EventConfig | null> {
    if (!eventId) return null;
    const raw = await this.store.readJson<EventConfig | null>(this.configPath(eventId), null);
    return this.normalizeEvent(raw);
  }

  async createEvent(data: CreateEventInput): Promise<EventConfig> {
    const id = data.id ?? crypto.randomUUID();
    const now = new Date().toISOString();
    const event: EventConfig = {
      id,
      ...(data.ownerId ? { ownerId: data.ownerId } : {}),
      name: data.name,
      template: data.template,
      password: data.password,
      uploadWindow: data.uploadWindow ?? { start: null, end: null },
      visibilityWindow: data.visibilityWindow ?? { start: null, end: null },
      showUploaderNames: Boolean(data.showUploaderNames),
      autoApprove: Boolean(data.autoApprove),
      backup: data.backup ?? { enabled: false, intervalHours: 24, lastBackupAt: null },
      archived: Boolean(data.archived),
      guestbook: this.normalizeGuestbookConfig(data.guestbook, data.template),
      createdAt: now,
      updatedAt: now,
    };
    await Promise.all([
      fs.mkdir(this.uploadsDir(id), { recursive: true }),
      fs.mkdir(this.guestbookDir(id), { recursive: true }),
    ]);
    await this.store.updateJson<EventConfig | null>(this.configPath(id), null, () => event);
    await this.store.updateJson<PhotoRecord[]>(this.metadataPath(id), [], (m) => m);
    await this.store.updateJson<GuestbookEntry[]>(this.guestbookPath(id), [], (g) => g);
    return event;
  }

  async updateEvent(eventId: string, patch: Partial<EventConfig>): Promise<EventConfig> {
    const updated = await this.store.updateJson<EventConfig | null>(
      this.configPath(eventId),
      null,
      (current) => {
        if (!current) throw new Error('Event nicht gefunden');
        const nextTemplate = patch.template ?? current.template;
        return {
          ...current,
          ...patch,
          id: current.id,
          guestbook: this.normalizeGuestbookConfig(
            patch.guestbook ?? current.guestbook,
            nextTemplate
          ),
          createdAt: current.createdAt,
          updatedAt: new Date().toISOString(),
        };
      }
    );
    return this.normalizeEvent(updated)!;
  }

  async deleteEvent(eventId: string): Promise<void> {
    await fs.rm(this.eventDir(eventId), { recursive: true, force: true });
    try {
      const backups = await fs.readdir(this.cfg.BACKUPS_DIR, { withFileTypes: true });
      const prefix = `${eventId}_`;
      await Promise.all(
        backups
          .filter((entry) => entry.name.startsWith(prefix))
          .map((entry) =>
            fs.rm(path.join(this.cfg.BACKUPS_DIR, entry.name), { recursive: true, force: true })
          )
      );
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    this.store.invalidate(this.eventDir(eventId));
  }

  // ---------- Fotos & Metadaten ----------

  async getMetadata(eventId: string): Promise<PhotoRecord[]> {
    return this.store.readJson<PhotoRecord[]>(this.metadataPath(eventId), []);
  }

  async addPhoto(
    eventId: string,
    photoData: Omit<PhotoRecord, 'id' | 'likes' | 'uploadedAt' | 'status'> & {
      status?: PhotoStatus;
      likes?: number;
    }
  ): Promise<PhotoRecord> {
    const photo: PhotoRecord = {
      id: crypto.randomUUID(),
      status: photoData.status ?? 'pending',
      likes: photoData.likes ?? 0,
      uploadedAt: new Date().toISOString(),
      ...photoData,
    };
    await this.store.updateJson<PhotoRecord[]>(this.metadataPath(eventId), [], (list) => {
      list.push(photo);
      return list;
    });
    return photo;
  }

  async updatePhotoStatus(eventId: string, photoId: string, status: PhotoStatus): Promise<void> {
    await this.store.updateJson<PhotoRecord[]>(this.metadataPath(eventId), [], (list) =>
      list.map((p) => (p.id === photoId ? { ...p, status } : p))
    );
  }

  async updatePhotosStatusBulk(
    eventId: string,
    photoIds: readonly string[],
    status: PhotoStatus
  ): Promise<void> {
    const idSet = new Set(photoIds);
    await this.store.updateJson<PhotoRecord[]>(this.metadataPath(eventId), [], (list) =>
      list.map((p) => (idSet.has(p.id) ? { ...p, status } : p))
    );
  }

  async toggleLike(
    eventId: string,
    photoId: string,
    guestKey: string
  ): Promise<{ likes: number; liked: boolean } | null> {
    let result: { likes: number; liked: boolean } | null = null;
    await this.store.updateJson<PhotoRecord[]>(this.metadataPath(eventId), [], (list) =>
      list.map((p) => {
        if (p.id !== photoId) return p;
        const likedBy = new Set(p.likedBy ?? []);
        const liked = !likedBy.has(guestKey);
        if (liked) likedBy.add(guestKey);
        else likedBy.delete(guestKey);
        result = { likes: likedBy.size, liked };
        return { ...p, likedBy: Array.from(likedBy), likes: likedBy.size };
      })
    );
    return result;
  }

  private async removePhotoFiles(eventId: string, photo: PhotoRecord): Promise<void> {
    const orig = path.join(
      this.guestDir(eventId, photo.guestFolder),
      'original',
      photo.storedFilename
    );
    await fs.rm(orig, { force: true }).catch(() => undefined);
    if (photo.thumbFilename) {
      const thumb = path.join(
        this.guestDir(eventId, photo.guestFolder),
        'thumbs',
        photo.thumbFilename
      );
      await fs.rm(thumb, { force: true }).catch(() => undefined);
    }
  }

  async deletePhoto(eventId: string, photoId: string): Promise<void> {
    await this.deletePhotosBulk(eventId, [photoId]);
  }

  async deletePhotosBulk(eventId: string, photoIds: readonly string[]): Promise<void> {
    const idSet = new Set(photoIds);
    if (idSet.size === 0) return;
    const list = await this.getMetadata(eventId);
    const toRemove = list.filter((p) => idSet.has(p.id));
    await Promise.all(toRemove.map((p) => this.removePhotoFiles(eventId, p)));
    await this.store.updateJson<PhotoRecord[]>(this.metadataPath(eventId), [], (current) =>
      current.filter((p) => !idSet.has(p.id))
    );
  }

  async getPhotosByEvent(
    eventId: string,
    filter: { status?: PhotoStatus; guestFolder?: string } = {}
  ): Promise<PhotoRecord[]> {
    const list = await this.getMetadata(eventId);
    return list.filter((p) => {
      if (filter.status && p.status !== filter.status) return false;
      if (filter.guestFolder && p.guestFolder !== filter.guestFolder) return false;
      return true;
    });
  }

  async getPhoto(eventId: string, photoId: string): Promise<PhotoRecord | null> {
    const list = await this.getMetadata(eventId);
    return list.find((p) => p.id === photoId) ?? null;
  }

  async getEventStats(eventId: string): Promise<EventStats> {
    const [list, guestbookEntries] = await Promise.all([
      this.getMetadata(eventId),
      this.getGuestbookEntries(eventId),
    ]);
    let approved = 0;
    let pending = 0;
    let totalBytes = 0;
    let photoCount = 0;
    let videoCount = 0;
    let totalVideoSeconds = 0;
    const guestNames = new Set<string>();
    for (const p of list) {
      if (p.status === 'approved') approved += 1;
      else if (p.status === 'pending') pending += 1;
      if (p.type === 'video') {
        videoCount += 1;
        totalVideoSeconds += p.durationSeconds ?? 0;
      } else {
        photoCount += 1;
      }
      totalBytes += p.size || 0;
      guestNames.add(p.guestFolder);
    }
    return {
      totalUploads: list.length,
      approved,
      pending,
      rejected: list.length - approved - pending,
      guestCount: guestNames.size,
      totalBytes,
      photoCount,
      videoCount,
      totalVideoSeconds: Math.round(totalVideoSeconds * 100) / 100,
      guestbookCount: guestbookEntries.length,
    };
  }

  async getOwnerUsage(
    ownerId: string
  ): Promise<{ photoCount: number; videoCount: number; totalVideoSeconds: number }> {
    const events = await this.getEventsByOwner(ownerId);
    const statsList = await Promise.all(events.map((e) => this.getEventStats(e.id)));
    return statsList.reduce(
      (acc, st) => ({
        photoCount: acc.photoCount + st.photoCount,
        videoCount: acc.videoCount + st.videoCount,
        totalVideoSeconds: Math.round((acc.totalVideoSeconds + st.totalVideoSeconds) * 100) / 100,
      }),
      { photoCount: 0, videoCount: 0, totalVideoSeconds: 0 }
    );
  }

  async backupEvent(eventId: string): Promise<string> {
    await fs.mkdir(this.cfg.BACKUPS_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(this.cfg.BACKUPS_DIR, `${eventId}_${stamp}`);
    await fs.cp(this.eventDir(eventId), dest, { recursive: true });
    const current = await this.getEvent(eventId);
    if (current) {
      await this.updateEvent(eventId, {
        backup: { ...current.backup, lastBackupAt: new Date().toISOString() },
      });
    }
    return dest;
  }

  // ---------- Audio- & Video-Gästebuch ----------

  async getGuestbookEntries(eventId: string): Promise<GuestbookEntry[]> {
    const entries = await this.store.readJson<GuestbookEntry[]>(this.guestbookPath(eventId), []);
    return [...entries].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  async getGuestbookEntry(eventId: string, entryId: string): Promise<GuestbookEntry | null> {
    const entries = await this.getGuestbookEntries(eventId);
    return entries.find((entry) => entry.id === entryId) ?? null;
  }

  async addGuestbookEntry(
    eventId: string,
    input: Omit<GuestbookEntry, 'id' | 'createdAt'>
  ): Promise<GuestbookEntry> {
    await fs.mkdir(this.guestbookDir(eventId), { recursive: true });
    const entry: GuestbookEntry = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...input,
    };
    await this.store.updateJson<GuestbookEntry[]>(this.guestbookPath(eventId), [], (list) => {
      list.push(entry);
      return list;
    });
    return entry;
  }

  async deleteGuestbookEntry(eventId: string, entryId: string): Promise<void> {
    const existing = await this.getGuestbookEntry(eventId, entryId);
    if (existing) {
      await fs
        .rm(path.join(this.guestbookDir(eventId), existing.storedFilename), { force: true })
        .catch(() => undefined);
    }
    await this.store.updateJson<GuestbookEntry[]>(this.guestbookPath(eventId), [], (list) =>
      list.filter((entry) => entry.id !== entryId)
    );
  }

  async updateGuestbookEntry(
    eventId: string,
    entryId: string,
    patch: Partial<GuestbookEntry>
  ): Promise<GuestbookEntry | null> {
    let updated: GuestbookEntry | null = null;
    await this.store.updateJson<GuestbookEntry[]>(this.guestbookPath(eventId), [], (list) =>
      list.map((entry) => {
        if (entry.id !== entryId) return entry;
        updated = {
          ...entry,
          ...patch,
          id: entry.id,
          createdAt: entry.createdAt,
        };
        return updated;
      })
    );
    return updated;
  }
}
