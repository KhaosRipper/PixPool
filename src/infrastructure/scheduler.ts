import type { EventConfig } from '../domain/types.js';
import type { AppLogger } from './logger.js';
import type { DataStore } from './storage/dataStore.js';

export class BackupScheduler {
  private readonly timers = new Map<string, NodeJS.Timeout>();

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

  async initSchedules(): Promise<void> {
    const events = await this.dataStore.listEvents();
    for (const event of events) {
      this.scheduleEvent(event);
    }
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }
}
