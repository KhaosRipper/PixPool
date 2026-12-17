import bcrypt from 'bcryptjs';
import type { AppConfig } from '../../config/env.js';
import type { DataStore } from '../../infrastructure/storage/dataStore.js';

const SALT_ROUNDS = 10;

export class AdminAuthService {
  constructor(
    private readonly dataStore: DataStore,
    private readonly cfg: AppConfig
  ) {}

  async ensureMigrated(): Promise<void> {
    const existing = await this.dataStore.getAdminConfig();
    if (existing?.passwordHash) return;

    if (!this.cfg.ADMIN_PASSWORD) {
      throw new Error(
        'Kein Admin-Passwort vorhanden: Weder data/admin-config.json noch ADMIN_PASSWORD in .env gesetzt.'
      );
    }

    const passwordHash = await bcrypt.hash(this.cfg.ADMIN_PASSWORD, SALT_ROUNDS);
    const now = new Date().toISOString();
    await this.dataStore.saveAdminConfig({
      ...(existing ?? {}),
      createdAt: existing?.createdAt ?? now,
      passwordHash,
      passwordUpdatedAt: now,
      migratedFromEnv: true,
    });
  }

  async verifyPassword(plainPassword: unknown): Promise<boolean> {
    if (typeof plainPassword !== 'string' || !plainPassword) return false;
    const adminCfg = await this.dataStore.getAdminConfig();
    if (!adminCfg?.passwordHash) return false;
    return bcrypt.compare(plainPassword, adminCfg.passwordHash);
  }

  async changePassword(newPassword: string): Promise<void> {
    const adminCfg = await this.dataStore.getAdminConfig();
    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    await this.dataStore.saveAdminConfig({
      ...(adminCfg ?? {}),
      passwordHash,
      passwordUpdatedAt: new Date().toISOString(),
      migratedFromEnv: false,
    });
  }
}
