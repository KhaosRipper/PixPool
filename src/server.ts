import fs from 'node:fs/promises';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createLogger } from './infrastructure/logger.js';
import { BackupScheduler } from './infrastructure/scheduler.js';
import { DataStore } from './infrastructure/storage/dataStore.js';
import { AdminAuthService } from './modules/auth/adminAuth.service.js';

async function start(): Promise<void> {
  const cfg = loadConfig();
  const logger = createLogger(cfg.LOG_LEVEL);
  const dataStore = new DataStore(cfg);
  const adminAuth = new AdminAuthService(dataStore, cfg);
  const scheduler = new BackupScheduler(dataStore, logger);

  await Promise.all([
    fs.mkdir(cfg.EVENTS_DIR, { recursive: true }),
    fs.mkdir(cfg.BACKUPS_DIR, { recursive: true }),
    fs.mkdir(cfg.SESSIONS_DIR, { recursive: true }),
  ]);

  await adminAuth.ensureMigrated();
  await scheduler.initSchedules();

  const { app, close } = createApp({ cfg, logger, dataStore, adminAuth, scheduler });

  const server = app.listen(cfg.PORT, '0.0.0.0', () => {
    logger.info(
      { port: cfg.PORT, version: cfg.APP_VERSION },
      `PixPool läuft auf http://0.0.0.0:${cfg.PORT}`
    );
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Fahre PixPool herunter ...');
    close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err: unknown) => {
  console.error('Start fehlgeschlagen:', err);
  process.exit(1);
});
