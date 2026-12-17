import crypto from 'node:crypto';

export function stripControlChars(raw: unknown): string {
  let out = '';
  for (const ch of String(raw ?? '')) {
    const code = ch.charCodeAt(0);
    if (code >= 32 && code !== 127) {
      out += ch;
    }
  }
  return out;
}

export function sanitizeDisplayName(raw: unknown): string {
  return stripControlChars(raw).replace(/[<>]/g, '').trim().slice(0, 80);
}

export function slugify(raw: unknown): string {
  return (
    String(raw ?? '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'gast'
  );
}

export function makeGuestFolderName(displayName: string): string {
  const suffix = crypto.randomBytes(4).toString('hex');
  return `${slugify(displayName)}-${suffix}`;
}
