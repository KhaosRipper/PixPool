import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';

export interface RateLimiters {
  loginLimiter: RateLimitRequestHandler;
  passwordResetLimiter: RateLimitRequestHandler;
  settingsLimiter: RateLimitRequestHandler;
  uploadLimiter: RateLimitRequestHandler;
  zipLimiter: RateLimitRequestHandler;
}

export function createRateLimiters(disabled = false): RateLimiters {
  const make = (limit: number, message: string) =>
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit,
      standardHeaders: true,
      legacyHeaders: false,
      skip: () => disabled,
      message,
    });

  return {
    loginLimiter: make(10, 'Zu viele Login-Versuche. Bitte später erneut versuchen.'),
    passwordResetLimiter: make(5, 'Zu viele Passwort-Anfragen. Bitte später erneut versuchen.'),
    settingsLimiter: make(20, 'Zu viele Versuche. Bitte später erneut versuchen.'),
    uploadLimiter: make(30, 'Zu viele Uploads in kurzer Zeit. Bitte später erneut versuchen.'),
    zipLimiter: make(15, 'Zu viele Download-Anfragen. Bitte später erneut versuchen.'),
  };
}
