import type { EventConfig } from '../domain/types.js';
import type { AppLogger } from './logger.js';
import type { DataStore } from './storage/dataStore.js';

const GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;
const DAILY_CHECK_MS = 24 * 60 * 60 * 1000;

export class BackupScheduler {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private expiryTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly dataStore: DataStore,
    private readonly logger: AppLogger
  ) {}

  clearSchedule(eventId: string): void {
    const existing = this.timers.get(eventId);
    if (existing) {
      clearInterval(existing);
      this.timers.delete(eventId);
    }
  }

  scheduleEvent(event: EventConfig): void {
    this.clearSchedule(event.id);
    if (!event.backup?.enabled) return;
    const hours = Math.max(1, Number(event.backup.intervalHours) || 24);
    const ms = hours * 60 * 60 * 1000;
    const timer = setInterval(() => {
      this.dataStore.backupEvent(event.id).catch((err: Error) => {
        this.logger.error({ eventId: event.id, err: err.message }, 'Backup fehlgeschlagen');
      });
    }, ms);
    timer.unref();
    this.timers.set(event.id, timer);
  }

  async processExpiredAccounts(
    now: Date = new Date()
  ): Promise<{ lockedEvents: number; deletedEvents: number }> {
    const [users, events] = await Promise.all([
      this.dataStore.listUsers(),
      this.dataStore.listEvents(),
    ]);
    let lockedEvents = 0;
    let deletedEvents = 0;
    const nowMs = now.getTime();

    for (const user of users) {
      const expiresMs = new Date(user.expiresAt).getTime();
      if (Number.isNaN(expiresMs) || nowMs <= expiresMs) continue;

      const ownedEvents = events.filter((e) => e.ownerId === user.id);
      if (nowMs > expiresMs + GRACE_PERIOD_MS) {
        for (const ev of ownedEvents) {
          this.clearSchedule(ev.id);
          await this.dataStore.deleteEvent(ev.id);
          deletedEvents += 1;
          this.logger.info(
            { userId: user.id, eventId: ev.id },
            'Abgelaufenes Kunden-Event nach 7-tägiger Kulanzfrist gelöscht'
          );
        }
      } else {
        for (const ev of ownedEvents) {
          const currentEndMs = ev.uploadWindow.end
            ? new Date(ev.uploadWindow.end).getTime()
            : Number.POSITIVE_INFINITY;
          if (Number.isNaN(currentEndMs) || currentEndMs > expiresMs) {
            await this.dataStore.updateEvent(ev.id, {
              uploadWindow: { ...ev.uploadWindow, end: user.expiresAt },
            });
            lockedEvents += 1;
            this.logger.info(
              { userId: user.id, eventId: ev.id },
              'Gäste-Upload nach Ablauf des Kundenkontos gesperrt (7 Tage Kulanzfrist aktiv)'
            );
          }
        }
      }
    }

    return { lockedEvents, deletedEvents };
  }

  async initSchedules(): Promise<void> {
    await this.processExpiredAccounts();
    const events = await this.dataStore.listEvents();
    for (const event of events) {
      this.scheduleEvent(event);
    }

    if (this.expiryTimer) {
      clearInterval(this.expiryTimer);
    }
    this.expiryTimer = setInterval(() => {
      this.processExpiredAccounts().catch((err: Error) => {
        this.logger.error({ err: err.message }, 'Ablaufprüfung für Kundenkonten fehlgeschlagen');
      });
    }, DAILY_CHECK_MS);
    this.expiryTimer.unref();
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
    if (this.expiryTimer) {
      clearInterval(this.expiryTimer);
      this.expiryTimer = null;
    }
  }
}
