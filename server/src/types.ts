export type SourceType = 'auto' | 'udp' | 'rtp' | 'rtsp' | 'http' | 'hls' | 'testsrc';

export type TranscodeProfile = 'remux' | 'transcode-h264' | 'transcode-720p';

export interface Channel {
  id: string;
  number: number;
  name: string;
  group: string;
  logoUrl: string;
  tvgId: string;
  sourceUrl: string;
  sourceType: SourceType;
  profile: TranscodeProfile;
  deinterlace: boolean;
  alwaysOn: boolean;
  enabled: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface GatewaySettings {
  serverName: string;
  serverSubtitle: string;
  loginNotice: string;
  footerText: string;
  publicBaseUrl: string;
  multicastInterface: string;
  idleTimeoutSeconds: number;
  hlsSegmentDuration: number;
  hlsListSize: number;
  startupTimeoutSeconds: number;
  ffmpegPath: string;
  ffprobePath: string;
}

export interface BrandingInfo {
  serverName: string;
  serverSubtitle: string;
  loginNotice: string;
  footerText: string;
}

export interface StoreData {
  version: number;
  settings: GatewaySettings;
  channels: Channel[];
}

export type StreamState = 'standby' | 'starting' | 'live' | 'error';

export interface ChannelRuntimeStatus {
  channelId: string;
  hlsState: StreamState;
  tsState: StreamState;
  hlsViewers: number;
  tsViewers: number;
  totalViewers: number;
  startedAt: string | null;
  lastAccessAt: string | null;
  bitrateKbps: number | null;
  fps: number | null;
  lastError: string | null;
}

export interface ProbeResult {
  reachable: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  fieldOrder: string | null;
  isInterlaced: boolean;
  bitrateKbps: number | null;
  recommendedProfile: TranscodeProfile;
  recommendationReason: string;
  rawError?: string;
}

export interface ImportChannelInput {
  number?: number;
  name: string;
  group?: string;
  logoUrl?: string;
  tvgId?: string;
  sourceUrl: string;
  sourceType?: SourceType;
  profile?: TranscodeProfile;
  deinterlace?: boolean;
  alwaysOn?: boolean;
  enabled?: boolean;
  notes?: string;
}

export type UserRole = 'admin' | 'operator' | 'viewer';
export type AuthSource = 'local' | 'ad';

export interface StoredUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  source: AuthSource;
  enabled: boolean;
  mustChangePassword: boolean;
  passwordHash?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export type PublicUser = Omit<StoredUser, 'passwordHash'>;

export interface ActiveDirectoryConfig {
  enabled: boolean;
  url: string;
  startTls: boolean;
  tlsRejectUnauthorized: boolean;
  domain: string;
  baseDn: string;
  bindDn: string;
  bindPasswordEncrypted?: string;
  userFilter: string;
  adminGroups: string[];
  operatorGroups: string[];
  viewerGroups: string[];
  defaultRole: UserRole | 'none';
  allowLocalFallback: boolean;
}

export interface PublicActiveDirectoryConfig extends Omit<ActiveDirectoryConfig, 'bindPasswordEncrypted'> {
  hasBindPassword: boolean;
}

export interface ActiveDirectoryTestResult {
  ok: boolean;
  latencyMs: number;
  steps: {
    connect: boolean;
    bind: boolean;
    searchBaseDn: boolean;
  };
  message: string;
  error?: string;
  sampleUser?: {
    dn: string;
    displayName: string;
    groups: string[];
    mappedRole: UserRole | null;
  };
}

export type ActivityLevel = 'info' | 'warning' | 'error';
export type ActivityCategory = 'auth' | 'channel' | 'stream' | 'user' | 'system';

export interface ActivityEntry {
  id: string;
  timestamp: string;
  level: ActivityLevel;
  category: ActivityCategory;
  actor: string;
  action: string;
  detail: string;
  ip?: string;
}

export interface HourlyMetricPoint {
  hourKey: string; // YYYY-MM-DDTHH (UTC)
  label: string;
  avgViewers: number;
  peakViewers: number;
  peakBandwidthMbps: number;
  avgBandwidthMbps: number;
  dataSentMb: number;
}

export interface DailyMetricPoint {
  dateKey: string; // YYYY-MM-DD (UTC)
  label: string;
  viewerHours: number;
  peakViewers: number;
  dataSentMb: number;
}

export interface HostLoadInfo {
  cpuCores: number;
  cpuPercent: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  memoryPercent: number;
  activeWorkers: number;
  gpu?: {
    name: string;
    tempC: number | null;
    utilizationPercent: number;
    encoderPercent: number | null;
    encoderSessions: number | null;
    memoryUsedGb: number;
    memoryTotalGb: number;
    memoryPercent: number;
  } | null;
}

export interface TelemetrySnapshot {
  sampledAt: string;
  host: HostLoadInfo;
  current: {
    watchingNow: number;
    activeChannels: number;
    totalChannels: number;
    bandwidthMbps: number;
    viewerHoursToday: number;
    peakViewersToday: number;
    dataSentTodayMb: number;
  };
  hourly24h: HourlyMetricPoint[];
  daily30d: DailyMetricPoint[];
}

