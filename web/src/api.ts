import type {
  ActiveDirectoryConfig,
  ActiveDirectoryTestResult,
  ActivityEntry,
  AuthMeResponse,
  BrandingInfo,
  Channel,
  ChannelRuntimeStatus,
  GatewaySettings,
  HealthInfo,
  ProbeResult,
  PublicUser,
  TelemetrySnapshot,
  UserRole,
} from './types';

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    unauthorizedHandler?.();
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Auth
  getMe: () => jsonFetch<AuthMeResponse>('/api/auth/me'),
  login: (username: string, password: string) =>
    jsonFetch<{ user: PublicUser; branding: BrandingInfo }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => jsonFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    jsonFetch<{ user: PublicUser }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  // Users & Roles (Admin)
  getUsers: () => jsonFetch<{ users: PublicUser[] }>('/api/users'),
  createUser: (data: {
    username: string;
    password: string;
    displayName?: string;
    email?: string;
    role: UserRole;
    mustChangePassword?: boolean;
  }) => jsonFetch<PublicUser>('/api/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUser: (
    id: string,
    patch: {
      displayName?: string;
      email?: string;
      role?: UserRole;
      enabled?: boolean;
      password?: string;
      mustChangePassword?: boolean;
    }
  ) => jsonFetch<PublicUser>(`/api/users/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(patch) }),
  deleteUser: (id: string) =>
    jsonFetch<{ deleted: boolean }>(`/api/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Active Directory / LDAP (Admin)
  getAdConfig: () => jsonFetch<ActiveDirectoryConfig>('/api/auth/ad'),
  updateAdConfig: (
    patch: Partial<ActiveDirectoryConfig> & { bindPassword?: string; clearBindPassword?: boolean }
  ) => jsonFetch<ActiveDirectoryConfig>('/api/auth/ad', { method: 'PUT', body: JSON.stringify(patch) }),
  testAdConnection: (
    draft: Partial<ActiveDirectoryConfig> & { bindPassword?: string; testUsername?: string }
  ) =>
    jsonFetch<ActiveDirectoryTestResult>('/api/auth/ad/test', {
      method: 'POST',
      body: JSON.stringify(draft),
    }),

  // Health, Telemetry & Activity
  getHealth: () => jsonFetch<HealthInfo>('/api/health'),
  getTelemetry: () => jsonFetch<TelemetrySnapshot>('/api/telemetry'),
  getActivity: (params?: { level?: string; category?: string; search?: string; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.level) sp.set('level', params.level);
    if (params?.category) sp.set('category', params.category);
    if (params?.search) sp.set('search', params.search);
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return jsonFetch<{ entries: ActivityEntry[] }>(`/api/activity${qs ? `?${qs}` : ''}`);
  },

  // Channels & Streams
  getChannels: () =>
    jsonFetch<{ channels: Channel[]; statuses: Record<string, ChannelRuntimeStatus> }>('/api/channels'),
  getStatuses: () => jsonFetch<Record<string, ChannelRuntimeStatus>>('/api/status'),
  createChannel: (data: Partial<Channel>) =>
    jsonFetch<Channel>('/api/channels', { method: 'POST', body: JSON.stringify(data) }),
  updateChannel: (id: string, data: Partial<Channel>) =>
    jsonFetch<Channel>(`/api/channels/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteChannel: (id: string) =>
    jsonFetch<{ deleted: boolean }>(`/api/channels/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  startChannel: (id: string) =>
    jsonFetch<ChannelRuntimeStatus>(`/api/channels/${encodeURIComponent(id)}/start`, { method: 'POST' }),
  stopChannel: (id: string) =>
    jsonFetch<ChannelRuntimeStatus>(`/api/channels/${encodeURIComponent(id)}/stop`, { method: 'POST' }),
  probeChannel: (id: string) =>
    jsonFetch<ProbeResult>(`/api/channels/${encodeURIComponent(id)}/probe`, { method: 'POST' }),
  previewImport: (text: string) =>
    jsonFetch<{ count: number; channels: Partial<Channel>[] }>('/api/channels/import/preview', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  commitImport: (text: string) =>
    jsonFetch<{ imported: number; channels: Channel[] }>('/api/channels/import', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  addTestPattern: () => jsonFetch<Channel>('/api/channels/add-test-pattern', { method: 'POST' }),

  // Settings & Branding Logo
  getSettings: () => jsonFetch<GatewaySettings>('/api/settings'),
  updateSettings: (patch: Partial<GatewaySettings>) =>
    jsonFetch<GatewaySettings>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  uploadLogo: (dataUrl: string) =>
    jsonFetch<{ branding: BrandingInfo }>('/api/settings/logo', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    }),
  deleteLogo: () =>
    jsonFetch<{ branding: BrandingInfo }>('/api/settings/logo', { method: 'DELETE' }),

  // Executive Metrics API & Key Management (Admin)
  getMetricsConfig: () => jsonFetch<import('./types').MetricsApiConfig>('/api/metrics/config'),
  updateMetricsConfig: (patch: { enabled?: boolean; allowUnauthenticated?: boolean }) =>
    jsonFetch<import('./types').MetricsApiConfig>('/api/metrics/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  rotateMetricsApiKey: () =>
    jsonFetch<{ apiKey: string; config: import('./types').MetricsApiConfig }>('/api/metrics/key/rotate', {
      method: 'POST',
    }),
  revokeMetricsApiKey: () =>
    jsonFetch<{ config: import('./types').MetricsApiConfig }>('/api/metrics/key', {
      method: 'DELETE',
    }),

  // Phase 1: HDHomeRun OTA Tuner Discovery & Import
  scanHdhr: (host: string) =>
    jsonFetch<import('./types').HdhrScanResult>('/api/channels/hdhr/scan', {
      method: 'POST',
      body: JSON.stringify({ host }),
    }),
  importHdhr: (payload: {
    deviceName?: string;
    skipDuplicates?: boolean;
    channels: Array<{
      number?: number;
      name: string;
      group?: string;
      tvgId?: string;
      guideNumber?: string;
      sourceUrl: string;
      profile?: import('./types').TranscodeProfile;
      deinterlace?: boolean;
      preserveCaptions?: boolean;
      extractWebVttCaptions?: boolean;
      preserveAudioDescription?: boolean;
    }>;
  }) =>
    jsonFetch<{ imported: number; skipped: number; channels: Channel[] }>('/api/channels/hdhr/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Phase 1 & 3: Jellyfin Integration & Custom Branding CSS (Admin)
  getJellyfinConfig: () =>
    jsonFetch<{
      config: import('./types').JellyfinConfig;
      brandingCss: string;
      brandingCssUrl: string;
    }>('/api/integrations/jellyfin'),
  updateJellyfinConfig: (
    patch: Partial<import('./types').JellyfinConfig> & { apiKey?: string; clearApiKey?: boolean }
  ) =>
    jsonFetch<{ config: import('./types').JellyfinConfig }>('/api/integrations/jellyfin', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  testJellyfinConnection: (draft: { serverUrl?: string; apiKey?: string; userId?: string }) =>
    jsonFetch<import('./types').JellyfinTestResult>('/api/integrations/jellyfin/test', {
      method: 'POST',
      body: JSON.stringify(draft),
    }),

  // Phase 2: VOD ADA Compliance Audit & Remediation
  getVodAudit: () => jsonFetch<import('./types').VodAuditSummary>('/api/vod/audit'),
  extractVodCaptions: (assetId: string, language = 'en') =>
    jsonFetch<{ outputFileName: string; method: string; bytes: number }>('/api/vod/extract-captions', {
      method: 'POST',
      body: JSON.stringify({ assetId, language }),
    }),
  uploadVodCaptions: (payload: { assetId: string; content: string; language?: string; isSdh?: boolean }) =>
    jsonFetch<{ outputFileName: string; bytes: number }>('/api/vod/upload-captions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

// Public / LAN Viewer Portal API (/watch — no admin login required)
async function publicJsonFetch<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const portalApi = {
  getConfig: () => publicJsonFetch<import('./types').PortalConfigResponse>('/api/portal/config'),
  getLiveChannels: () => publicJsonFetch<{ channels: import('./types').PortalChannel[] }>('/api/portal/live'),
  getVodLibraries: () =>
    publicJsonFetch<{ libraries: import('./types').PortalVodLibrary[]; warnings: string[] }>(
      '/api/portal/vod/libraries'
    ),
  getVodItems: (params?: { libraryId?: string; search?: string }) => {
    const sp = new URLSearchParams();
    if (params?.libraryId) sp.set('libraryId', params.libraryId);
    if (params?.search) sp.set('search', params.search);
    const qs = sp.toString();
    return publicJsonFetch<{ items: import('./types').PortalVodItem[]; warnings: string[] }>(
      `/api/portal/vod/items${qs ? `?${qs}` : ''}`
    );
  },
};

