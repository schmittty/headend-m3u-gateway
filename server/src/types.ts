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
  extractWebVttCaptions: boolean;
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
  portalEnabled: boolean;
  portalTitle: string;
  portalAccentColor: string;
  portalAccessibilityStatement: string;
  vodMediaDir: string;
}

export interface BrandingInfo {
  serverName: string;
  serverSubtitle: string;
  loginNotice: string;
  footerText: string;
  logoUrl: string;
  portalEnabled?: boolean;
  portalTitle?: string;
  portalAccentColor?: string;
  portalAccessibilityStatement?: string;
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
  webvttCaptionsActive?: boolean;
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
  extractWebVttCaptions?: boolean;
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
    webvttEnabledChannels?: number;
    vodTotalAssets?: number;
    vodCompliantAssets?: number;
    vodAdaCoveragePercent?: number;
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

// --- Phase 1: HDHomeRun OTA Tuner Discovery & Import ---

export interface HdhrDeviceInfo {
  host: string;
  friendlyName: string;
  modelNumber: string;
  deviceId: string;
  firmwareName: string;
  firmwareVersion: string;
  tunerCount: number | null;
  baseUrl: string;
  lineupUrl: string;
}

export interface HdhrLineupChannel {
  guideNumber: string;
  guideName: string;
  url: string;
  hd: boolean;
  favorite: boolean;
  drm: boolean;
  videoCodec: string;
  audioCodec: string;
  suggestedNumber: number;
  recommendedProfile: TranscodeProfile;
  recommendedDeinterlace: boolean;
  alreadyImported: boolean;
}

export interface HdhrScanResult {
  device: HdhrDeviceInfo;
  channels: HdhrLineupChannel[];
  totalCount: number;
  drmCount: number;
  duplicateCount: number;
}

// --- Phase 1 & 3: Jellyfin Integration ---

export interface JellyfinConfig {
  enabled: boolean;
  serverUrl: string;
  publicUrl: string;
  apiKeyEncrypted?: string;
  userId: string;
  includedLibraries: string[];
}

export interface PublicJellyfinConfig extends Omit<JellyfinConfig, 'apiKeyEncrypted'> {
  hasApiKey: boolean;
}

export interface JellyfinLibraryInfo {
  id: string;
  name: string;
  collectionType: string;
  itemCount?: number;
}

export interface JellyfinTestResult {
  ok: boolean;
  latencyMs: number;
  serverName?: string;
  version?: string;
  resolvedUserId?: string;
  libraries?: JellyfinLibraryInfo[];
  error?: string;
}

// --- Phase 2: VOD ADA Compliance Audit & Intake ---

export type VodAdaStatus = 'compliant' | 'extractable' | 'missing_captions';

export interface VodSubtitleInfo {
  fileName?: string;
  language: string;
  label: string;
  format: string;
  isSdh: boolean;
  source: 'sidecar' | 'embedded' | 'cea608';
  streamIndex?: number;
}

export interface VodAudioInfo {
  audioIndex: number;
  codec: string;
  channels: number;
  language: string;
  title: string;
  isAudioDescription: boolean;
}

export interface VodAssetAudit {
  id: string;
  relativePath: string;
  library: string;
  title: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
  durationSeconds: number | null;
  videoCodec: string | null;
  width: number | null;
  height: number | null;
  hasExternalCaptions: boolean;
  hasEmbeddedSubtitles: boolean;
  hasClosedCaptions: boolean;
  hasAudioDescription: boolean;
  subtitles: VodSubtitleInfo[];
  audioTracks: VodAudioInfo[];
  adaStatus: VodAdaStatus;
  adaNotes: string;
}

export interface VodAuditSummary {
  configuredDir: string;
  dirExists: boolean;
  scannedAt: string;
  totalAssets: number;
  compliantCount: number;
  extractableCount: number;
  missingCaptionsCount: number;
  withAudioDescriptionCount: number;
  adaCoveragePercent: number;
  assets: VodAssetAudit[];
}

// --- Phase 3: Public Branded WCAG 2.1 AA /watch Portal ---

export interface PortalChannel {
  id: string;
  number: number;
  name: string;
  group: string;
  logoUrl: string;
  hlsUrl: string;
  tsUrl: string;
  preserveCaptions: boolean;
  extractWebVttCaptions: boolean;
  preserveAudioDescription: boolean;
  captionLanguage: string;
  state: StreamState;
  viewers: number;
  webvttCaptionsActive: boolean;
}

export interface PortalVodLibrary {
  id: string;
  name: string;
  source: 'jellyfin' | 'local';
  collectionType: string;
  itemCount?: number;
}

export interface PortalVodCaptionTrack {
  label: string;
  language: string;
  url: string;
  isSdh: boolean;
}

export interface PortalVodAudioTrack {
  index: number;
  label: string;
  language: string;
  isAudioDescription: boolean;
}

export interface PortalVodItem {
  id: string;
  source: 'jellyfin' | 'local';
  libraryId: string;
  libraryName: string;
  title: string;
  overview: string;
  date: string | null;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  streamUrl: string;
  streamType: 'hls' | 'mp4';
  captions: PortalVodCaptionTrack[];
  audioTracks: PortalVodAudioTrack[];
  hasCaptions: boolean;
  hasAudioDescription: boolean;
}



