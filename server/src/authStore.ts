import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  ActiveDirectoryConfig,
  JellyfinConfig,
  MetricsApiConfig,
  PublicActiveDirectoryConfig,
  PublicJellyfinConfig,
  PublicMetricsApiConfig,
  PublicUser,
  StoredUser,
  UserRole,
} from './types.js';

interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

interface AuthStoreFile {
  version: number;
  users: StoredUser[];
  activeDirectory: ActiveDirectoryConfig;
  metricsApi: MetricsApiConfig;
  jellyfin: JellyfinConfig;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const SESSION_COOKIE_NAME = 'headend_session';

const DEFAULT_METRICS_API_CONFIG: MetricsApiConfig = {
  enabled: true,
  allowUnauthenticated: false,
  apiKeyHash: '',
  apiKeyPrefix: '',
  apiKeyUpdatedAt: null,
};

const DEFAULT_JELLYFIN_CONFIG: JellyfinConfig = {
  enabled: false,
  serverUrl: '',
  publicUrl: '',
  apiKeyEncrypted: '',
  userId: '',
  includedLibraries: [],
};

const DEFAULT_AD_CONFIG: ActiveDirectoryConfig = {
  enabled: false,
  url: '',
  startTls: false,
  tlsRejectUnauthorized: true,
  domain: '',
  baseDn: '',
  bindDn: '',
  bindPasswordEncrypted: '',
  userFilter: '(|(sAMAccountName={{username}})(userPrincipalName={{username}}))',
  adminGroups: [],
  operatorGroups: [],
  viewerGroups: [],
  defaultRole: 'none',
  allowLocalFallback: true,
};

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash?: string): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function toPublicUser(user: StoredUser): PublicUser {
  const { passwordHash: _omit, ...rest } = user;
  return rest;
}

function normalizeGroupList(groups: unknown): string[] {
  if (!Array.isArray(groups)) return [];
  return groups
    .map((g) => String(g || '').trim())
    .filter((g) => g.length > 0);
}

