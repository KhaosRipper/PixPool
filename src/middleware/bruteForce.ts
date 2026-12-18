export interface BruteForceOptions {
  maxAttempts?: number;
  windowMs?: number;
  baseLockMs?: number;
  maxLockMs?: number;
  maxEntries?: number;
  disabled?: boolean;
}

interface AttemptEntry {
  attempts: number;
  firstAttemptAt: number;
  lockedUntil: number;
  lockouts: number;
}

export function formatLockoutMessage(retryAfterSeconds: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Zu viele fehlgeschlagene Versuche. Bitte warte ${minutes} Minute${minutes === 1 ? '' : 'n'} und versuche es erneut.`;
}

export class BruteForceGuard {
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly baseLockMs: number;
  private readonly maxLockMs: number;
  private readonly maxEntries: number;
  private readonly disabled: boolean;
  private readonly entries = new Map<string, AttemptEntry>();

  constructor(opts: BruteForceOptions = {}) {
    this.maxAttempts = opts.maxAttempts ?? 5;
    this.windowMs = opts.windowMs ?? 15 * 60 * 1000;
    this.baseLockMs = opts.baseLockMs ?? 15 * 60 * 1000;
    this.maxLockMs = opts.maxLockMs ?? 24 * 60 * 60 * 1000;
    this.maxEntries = opts.maxEntries ?? 10_000;
    this.disabled = opts.disabled ?? false;
  }

  check(
    keys: readonly string[],
    now = Date.now()
  ): { blocked: boolean; retryAfterSeconds: number } {
    if (this.disabled) {
      return { blocked: false, retryAfterSeconds: 0 };
    }

    let maxLockedUntil = 0;
    for (const key of keys) {
      const entry = this.entries.get(key);
      if (entry && entry.lockedUntil > now && entry.lockedUntil > maxLockedUntil) {
        maxLockedUntil = entry.lockedUntil;
      }
    }

    if (maxLockedUntil > now) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((maxLockedUntil - now) / 1000)),
      };
    }

    return { blocked: false, retryAfterSeconds: 0 };
  }

  recordFailure(
    keys: readonly string[],
    now = Date.now()
  ): { locked: boolean; retryAfterSeconds: number; attempts: number } {
    if (this.disabled) {
      return { locked: false, retryAfterSeconds: 0, attempts: 0 };
    }

    if (this.entries.size >= this.maxEntries) {
      this.prune(now);
      if (this.entries.size >= this.maxEntries) {
        const oldestKey = this.entries.keys().next().value;
        if (oldestKey !== undefined) {
          this.entries.delete(oldestKey);
        }
      }
    }

    let locked = false;
    let maxLockedUntil = 0;
    let maxAttemptsSeen = 0;

    for (const key of keys) {
      let entry = this.entries.get(key);
      if (!entry) {
        entry = { attempts: 0, firstAttemptAt: now, lockedUntil: 0, lockouts: 0 };
        this.entries.set(key, entry);
      } else if (entry.lockedUntil <= now && now - entry.firstAttemptAt > this.windowMs) {
        entry.attempts = 0;
        entry.firstAttemptAt = now;
      }

      if (entry.attempts === 0) {
        entry.firstAttemptAt = now;
      }
      entry.attempts += 1;

      if (entry.attempts >= this.maxAttempts) {
        entry.lockouts += 1;
        const lockDuration = Math.min(this.maxLockMs, this.baseLockMs * 2 ** (entry.lockouts - 1));
        entry.lockedUntil = Math.max(entry.lockedUntil, now + lockDuration);
        entry.attempts = 0;
        entry.firstAttemptAt = now;
        locked = true;
      }

      if (entry.lockedUntil > maxLockedUntil) {
        maxLockedUntil = entry.lockedUntil;
      }
      if (entry.attempts > maxAttemptsSeen) {
        maxAttemptsSeen = entry.attempts;
      }
    }

    const retryAfterSeconds =
      locked && maxLockedUntil > now ? Math.max(1, Math.ceil((maxLockedUntil - now) / 1000)) : 0;

    return { locked, retryAfterSeconds, attempts: maxAttemptsSeen };
  }

  recordSuccess(keys: readonly string[]): void {
    for (const key of keys) {
      this.entries.delete(key);
    }
  }

  prune(now = Date.now()): void {
    for (const [key, entry] of this.entries) {
      if (entry.lockedUntil <= now && now - entry.firstAttemptAt > this.windowMs) {
        this.entries.delete(key);
      }
    }
  }
}
