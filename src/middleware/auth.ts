import type { NextFunction, Request, Response } from 'express';
import type { EventConfig, UserRole } from '../domain/types.js';
import { AppError } from './errorHandler.js';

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

export function getSessionRole(req: Request): UserRole | null {
  if (req.session.role === 'superadmin' || req.session.isAdmin === true) {
    return 'superadmin';
  }
  if (
    req.session.role === 'customer' &&
    typeof req.session.userId === 'string' &&
    req.session.userId.length > 0
  ) {
    return 'customer';
  }
  return null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (getSessionRole(req) !== null) {
    next();
    return;
  }
  res.redirect('/admin/login');
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  const role = getSessionRole(req);
  if (role === null) {
    res.redirect('/admin/login');
    return;
  }
  if (role !== 'superadmin') {
    res.status(403).render('error', {
      title: 'Zugriff verweigert',
      message: 'Dieser Bereich ist nur für Super-Administratoren zugänglich.',
    });
    return;
  }
  next();
}

export const requireAdmin = requireSuperAdmin;

export function assertEventAccess(req: Request, event: EventConfig): void {
  const role = getSessionRole(req);
  if (role === 'superadmin') return;
  if (role === 'customer' && req.session.userId && event.ownerId === req.session.userId) {
    return;
  }
  throw new AppError(403, 'Zugriff verweigert', 'Du hast keine Berechtigung für dieses Event.');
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
