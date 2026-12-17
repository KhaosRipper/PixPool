import type { NextFunction, Request, Response } from 'express';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUEST_FOLDER_RE = /^[a-z0-9-]{1,80}$/;

export function validateUuidValue(value: string): boolean {
  return UUID_RE.test(value);
}

export function validateUuidParam(
  _req: Request,
  res: Response,
  next: NextFunction,
  value: string
): void {
  if (!validateUuidValue(value)) {
    res.status(404).render('error', {
      title: 'Nicht gefunden',
      message: 'Diese Seite existiert nicht.',
    });
    return;
  }
  next();
}

export function validateGuestFolderParam(
  _req: Request,
  res: Response,
  next: NextFunction,
  value: string
): void {
  if (!GUEST_FOLDER_RE.test(value)) {
    res.status(404).end();
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.session.isAdmin) {
    next();
    return;
  }
  res.redirect('/admin/login');
}

export function requireGuestAuth(req: Request, res: Response, next: NextFunction): void {
  const eventId = String(req.params.eventId ?? '');
  const guestSession = req.session.events?.[eventId];
  if (!guestSession?.authenticated) {
    res.redirect(`/e/${eventId}`);
    return;
  }
  next();
}

export function requireGuestName(req: Request, res: Response, next: NextFunction): void {
  const eventId = String(req.params.eventId ?? '');
  const guestSession = req.session.events?.[eventId];
  if (!guestSession?.authenticated || !guestSession.guestName) {
    res.redirect(`/e/${eventId}`);
    return;
  }
  next();
}
