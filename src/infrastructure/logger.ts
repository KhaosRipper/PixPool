import pino from 'pino';

export function createLogger(level = process.env.NODE_ENV === 'test' ? 'silent' : 'info') {
  return pino({
    level,
    base: { service: 'pixpool' },
    redact: ['req.headers.authorization', 'req.headers.cookie'],
  });
}

export type AppLogger = ReturnType<typeof createLogger>;
