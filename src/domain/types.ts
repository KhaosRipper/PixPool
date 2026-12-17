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

export interface EventConfig {
  id: string;
  name: string;
  template: string;
  password: string;
  uploadWindow: TimeWindow;
  visibilityWindow: TimeWindow;
  showUploaderNames: boolean;
  autoApprove: boolean;
  backup: BackupConfig;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateEventInput {
  id?: string;
  name: string;
  template: string;
  password: string;
  uploadWindow?: TimeWindow;
  visibilityWindow?: TimeWindow;
  showUploaderNames?: boolean;
  autoApprove?: boolean;
  backup?: BackupConfig;
  archived?: boolean;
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
}

export interface EventStats {
  totalUploads: number;
  approved: number;
  pending: number;
  rejected: number;
  guestCount: number;
  totalBytes: number;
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
    csrfToken?: string;
    events?: Record<string, GuestSessionState>;
  }
}