export class AuthStore {
  private readonly filePath: string;
  private readonly sessionsPath: string;
  private readonly secretKey: Buffer;
  private data: AuthStoreFile;
  private sessions = new Map<string, StoredSession>();
  public readonly bootstrappedDefaultAdmin: boolean;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'auth.json');
    this.sessionsPath = path.join(dataDir, 'sessions.json');
    this.secretKey = this.loadOrCreateSecretKey(dataDir);

    const loaded = this.load();
    this.data = loaded.data;
    this.bootstrappedDefaultAdmin = loaded.bootstrapped;
    this.loadSessions();
  }

  private loadOrCreateSecretKey(dataDir: string): Buffer {
    if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim().length >= 16) {
      return crypto.createHash('sha256').update(process.env.AUTH_SECRET.trim()).digest();
    }
    const keyPath = path.join(dataDir, '.secret.key');
    try {
      if (fs.existsSync(keyPath)) {
        const hex = fs.readFileSync(keyPath, 'utf-8').trim();
        const buf = Buffer.from(hex, 'hex');
        if (buf.length === 32) return buf;
      }
    } catch {
      // regenerate below
    }
    const key = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, key.toString('hex'), { mode: 0o600 });
    return key;
  }

  encryptSecret(plain: string): string {
    if (!plain) return '';
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.secretKey, iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `gcm$${iv.toString('hex')}$${tag.toString('hex')}$${encrypted.toString('hex')}`;
  }

  decryptSecret(encoded?: string): string {
    if (!encoded) return '';
    const parts = encoded.split('$');
    if (parts.length !== 4 || parts[0] !== 'gcm') return '';
    try {
      const iv = Buffer.from(parts[1], 'hex');
      const tag = Buffer.from(parts[2], 'hex');
      const payload = Buffer.from(parts[3], 'hex');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.secretKey, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(payload), decipher.final()]).toString('utf8');
    } catch {
      return '';
    }
  }

  private load(): { data: AuthStoreFile; bootstrapped: boolean } {
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<AuthStoreFile>;
        const users = Array.isArray(parsed.users) ? parsed.users : [];
        const ad: ActiveDirectoryConfig = {
          ...DEFAULT_AD_CONFIG,
          ...(parsed.activeDirectory ?? {}),
          adminGroups: normalizeGroupList(parsed.activeDirectory?.adminGroups),
          operatorGroups: normalizeGroupList(parsed.activeDirectory?.operatorGroups),
          viewerGroups: normalizeGroupList(parsed.activeDirectory?.viewerGroups),
        };
        const metricsApi: MetricsApiConfig = {
          ...DEFAULT_METRICS_API_CONFIG,
          ...(parsed.metricsApi ?? {}),
        };
        const jellyfin: JellyfinConfig = {
          ...DEFAULT_JELLYFIN_CONFIG,
          ...(parsed.jellyfin ?? {}),
          includedLibraries: normalizeGroupList(parsed.jellyfin?.includedLibraries),
        };
        if (users.length > 0) {
          return {
            data: { version: parsed.version ?? 1, users, activeDirectory: ad, metricsApi, jellyfin },
            bootstrapped: false,
          };
        }
      } catch (err) {
        console.error('Failed to parse auth.json, re-initializing default admin:', err);
      }
    }

    const now = new Date().toISOString();
    const initialPassword = process.env.INITIAL_ADMIN_PASSWORD?.trim() || 'admin';
    const defaultAdmin: StoredUser = {
      id: crypto.randomUUID(),
      username: 'admin',
      displayName: 'Administrator',
      email: '',
      role: 'admin',
      source: 'local',
      enabled: true,
      mustChangePassword: true,
      passwordHash: hashPassword(initialPassword),
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
    };

    const initial: AuthStoreFile = {
      version: 1,
      users: [defaultAdmin],
      activeDirectory: { ...DEFAULT_AD_CONFIG },
      metricsApi: { ...DEFAULT_METRICS_API_CONFIG },
      jellyfin: { ...DEFAULT_JELLYFIN_CONFIG },
    };
    this.saveAtomic(initial);
    return { data: initial, bootstrapped: true };
  }

  private saveAtomic(data: AuthStoreFile): void {
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  private persist(): void {
    this.saveAtomic(this.data);
  }

  private loadSessions(): void {
    if (!fs.existsSync(this.sessionsPath)) return;
    try {
      const raw = fs.readFileSync(this.sessionsPath, 'utf-8');
      const parsed = JSON.parse(raw) as StoredSession[];
      const now = Date.now();
      if (Array.isArray(parsed)) {
        for (const s of parsed) {
          if (s && s.tokenHash && s.userId && s.expiresAt > now) {
            this.sessions.set(s.tokenHash, s);
          }
        }
      }
    } catch {
      // ignore corrupted session cache
    }
  }

  private persistSessions(): void {
    const now = Date.now();
    const active: StoredSession[] = [];
    for (const [key, s] of this.sessions.entries()) {
      if (s.expiresAt <= now) {
        this.sessions.delete(key);
      } else {
        active.push(s);
      }
    }
    try {
      const tmp = `${this.sessionsPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(active), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmp, this.sessionsPath);
    } catch {
      // non-fatal
    }
  }

  createSession(userId: string): { token: string; expiresAt: number } {
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(token);
    const now = Date.now();
    const session: StoredSession = {
      tokenHash,
      userId,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    };
    this.sessions.set(tokenHash, session);
    this.persistSessions();
    return { token, expiresAt: session.expiresAt };
  }

  resolveSession(token: string | undefined): PublicUser | null {
    if (!token) return null;
    const tokenHash = sha256Hex(token);
    const session = this.sessions.get(tokenHash);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(tokenHash);
      this.persistSessions();
      return null;
    }
    const user = this.data.users.find((u) => u.id === session.userId);
    if (!user || !user.enabled) {
      this.sessions.delete(tokenHash);
      this.persistSessions();
      return null;
    }
    return toPublicUser(user);
  }

  revokeSession(token: string | undefined): void {
    if (!token) return;
    const tokenHash = sha256Hex(token);
    if (this.sessions.delete(tokenHash)) {
      this.persistSessions();
    }
  }

  revokeUserSessions(userId: string): void {
    let changed = false;
    for (const [hash, s] of this.sessions.entries()) {
      if (s.userId === userId) {
        this.sessions.delete(hash);
        changed = true;
      }
    }
    if (changed) this.persistSessions();
  }

  listUsers(): PublicUser[] {
    return this.data.users
      .map(toPublicUser)
      .sort((a, b) => a.username.localeCompare(b.username));
  }

  getUserById(id: string): PublicUser | undefined {
    const u = this.data.users.find((x) => x.id === id);
    return u ? toPublicUser(u) : undefined;
  }

  findStoredByUsername(username: string): StoredUser | undefined {
    const norm = username.trim().toLowerCase();
    return this.data.users.find((u) => u.username.toLowerCase() === norm);
  }

  hasDefaultPasswordWarning(): boolean {
    return this.data.users.some(
      (u) => u.source === 'local' && u.role === 'admin' && u.enabled && u.mustChangePassword
    );
  }

  authenticateLocal(username: string, password: string): PublicUser | null {
    const user = this.findStoredByUsername(username);
    if (!user || user.source !== 'local' || !user.enabled) return null;
    if (!verifyPassword(password, user.passwordHash)) return null;

    user.lastLoginAt = new Date().toISOString();
    this.persist();
    return toPublicUser(user);
  }

  upsertAdUser(input: {
    username: string;
    displayName: string;
    email: string;
    role: UserRole;
  }): PublicUser {
    const norm = input.username.trim().toLowerCase();
    const now = new Date().toISOString();
    const existing = this.data.users.find((u) => u.username.toLowerCase() === norm && u.source === 'ad');

    if (existing) {
      if (!existing.enabled) {
        throw new Error('This account has been disabled by an administrator');
      }
      existing.displayName = input.displayName || existing.displayName || norm;
      existing.email = input.email || existing.email;
      existing.role = input.role;
      existing.lastLoginAt = now;
      existing.updatedAt = now;
      this.persist();
      return toPublicUser(existing);
    }

    const created: StoredUser = {
      id: crypto.randomUUID(),
      username: norm,
      displayName: input.displayName || norm,
      email: input.email || '',
      role: input.role,
      source: 'ad',
      enabled: true,
      mustChangePassword: false,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    };
    this.data.users.push(created);
    this.persist();
    return toPublicUser(created);
  }

  private countActiveLocalAdmins(excludeId?: string): number {
    return this.data.users.filter(
      (u) => u.source === 'local' && u.role === 'admin' && u.enabled && u.id !== excludeId
    ).length;
  }

  createLocalUser(input: {
    username: string;
    password: string;
    displayName?: string;
    email?: string;
    role: UserRole;
    mustChangePassword?: boolean;
  }): PublicUser {
    const username = input.username.trim().toLowerCase();
    if (!/^[a-z0-9._@-]{2,64}$/.test(username)) {
      throw new Error('Username must be 2-64 characters (letters, numbers, ., _, -, @)');
    }
    if (!input.password || input.password.length < 6) {
      throw new Error('Password must be at least 6 characters');
    }
    if (this.findStoredByUsername(username)) {
      throw new Error(`Username "${username}" already exists`);
    }

    const now = new Date().toISOString();
    const user: StoredUser = {
      id: crypto.randomUUID(),
      username,
      displayName: (input.displayName || username).trim(),
      email: (input.email || '').trim(),
      role: input.role,
      source: 'local',
      enabled: true,
      mustChangePassword: Boolean(input.mustChangePassword),
      passwordHash: hashPassword(input.password),
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
    };

    this.data.users.push(user);
    this.persist();
    return toPublicUser(user);
  }

  updateUser(
    id: string,
    patch: {
      displayName?: string;
      email?: string;
      role?: UserRole;
      enabled?: boolean;
      password?: string;
      mustChangePassword?: boolean;
    }
  ): PublicUser {
    const user = this.data.users.find((u) => u.id === id);
    if (!user) throw new Error('User not found');

    const nextRole = patch.role ?? user.role;
    const nextEnabled = patch.enabled ?? user.enabled;

    if (
      user.source === 'local' &&
      user.role === 'admin' &&
      user.enabled &&
      (nextRole !== 'admin' || !nextEnabled) &&
      this.countActiveLocalAdmins(user.id) === 0
    ) {
      throw new Error('Cannot disable or demote the last active local administrator');
    }

    if (patch.displayName !== undefined) user.displayName = patch.displayName.trim() || user.username;
    if (patch.email !== undefined) user.email = patch.email.trim();
    if (patch.role !== undefined) user.role = patch.role;
    if (patch.enabled !== undefined) {
      user.enabled = patch.enabled;
      if (!user.enabled) this.revokeUserSessions(user.id);
    }

    if (patch.password !== undefined && patch.password.length > 0) {
      if (user.source !== 'local') {
        throw new Error('Passwords for Active Directory accounts must be changed in Active Directory');
      }
      if (patch.password.length < 6) {
        throw new Error('Password must be at least 6 characters');
      }
      user.passwordHash = hashPassword(patch.password);
    }

    if (patch.mustChangePassword !== undefined && user.source === 'local') {
      user.mustChangePassword = Boolean(patch.mustChangePassword);
    }

    user.updatedAt = new Date().toISOString();
    this.persist();
    return toPublicUser(user);
  }

  changeOwnPassword(userId: string, currentPassword: string, newPassword: string): PublicUser {
    const user = this.data.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found');
    if (user.source !== 'local') {
      throw new Error('Active Directory account passwords are managed in Active Directory');
    }
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      throw new Error('Current password is incorrect');
    }
    if (!newPassword || newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters');
    }
    if (newPassword === currentPassword) {
      throw new Error('New password must be different from your current password');
    }

    user.passwordHash = hashPassword(newPassword);
    user.mustChangePassword = false;
    user.updatedAt = new Date().toISOString();
    this.persist();
    return toPublicUser(user);
  }

  deleteUser(id: string): boolean {
    const user = this.data.users.find((u) => u.id === id);
    if (!user) return false;
    if (
      user.source === 'local' &&
      user.role === 'admin' &&
      user.enabled &&
      this.countActiveLocalAdmins(user.id) === 0
    ) {
      throw new Error('Cannot delete the last active local administrator');
    }
    this.data.users = this.data.users.filter((u) => u.id !== id);
    this.revokeUserSessions(id);
    this.persist();
    return true;
  }

  getActiveDirectoryConfigRaw(): ActiveDirectoryConfig {
    return {
      ...this.data.activeDirectory,
      adminGroups: [...this.data.activeDirectory.adminGroups],
      operatorGroups: [...this.data.activeDirectory.operatorGroups],
      viewerGroups: [...this.data.activeDirectory.viewerGroups],
    };
  }

  getActiveDirectoryConfigPublic(): PublicActiveDirectoryConfig {
    const { bindPasswordEncrypted, ...rest } = this.getActiveDirectoryConfigRaw();
    return {
      ...rest,
      hasBindPassword: Boolean(bindPasswordEncrypted && bindPasswordEncrypted.length > 0),
    };
  }

  getActiveDirectoryBindPassword(): string {
    return this.decryptSecret(this.data.activeDirectory.bindPasswordEncrypted);
  }

  updateActiveDirectoryConfig(
    patch: Partial<PublicActiveDirectoryConfig> & { bindPassword?: string; clearBindPassword?: boolean }
  ): PublicActiveDirectoryConfig {
    const cur = this.data.activeDirectory;
    let nextBindEncrypted = cur.bindPasswordEncrypted || '';
    if (patch.clearBindPassword) {
      nextBindEncrypted = '';
    } else if (typeof patch.bindPassword === 'string' && patch.bindPassword.length > 0) {
      nextBindEncrypted = this.encryptSecret(patch.bindPassword);
    }

    this.data.activeDirectory = {
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
      url: patch.url !== undefined ? patch.url.trim() : cur.url,
      startTls: patch.startTls !== undefined ? Boolean(patch.startTls) : cur.startTls,
      tlsRejectUnauthorized:
        patch.tlsRejectUnauthorized !== undefined ? Boolean(patch.tlsRejectUnauthorized) : cur.tlsRejectUnauthorized,
      domain: patch.domain !== undefined ? patch.domain.trim() : cur.domain,
      baseDn: patch.baseDn !== undefined ? patch.baseDn.trim() : cur.baseDn,
      bindDn: patch.bindDn !== undefined ? patch.bindDn.trim() : cur.bindDn,
      bindPasswordEncrypted: nextBindEncrypted,
      userFilter:
        patch.userFilter !== undefined
          ? patch.userFilter.trim() || DEFAULT_AD_CONFIG.userFilter
          : cur.userFilter,
      adminGroups: patch.adminGroups !== undefined ? normalizeGroupList(patch.adminGroups) : cur.adminGroups,
      operatorGroups:
        patch.operatorGroups !== undefined ? normalizeGroupList(patch.operatorGroups) : cur.operatorGroups,
      viewerGroups: patch.viewerGroups !== undefined ? normalizeGroupList(patch.viewerGroups) : cur.viewerGroups,
      defaultRole:
        patch.defaultRole !== undefined &&
        (['admin', 'operator', 'viewer', 'none'] as const).includes(patch.defaultRole)
          ? patch.defaultRole
          : cur.defaultRole,
      allowLocalFallback:
        patch.allowLocalFallback !== undefined ? Boolean(patch.allowLocalFallback) : cur.allowLocalFallback,
    };

    this.persist();
    return this.getActiveDirectoryConfigPublic();
  }

  getMetricsApiConfigPublic(): PublicMetricsApiConfig {
    const m = this.data.metricsApi ?? DEFAULT_METRICS_API_CONFIG;
    return {
      enabled: m.enabled,
      allowUnauthenticated: m.allowUnauthenticated,
      hasApiKey: Boolean(m.apiKeyHash),
      apiKeyPrefix: m.apiKeyPrefix || '',
      apiKeyUpdatedAt: m.apiKeyUpdatedAt || null,
      envKeyConfigured: Boolean(process.env.METRICS_API_KEY && process.env.METRICS_API_KEY.trim().length > 0),
    };
  }

  updateMetricsApiConfig(patch: { enabled?: boolean; allowUnauthenticated?: boolean }): PublicMetricsApiConfig {
    const cur = this.data.metricsApi ?? { ...DEFAULT_METRICS_API_CONFIG };
    this.data.metricsApi = {
      ...cur,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
      allowUnauthenticated:
        patch.allowUnauthenticated !== undefined ? Boolean(patch.allowUnauthenticated) : cur.allowUnauthenticated,
    };
    this.persist();
    return this.getMetricsApiConfigPublic();
  }

  rotateMetricsApiKey(): { apiKey: string; config: PublicMetricsApiConfig } {
    const apiKey = `hmg_${crypto.randomBytes(24).toString('base64url')}`;
    const cur = this.data.metricsApi ?? { ...DEFAULT_METRICS_API_CONFIG };
    this.data.metricsApi = {
      ...cur,
      apiKeyHash: sha256Hex(apiKey),
      apiKeyPrefix: `${apiKey.slice(0, 12)}…`,
      apiKeyUpdatedAt: new Date().toISOString(),
    };
    this.persist();
    return { apiKey, config: this.getMetricsApiConfigPublic() };
  }

  revokeMetricsApiKey(): PublicMetricsApiConfig {
    const cur = this.data.metricsApi ?? { ...DEFAULT_METRICS_API_CONFIG };
    this.data.metricsApi = {
      ...cur,
      apiKeyHash: '',
      apiKeyPrefix: '',
      apiKeyUpdatedAt: null,
    };
    this.persist();
    return this.getMetricsApiConfigPublic();
  }

  verifyMetricsApiKey(candidate: string | undefined): boolean {
    if (!candidate || !candidate.trim()) return false;
    const trimmed = candidate.trim();

    const envKey = process.env.METRICS_API_KEY?.trim();
    if (envKey) {
      const a = Buffer.from(sha256Hex(trimmed), 'hex');
      const b = Buffer.from(sha256Hex(envKey), 'hex');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
    }

    const storedHash = this.data.metricsApi?.apiKeyHash;
    if (!storedHash) return false;
    const candBuf = Buffer.from(sha256Hex(trimmed), 'hex');
    const storedBuf = Buffer.from(storedHash, 'hex');
    if (candBuf.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(candBuf, storedBuf);
  }

  getJellyfinConfigPublic(): PublicJellyfinConfig {
    const jf = this.data.jellyfin ?? DEFAULT_JELLYFIN_CONFIG;
    return {
      enabled: Boolean(jf.enabled),
      serverUrl: jf.serverUrl || '',
      publicUrl: jf.publicUrl || '',
      userId: jf.userId || '',
      includedLibraries: [...(jf.includedLibraries || [])],
      hasApiKey: Boolean(jf.apiKeyEncrypted && jf.apiKeyEncrypted.length > 0),
    };
  }

  getJellyfinApiKey(): string {
    return this.decryptSecret(this.data.jellyfin?.apiKeyEncrypted);
  }

  updateJellyfinConfig(
    patch: Partial<PublicJellyfinConfig> & { apiKey?: string; clearApiKey?: boolean }
  ): PublicJellyfinConfig {
    const cur = this.data.jellyfin ?? { ...DEFAULT_JELLYFIN_CONFIG };
    let nextKeyEncrypted = cur.apiKeyEncrypted || '';
    if (patch.clearApiKey) {
      nextKeyEncrypted = '';
    } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim().length > 0) {
      nextKeyEncrypted = this.encryptSecret(patch.apiKey.trim());
    }

    this.data.jellyfin = {
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
      serverUrl: patch.serverUrl !== undefined ? patch.serverUrl.trim().replace(/\/+$/, '') : cur.serverUrl,
      publicUrl: patch.publicUrl !== undefined ? patch.publicUrl.trim().replace(/\/+$/, '') : cur.publicUrl,
      apiKeyEncrypted: nextKeyEncrypted,
      userId: patch.userId !== undefined ? patch.userId.trim() : cur.userId,
      includedLibraries:
        patch.includedLibraries !== undefined
          ? normalizeGroupList(patch.includedLibraries)
          : cur.includedLibraries,
    };

    this.persist();
    return this.getJellyfinConfigPublic();
  }
}

