import type { NextFunction, Request, Response } from 'express';
import type { AppLogger } from '../infrastructure/logger.js';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly title: string,
    message: string
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).render('error', {
    title: 'Seite nicht gefunden',
    message: 'Diese Seite existiert nicht.',
  });
}

export function createErrorHandler(logger: AppLogger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof AppError) {
      res.status(err.statusCode).render('error', {
        title: err.title,
        message: err.message,
      });
      return;
    }

    const message = err instanceof Error ? err.message : String(err);
    logger.error(
      { method: req.method, path: req.originalUrl, err: message },
      'Unbehandelter Fehler'
    );
    res.status(500).render('error', {
      title: 'Fehler',
      message: 'Es ist ein unerwarteter Fehler aufgetreten.',
    });
  };
}
