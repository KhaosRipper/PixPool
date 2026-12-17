import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import session from 'express-session';

const DEFAULT_TTL_MS = 14 * 24 * 60 * 60 * 1000;

interface StoredSession {
  expiresAt: number;
  session: session.SessionData;
}

export class FileSessionStore extends session.Store {
  private readonly dir: string;
  private readonly ttlMs: number;
  private readonly cleanupTimer: NodeJS.Timeout;

  constructor(options: { dir: string; ttlMs?: number; pruneIntervalMs?: number }) {
    super();
    this.dir = options.dir;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.cleanupTimer = setInterval(
      () => {
        void this.prune();
      },
      options.pruneIntervalMs ?? 60 * 60 * 1000
    );
    this.cleanupTimer.unref();
  }

  stop(): void {
    clearInterval(this.cleanupTimer);
  }

  private fileFor(sid: string): string {
    const hash = crypto.createHash('sha256').update(sid).digest('hex');
    return path.join(this.dir, `${hash}.json`);
  }

  private expiresAt(sess: session.SessionData): number {
    const exp = sess.cookie?.expires;
    if (exp) {
      const t = new Date(exp).getTime();
      if (!Number.isNaN(t)) return t;
    }
    const maxAge = Number(sess.cookie?.maxAge);
    return Date.now() + (Number.isFinite(maxAge) && maxAge > 0 ? maxAge : this.ttlMs);
  }

  override get = (
    sid: string,
    cb: (err?: unknown, session?: session.SessionData | null) => void
  ): void => {
    void (async () => {
      try {
        const raw = await fs.readFile(this.fileFor(sid), 'utf8');
        const data = JSON.parse(raw) as StoredSession;
        if (data.expiresAt && data.expiresAt <= Date.now()) {
          await fs.rm(this.fileFor(sid), { force: true }).catch(() => undefined);
          cb(null, null);
          return;
        }
        cb(null, data.session);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          cb(null, null);
          return;
        }
        cb(err);
      }
    })();
  };

  override set = (sid: string, sess: session.SessionData, cb?: (err?: unknown) => void): void => {
    void (async () => {
      try {
        await fs.mkdir(this.dir, { recursive: true });
        const target = this.fileFor(sid);
        const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
        const payload: StoredSession = { expiresAt: this.expiresAt(sess), session: sess };
        await fs.writeFile(tmp, JSON.stringify(payload), 'utf8');
        await fs.rename(tmp, target);
        cb?.(null);
      } catch (err) {
        cb?.(err);
      }
    })();
  };

  override touch = (sid: string, sess: session.SessionData, cb?: () => void): void => {
    this.set(sid, sess, () => cb?.());
  };

  override destroy = (sid: string, cb?: (err?: unknown) => void): void => {
    void (async () => {
      try {
        await fs.rm(this.fileFor(sid), { force: true });
        cb?.(null);
      } catch (err) {
        cb?.(err);
      }
    })();
  };

  async prune(): Promise<void> {
    try {
      const entries = await fs.readdir(this.dir);
      const now = Date.now();
      for (const name of entries) {
        if (!name.endsWith('.json')) continue;
        const p = path.join(this.dir, name);
        try {
          const data = JSON.parse(await fs.readFile(p, 'utf8')) as StoredSession;
          if (data.expiresAt && data.expiresAt <= now) {
            await fs.rm(p, { force: true }).catch(() => undefined);
          }
        } catch {
          await fs.rm(p, { force: true }).catch(() => undefined);
        }
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }
}
