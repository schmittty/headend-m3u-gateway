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
  preserveCaptions: boolean;
  preserveAudioDescription: boolean;
  audioDescriptionTrackIndex: number | null;
  captionLanguage: string;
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
  iptvCorsEnabled: boolean;
  iptvCorsOrigins: string;
  iptvCorsAllowPrivateNetwork: boolean;
  apiCorsOrigins: string;
}

export interface BrandingInfo {
  serverName: string;
  serverSubtitle: string;
  loginNotice: string;
  footerText: string;
  logoUrl: string;
}

export interface StoreData {
  version: number;
  settings: GatewaySettings;
  channels: Channel[];
}

export type StreamState = 'standby' | 'starting' | 'live' | 'error';

export interface ProbedAudioTrack {
  audioIndex: number;
  codec: string;
  channels: number;
  language: string;
  title: string;
  isDefault: boolean;
  isAudioDescription: boolean;
  isHearingImpaired: boolean;
}

export interface ProbedSubtitleTrack {
  subtitleIndex: number;
  codec: string;
  language: string;
  title: string;
}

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
  activeAudioTracks?: ProbedAudioTrack[];
  captionsSignaled?: boolean;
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
  hasClosedCaptions: boolean;
  audioTracks: ProbedAudioTrack[];
  subtitleTracks: ProbedSubtitleTrack[];
  adaSummary: string;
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
  preserveCaptions?: boolean;
  preserveAudioDescription?: boolean;
  audioDescriptionTrackIndex?: number | null;
  captionLanguage?: string;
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

export interface MetricsApiConfig {
  enabled: boolean;
  allowUnauthenticated: boolean;
  apiKeyHash: string;
  apiKeyPrefix: string;
  apiKeyUpdatedAt: string | null;
}

export interface PublicMetricsApiConfig {
  enabled: boolean;
  allowUnauthenticated: boolean;
  hasApiKey: boolean;
  apiKeyPrefix: string;
  apiKeyUpdatedAt: string | null;
  envKeyConfigured: boolean;
}

export interface ExecutiveChannelMetric {
  id: string;
  number: number;
  name: string;
  group: string;
  profile: TranscodeProfile;
  enabled: number;
  alwaysOn: number;
  preserveCaptions: number;
  preserveAudioDescription: number;
  state: StreamState;
  stateCode: number; // 0=standby, 1=starting, 2=live, 3=error
  hlsState: StreamState;
  tsState: StreamState;
  viewers: number;
  hlsViewers: number;
  tsViewers: number;
  bitrateKbps: number;
  bandwidthMbps: number;
  fps: number;
  lastError: string;
}

export interface ExecutiveMetricsResponse {
  schemaVersion: string;
  generatedAt: string;
  service: {
    name: string;
    status: 'healthy' | 'degraded' | 'critical';
    statusCode: number; // 0=healthy, 1=degraded, 2=critical
    ok: number;
    uptimeSeconds: number;
    nodeVersion: string;
    ffmpegReady: number;
    ffprobeReady: number;
    ffmpegVersion: string;
    warningsCount: number;
    errorsCount: number;
    alerts: Array<{ id: string; level: 'warning' | 'error'; title: string; detail: string }>;
  };
  executive: {
    watchingNow: number;
    bandwidthNowMbps: number;
    activeChannels: number;
    enabledChannels: number;
    totalChannels: number;
    alwaysOnChannels: number;
    erroredChannels: number;
    channelAvailabilityPercent: number;
    activeWorkers: number;
    viewerHoursToday: number;
    peakViewersToday: number;
    dataSentTodayMb: number;
    dataSentTodayGb: number;
    peakViewers24h: number;
    peakBandwidth24hMbps: number;
    avgViewers24h: number;
    dataSent24hGb: number;
    viewerHours30d: number;
    dataSent30dGb: number;
    peakViewers30d: number;
  };
  accessibility: {
    captionsPassthroughChannels: number;
    audioDescriptionPassthroughChannels: number;
    adaConfiguredChannels: number;
    adaCoveragePercent: number;
  };
  host: {
    cpuCores: number;
    cpuPercent: number;
    memoryUsedGb: number;
    memoryTotalGb: number;
    memoryPercent: number;
    activeWorkers: number;
    gpuAvailable: number;
    gpuName: string;
    gpuTempC: number;
    gpuUtilizationPercent: number;
    gpuMemoryPercent: number;
  };
  security: {
    totalUsers: number;
    localUsers: number;
    adUsers: number;
    adEnabled: number;
    defaultAdminPasswordWarning: number;
    failedLogins24h: number;
    signIns24h: number;
  };
  channels: ExecutiveChannelMetric[];
  series: {
    hourly24h: HourlyMetricPoint[];
    daily30d: DailyMetricPoint[];
  };
}


