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
  publicBaseUrl: string;
  multicastInterface: string;
  idleTimeoutSeconds: number;
  hlsSegmentDuration: number;
  hlsListSize: number;
  startupTimeoutSeconds: number;
  ffmpegPath: string;
  ffprobePath: string;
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
