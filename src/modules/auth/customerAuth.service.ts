import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { CustomerUser } from '../../domain/types.js';
import type { DataStore } from '../../infrastructure/storage/dataStore.js';

const SALT_ROUNDS = 10;
const DUMMY_BCRYPT_HASH = bcrypt.hashSync('pixpool-timing-guard-placeholder', SALT_ROUNDS);
const RAW_TOKEN_RE = /^[0-9a-f]{64}$/i;
export const RESET_TOKEN_TTL_MINUTES = 60;
const RESET_COOLDOWN_MS = 5 * 60 * 1000;

export function hashSetupToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim().toLowerCase(), 'utf8').digest('hex');
}

export class CustomerAuthService {
  constructor(private readonly dataStore: DataStore) {}

  private generateTimedToken(
    ttlMs: number,
    now = new Date()
  ): { rawToken: string; tokenHash: string; expiresAt: string } {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSetupToken(rawToken);
    const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
    return { rawToken, tokenHash, expiresAt };
  }

  private async findUserByHashedToken(
    rawToken: unknown,
    hashKey: 'setupTokenHash' | 'resetTokenHash',
    expiryKey: 'setupTokenExpiresAt' | 'resetTokenExpiresAt',
    now = new Date()
  ): Promise<CustomerUser | null> {
    if (typeof rawToken !== 'string') return null;
    const trimmed = rawToken.trim();
    if (!RAW_TOKEN_RE.test(trimmed)) return null;

    const candidateBuf = crypto.createHash('sha256').update(trimmed.toLowerCase(), 'utf8').digest();
    const users = await this.dataStore.listUsers();
    let matched: CustomerUser | null = null;

    // Alle Benutzer ohne frühzeitigen Abbruch prüfen (konstante Vergleichszeit)
    for (const user of users) {
      const storedHash = user[hashKey];
      if (!storedHash || !RAW_TOKEN_RE.test(storedHash)) continue;
      const storedBuf = Buffer.from(storedHash, 'hex');
      if (
        storedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(storedBuf, candidateBuf)
      ) {
        const expStr = user[expiryKey];
        const expMs = expStr ? new Date(expStr).getTime() : 0;
        if (!Number.isNaN(expMs) && expMs > now.getTime()) {
          matched = user;
        }
      }
    }

    return matched;
  }

  generateSetupToken(
    ttlDays = 7,
    now = new Date()
  ): { rawToken: string; tokenHash: string; expiresAt: string } {
    return this.generateTimedToken(ttlDays * 24 * 60 * 60 * 1000, now);
  }

  async findUserBySetupToken(rawToken: unknown, now = new Date()): Promise<CustomerUser | null> {
    return this.findUserByHashedToken(rawToken, 'setupTokenHash', 'setupTokenExpiresAt', now);
  }

  async completeAccountSetup(
    rawToken: string,
    newPassword: string,
    now = new Date()
  ): Promise<CustomerUser | null> {
    const user = await this.findUserBySetupToken(rawToken, now);
    if (!user) return null;

    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    return this.dataStore.updateUser(user.id, {
      passwordHash,
      setupTokenHash: undefined,
      setupTokenExpiresAt: undefined,
    });
  }

  async requestPasswordReset(
    email: string,
    now = new Date()
  ): Promise<{ user: CustomerUser; rawToken: string; expiresMinutes: number } | null> {
    const user = await this.dataStore.getUserByEmail(email);
    if (!user) return null;

    if (user.resetRequestedAt) {
      const lastRequestedMs = new Date(user.resetRequestedAt).getTime();
      if (!Number.isNaN(lastRequestedMs) && now.getTime() - lastRequestedMs < RESET_COOLDOWN_MS) {
        return null;
      }
    }

    const { rawToken, tokenHash, expiresAt } = this.generateTimedToken(
      RESET_TOKEN_TTL_MINUTES * 60 * 1000,
      now
    );
    const updatedUser = await this.dataStore.updateUser(user.id, {
      resetTokenHash: tokenHash,
      resetTokenExpiresAt: expiresAt,
      resetRequestedAt: now.toISOString(),
    });

    return { user: updatedUser, rawToken, expiresMinutes: RESET_TOKEN_TTL_MINUTES };
  }

  async findUserByResetToken(rawToken: unknown, now = new Date()): Promise<CustomerUser | null> {
    return this.findUserByHashedToken(rawToken, 'resetTokenHash', 'resetTokenExpiresAt', now);
  }

  async completePasswordReset(
    rawToken: string,
    newPassword: string,
    now = new Date()
  ): Promise<CustomerUser | null> {
    const user = await this.findUserByResetToken(rawToken, now);
    if (!user) return null;

    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    return this.dataStore.updateUser(user.id, {
      passwordHash,
      resetTokenHash: undefined,
      resetTokenExpiresAt: undefined,
      setupTokenHash: undefined,
      setupTokenExpiresAt: undefined,
    });
  }

  async verifyCustomerLogin(email: string, plainPassword: unknown): Promise<CustomerUser | null> {
    if (typeof plainPassword !== 'string' || !plainPassword) return null;
    const user = await this.dataStore.getUserByEmail(email);
    if (!user?.passwordHash) {
      await bcrypt.compare(plainPassword, DUMMY_BCRYPT_HASH);
      return null;
    }
    const ok = await bcrypt.compare(plainPassword, user.passwordHash);
    return ok ? user : null;
  }
}
