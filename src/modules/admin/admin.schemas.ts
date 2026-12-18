import crypto from 'node:crypto';
import { z } from 'zod';
import { UPLOAD_LIMITS_BOUNDS } from '../../config/env.js';
import {
  getDefaultOccasionForTemplate,
  isValidGuestbookOccasion,
} from '../../config/guestbookPrompts.js';
import { isValidTemplate, TEMPLATES } from '../../config/templates.js';
import type { CreateEventInput } from '../../domain/types.js';
import { stripControlChars } from '../../shared/sanitize.js';

export const loginSchema = z.object({
  email: z.string().trim().optional().default(''),
  password: z.string().min(1, 'Bitte Passwort eingeben.'),
});

export const domainSchema = z
  .string()
  .trim()
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Bitte eine gültige URL eingeben, z.B. https://fotos.meine-domain.de');

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, 'Bitte alle Felder ausfüllen.'),
    newPassword: z.string().min(8, 'Das neue Passwort muss mindestens 8 Zeichen lang sein.'),
    newPasswordRepeat: z.string().min(1, 'Bitte alle Felder ausfüllen.'),
  })
  .refine((d) => d.newPassword === d.newPasswordRepeat, {
    message: 'Die neuen Passwörter stimmen nicht überein.',
  });

export const uploadLimitsSchema = z.object({
  maxImageMb: z.coerce
    .number()
    .int()
    .min(UPLOAD_LIMITS_BOUNDS.imageMin)
    .max(UPLOAD_LIMITS_BOUNDS.imageMax),
  maxVideoMb: z.coerce
    .number()
    .int()
    .min(UPLOAD_LIMITS_BOUNDS.videoMin)
    .max(UPLOAD_LIMITS_BOUNDS.videoMax),
  maxFiles: z.coerce
    .number()
    .int()
    .min(UPLOAD_LIMITS_BOUNDS.filesMin)
    .max(UPLOAD_LIMITS_BOUNDS.filesMax),
});

export const bulkActionSchema = z.object({
  action: z.enum(['approve', 'reject', 'delete']),
  photoIds: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (Array.isArray(v) ? v : v ? [v] : [])),
});

function toIsoOrNull(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseEventForm(body: Record<string, unknown>): CreateEventInput {
  const defaultTemplate = TEMPLATES[0]?.id ?? 'elegant-wedding';
  const template = isValidTemplate(body.template) ? body.template : defaultTemplate;
  const name = stripControlChars(body.name).trim().slice(0, 120) || 'Neues Event';
  const password =
    String(body.password ?? '')
      .trim()
      .slice(0, 60) || crypto.randomBytes(4).toString('hex');

  return {
    name,
    template,
    password,
    uploadWindow: {
      start: toIsoOrNull(body.uploadStart),
      end: toIsoOrNull(body.uploadEnd),
    },
    visibilityWindow: {
      start: toIsoOrNull(body.visibilityStart),
      end: toIsoOrNull(body.visibilityEnd),
    },
    showUploaderNames: body.showUploaderNames === 'on',
    autoApprove: body.autoApprove === 'on',
    archived: body.archived === 'on',
    guestbook: {
      enabled: body.guestbookEnabled === 'on',
      occasion: isValidGuestbookOccasion(body.guestbookOccasion)
        ? body.guestbookOccasion
        : getDefaultOccasionForTemplate(template),
      enablePrompts: body.guestbookPrompts === 'on',
    },
    backup: {
      enabled: body.backupEnabled === 'on',
      intervalHours: Math.max(
        1,
        Number.parseInt(String(body.backupIntervalHours ?? '24'), 10) || 24
      ),
    },
  };
}
