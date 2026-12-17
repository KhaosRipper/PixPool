import fs from 'node:fs/promises';
import path from 'node:path';

export class JsonStore {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly cache = new Map<string, unknown>();

  private enqueue<T>(filePath: string, task: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(filePath) ?? Promise.resolve();
    const next = prev.then(task, task);
    const tracked = next.finally(() => {
      if (this.queues.get(filePath) === tracked) {
        this.queues.delete(filePath);
      }
    });
    this.queues.set(filePath, tracked);
    return next;
  }

  async readJson<T>(filePath: string, defaultValue: T): Promise<T> {
    if (this.cache.has(filePath)) {
      return structuredClone(this.cache.get(filePath)) as T;
    }
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const data = JSON.parse(raw) as T;
      this.cache.set(filePath, data);
      return structuredClone(data);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return structuredClone(defaultValue);
      }
      throw err;
    }
  }

  async writeJsonAtomic<T>(filePath: string, data: T): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    await fs.writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    await fs.rename(tmpPath, filePath);
    this.cache.set(filePath, structuredClone(data));
  }

  updateJson<T>(
    filePath: string,
    defaultValue: T,
    mutator: (current: T) => T | void | Promise<T | void>
  ): Promise<T> {
    return this.enqueue(filePath, async () => {
      const current = await this.readJson(filePath, defaultValue);
      const result = await mutator(current);
      const toWrite = result === undefined ? current : result;
      await this.writeJsonAtomic(filePath, toWrite);
      return structuredClone(toWrite);
    });
  }

  invalidate(prefix: string): void {
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }
}
