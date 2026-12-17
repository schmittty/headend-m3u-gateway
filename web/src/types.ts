export type SourceType = 'auto' | 'udp' | 'rtp' | 'rtsp' | 'http' | 'hls' | 'testsrc';
export type TranscodeProfile = 'remux' | 'transcode-h264' | 'transcode-720p';
export type StreamState = 'standby' | 'starting' | 'live' | 'error';
export type UserRole = 'admin' | 'operator' | 'viewer';
export type AuthSource = 'local' | 'ad';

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

export interface HealthWarning {
  id: string;
  level: 'warning' | 'error';
  title: string;
  detail: string;
}

export interface HealthInfo {
  ok: boolean;
  uptimeSeconds: number;
  nodeVersion?: string;
  baseUrl: string;
  toolchain: {
    ffmpeg: boolean;
    ffprobe: boolean;
    ffmpegVersion: string | null;
  };
  channelCount: number;
  activeStreams: number;
  totalViewers: number;
  warnings: HealthWarning[];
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

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  source: AuthSource;
  enabled: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: PublicUser | null;
  branding: BrandingInfo;
  adEnabled: boolean;
  adDomain: string;
}

export interface ActiveDirectoryConfig {
  enabled: boolean;
  url: string;
  startTls: boolean;
  tlsRejectUnauthorized: boolean;
  domain: string;
  baseDn: string;
  bindDn: string;
  hasBindPassword: boolean;
  userFilter: string;
  adminGroups: string[];
  operatorGroups: string[];
  viewerGroups: string[];
  defaultRole: UserRole | 'none';
  allowLocalFallback: boolean;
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
  hourKey: string;
  label: string;
  avgViewers: number;
  peakViewers: number;
  peakBandwidthMbps: number;
  avgBandwidthMbps: number;
  dataSentMb: number;
}

export interface DailyMetricPoint {
  dateKey: string;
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
  hasApiKey: boolean;
  apiKeyPrefix: string;
  apiKeyUpdatedAt: string | null;
  envKeyConfigured: boolean;
}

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

export interface JellyfinConfig {
  enabled: boolean;
  serverUrl: string;
  publicUrl: string;
  userId: string;
  includedLibraries: string[];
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

export interface PortalConfigResponse {
  portalEnabled: boolean;
  branding: BrandingInfo;
  baseUrl: string;
  jellyfinConnected: boolean;
  jellyfinPublicUrl: string;
  localVodConfigured: boolean;
  vodAvailable: boolean;
  endpoints: {
    hlsPlaylistUrl: string;
    tsPlaylistUrl: string;
    epgUrl: string;
    hdhrUrl: string;
  };
}


