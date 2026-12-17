import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

function timingSafeTokenEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function ensureCsrfToken(req: Request, res: Response, next: NextFunction): void {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  }
  res.locals.csrfToken = req.session.csrfToken;
  next();
}

export function extractCsrfToken(req: Request): string | undefined {
  const body = req.body as Record<string, unknown> | undefined;
  const fromBody = typeof body?._csrf === 'string' ? body._csrf : undefined;
  const rawHeader = req.headers['x-csrf-token'];
  const fromHeader = typeof rawHeader === 'string' ? rawHeader : undefined;
  return fromBody ?? fromHeader;
}

export function verifyCsrfToken(req: Request, res: Response, next: NextFunction): void {
  const sent = extractCsrfToken(req);
  const expected = req.session.csrfToken;
  if (!sent || !expected || !timingSafeTokenEqual(sent, expected)) {
    res.status(403).render('error', {
      title: 'Ungültige Anfrage',
      message:
        'Sicherheitstoken ungültig oder abgelaufen. Bitte Seite neu laden und erneut versuchen.',
    });
    return;
  }
  next();
}
