import type { GuestbookOccasion } from '../config/guestbookPrompts.js';
import type { PlanId } from '../config/plans.js';

export type PhotoStatus = 'pending' | 'approved' | 'rejected';

export type MediaType = 'image' | 'video';

export interface TimeWindow {
  start: string | null;
  end: string | null;
}

export interface BackupConfig {
  enabled: boolean;
  intervalHours: number;
  lastBackupAt?: string | null;
}

export type UserRole = 'superadmin' | 'customer';

export interface CustomerUser {
  id: string;
  email: string;
  name?: string;
  passwordHash?: string;
  stripeCustomerId?: string;
  stripeSessionId: string;
  processedStripeSessionIds?: string[];
  setupTokenHash?: string;
  setupTokenExpiresAt?: string;
  resetTokenHash?: string;
  resetTokenExpiresAt?: string;
  resetRequestedAt?: string;
  plan: PlanId;
  maxEvents: number;
  maxPhotos: number | null;
  maxVideoMinutes: number;
  expiresAt: string;
  createdAt: string;
}

export interface CreateCustomerUserInput {
  id?: string;
  email: string;
  name?: string;
  passwordHash?: string;
  stripeCustomerId?: string;
  stripeSessionId: string;
  processedStripeSessionIds?: string[];
  setupTokenHash?: string;
  setupTokenExpiresAt?: string;
  resetTokenHash?: string;
  resetTokenExpiresAt?: string;
  resetRequestedAt?: string;
  plan?: PlanId;
  maxEvents?: number;
  maxPhotos?: number | null;
  maxVideoMinutes?: number;
  expiresAt: string;
  createdAt?: string;
}

export type GuestbookMediaType = 'audio' | 'video';

export interface GuestbookConfig {
  enabled: boolean;
  occasion: GuestbookOccasion;
  enablePrompts: boolean;
}

export interface GuestbookEntry {
  id: string;
  guestName: string;
  type: GuestbookMediaType;
  mimeType: string;
  storedFilename: string;
  size: number;
  durationSeconds?: number;
  promptText?: string;
  createdAt: string;
}

export interface EventConfig {
  id: string;
  ownerId?: string;
  name: string;
  template: string;
  password: string;
  uploadWindow: TimeWindow;
  visibilityWindow: TimeWindow;
  showUploaderNames: boolean;
  autoApprove: boolean;
  backup: BackupConfig;
  archived: boolean;
  guestbook: GuestbookConfig;
  createdAt: string;
  updatedAt: string;
}

export interface CreateEventInput {
  id?: string;
  ownerId?: string;
  name: string;
  template: string;
  password: string;
  uploadWindow?: TimeWindow;
  visibilityWindow?: TimeWindow;
  showUploaderNames?: boolean;
  autoApprove?: boolean;
  backup?: BackupConfig;
  archived?: boolean;
  guestbook?: Partial<GuestbookConfig>;
}

export interface PhotoRecord {
  id: string;
  status: PhotoStatus;
  likes: number;
  likedBy?: string[];
  uploadedAt: string;
  guestName: string;
  guestFolder: string;
  originalFilename: string;
  storedFilename: string;
  thumbFilename: string | null;
  type: MediaType;
  mimeType: string;
  size: number;
  durationSeconds?: number;
}

export interface EventStats {
  totalUploads: number;
  approved: number;
  pending: number;
  rejected: number;
  guestCount: number;
  totalBytes: number;
  photoCount: number;
  videoCount: number;
  totalVideoSeconds: number;
  guestbookCount: number;
}

export interface UploadLimits {
  maxImageMb: number;
  maxVideoMb: number;
  maxFiles: number;
}

export interface AdminConfig {
  createdAt?: string;
  passwordHash?: string;
  passwordUpdatedAt?: string;
  migratedFromEnv?: boolean;
  uploadLimits?: Partial<UploadLimits>;
  uploadLimitsUpdatedAt?: string;
}

export interface TemplateDef {
  id: string;
  label: string;
}

export interface GuestSessionState {
  authenticated?: boolean;
  guestName?: string;
  guestFolder?: string;
}

declare module 'express-session' {
  interface SessionData {
    isAdmin?: boolean;
    role?: UserRole;
    userId?: string;
    csrfToken?: string;
    events?: Record<string, GuestSessionState>;
  }
}
