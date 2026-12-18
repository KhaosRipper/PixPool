import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function readPackageVersion(): string {
  try {
    const raw = fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed.version ?? '3.0.0';
  } catch {
    return '3.0.0';
  }
}

export const UPLOAD_LIMITS_BOUNDS = {
  imageMin: 1,
  imageMax: 500,
  videoMin: 1,
  videoMax: 2048,
  filesMin: 1,
  filesMax: 200,
} as const;

export const ALLOWED_IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp'] as const;
export const ALLOWED_VIDEO_EXT = ['.mp4', '.mov'] as const;

const emptyToUndefined = (v: unknown) => (v === '' || v === undefined ? undefined : v);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3005),
  BASE_URL: z.string().trim().optional(),
  TRUST_PROXY: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  SESSION_SECRET: z.string().optional(),
  DATA_DIR: z.string().trim().optional(),
  MAX_UPLOAD_SIZE_IMAGE: z.coerce
    .number()
    .int()
    .min(UPLOAD_LIMITS_BOUNDS.imageMin)
    .max(UPLOAD_LIMITS_BOUNDS.imageMax)
    .default(20),
  MAX_UPLOAD_SIZE_VIDEO: z.coerce
    .number()
    .int()
    .min(UPLOAD_LIMITS_BOUNDS.videoMin)
    .max(UPLOAD_LIMITS_BOUNDS.videoMax)
    .default(100),
  MAX_UPLOAD_FILES: z.coerce
    .number()
    .int()
    .min(UPLOAD_LIMITS_BOUNDS.filesMin)
    .max(UPLOAD_LIMITS_BOUNDS.filesMax)
    .default(30),
  STRIPE_SECRET_KEY: z.string().trim().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().trim().optional(),
  STRIPE_PRICE_ID_EVENT: z.string().trim().optional(),
  STRIPE_PRICE_ID_LITE: z.string().trim().optional(),
  STRIPE_PRICE_ID_PLUS: z.string().trim().optional(),
  STRIPE_PRICE_ID_PREMIUM: z.string().trim().optional(),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).default(587)),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().trim().optional(),
  DEFAULT_EVENT_DURATION_DAYS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(3650).default(60)
  ),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
});

export interface AppConfig {
  PROJECT_ROOT: string;
  VIEWS_DIR: string;
  PUBLIC_DIR: string;
  DATA_DIR: string;
  EVENTS_DIR: string;
  BACKUPS_DIR: string;
  SESSIONS_DIR: string;
  ADMIN_CONFIG_PATH: string;
  USERS_PATH: string;
  ENV_PATH: string;
  APP_VERSION: string;
  NODE_ENV: string;
  PORT: number;
  BASE_URL: string;
  TRUST_PROXY: boolean;
  ADMIN_PASSWORD: string | null;
  SESSION_SECRET: string;
  MAX_UPLOAD_SIZE_IMAGE_MB: number;
  MAX_UPLOAD_SIZE_VIDEO_MB: number;
  MAX_UPLOAD_FILES: number;
  STRIPE_SECRET_KEY: string | null;
  STRIPE_WEBHOOK_SECRET: string | null;
  STRIPE_PRICE_ID_EVENT: string | null;
  STRIPE_PRICE_ID_LITE: string | null;
  STRIPE_PRICE_ID_PLUS: string | null;
  STRIPE_PRICE_ID_PREMIUM: string | null;
  SMTP_HOST: string | null;
  SMTP_PORT: number;
  SMTP_USER: string | null;
  SMTP_PASS: string | null;
  SMTP_FROM: string | null;
  DEFAULT_EVENT_DURATION_DAYS: number;
  LOG_LEVEL: string;
  UPLOAD_LIMITS_BOUNDS: typeof UPLOAD_LIMITS_BOUNDS;
  ALLOWED_IMAGE_EXT: readonly string[];
  ALLOWED_VIDEO_EXT: readonly string[];
}

export function resolveSessionSecret(dataDir: string, fromEnv?: string): string {
  if (fromEnv && fromEnv.length >= 16 && !/^change-me|insecure-dev/.test(fromEnv)) {
    return fromEnv;
  }
  const secretFile = path.join(dataDir, '.session-secret');
  try {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(secretFile, `${generated}\n`, { mode: 0o600 });
  return generated;
}

export function loadConfig(rawEnv: NodeJS.ProcessEnv = process.env): AppConfig {
  if (rawEnv === process.env && rawEnv.NODE_ENV !== 'test') {
    dotenv.config({ quiet: true });
  }
  const parsed = envSchema.parse(rawEnv);
  const dataDir = parsed.DATA_DIR ? path.resolve(parsed.DATA_DIR) : path.join(PROJECT_ROOT, 'data');
  const nodeEnv = parsed.NODE_ENV ?? 'development';

  return {
    PROJECT_ROOT,
    VIEWS_DIR: path.join(PROJECT_ROOT, 'src', 'views'),
    PUBLIC_DIR: path.join(PROJECT_ROOT, 'public'),
    DATA_DIR: dataDir,
    EVENTS_DIR: path.join(dataDir, 'events'),
    BACKUPS_DIR: path.join(dataDir, 'backups'),
    SESSIONS_DIR: path.join(dataDir, 'sessions'),
    ADMIN_CONFIG_PATH: path.join(dataDir, 'admin-config.json'),
    USERS_PATH: path.join(dataDir, 'users.json'),
    ENV_PATH: path.join(PROJECT_ROOT, '.env'),
    APP_VERSION: readPackageVersion(),
    NODE_ENV: nodeEnv,
    PORT: parsed.PORT,
    BASE_URL:
      parsed.BASE_URL && parsed.BASE_URL.length > 0
        ? parsed.BASE_URL
        : `http://localhost:${parsed.PORT}`,
    TRUST_PROXY: parsed.TRUST_PROXY === 'true',
    ADMIN_PASSWORD: parsed.ADMIN_PASSWORD || null,
    SESSION_SECRET: resolveSessionSecret(dataDir, parsed.SESSION_SECRET),
    MAX_UPLOAD_SIZE_IMAGE_MB: parsed.MAX_UPLOAD_SIZE_IMAGE,
    MAX_UPLOAD_SIZE_VIDEO_MB: parsed.MAX_UPLOAD_SIZE_VIDEO,
    MAX_UPLOAD_FILES: parsed.MAX_UPLOAD_FILES,
    STRIPE_SECRET_KEY: parsed.STRIPE_SECRET_KEY || null,
    STRIPE_WEBHOOK_SECRET: parsed.STRIPE_WEBHOOK_SECRET || null,
    STRIPE_PRICE_ID_EVENT: parsed.STRIPE_PRICE_ID_EVENT || null,
    STRIPE_PRICE_ID_LITE: parsed.STRIPE_PRICE_ID_LITE || null,
    STRIPE_PRICE_ID_PLUS: parsed.STRIPE_PRICE_ID_PLUS || null,
    STRIPE_PRICE_ID_PREMIUM: parsed.STRIPE_PRICE_ID_PREMIUM || null,
    SMTP_HOST: parsed.SMTP_HOST || null,
    SMTP_PORT: parsed.SMTP_PORT,
    SMTP_USER: parsed.SMTP_USER || null,
    SMTP_PASS: parsed.SMTP_PASS || null,
    SMTP_FROM: parsed.SMTP_FROM || null,
    DEFAULT_EVENT_DURATION_DAYS: parsed.DEFAULT_EVENT_DURATION_DAYS,
    LOG_LEVEL: parsed.LOG_LEVEL ?? (nodeEnv === 'test' ? 'silent' : 'info'),
    UPLOAD_LIMITS_BOUNDS,
    ALLOWED_IMAGE_EXT,
    ALLOWED_VIDEO_EXT,
  };
}
