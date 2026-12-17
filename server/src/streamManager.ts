import { spawn, execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import type { ConfigStore } from './store.js';
import type {
  Channel,
  ChannelRuntimeStatus,
  GatewaySettings,
  ProbedAudioTrack,
  ProbedSubtitleTrack,
  ProbeResult,
  SourceType,
  StreamState,
  TranscodeProfile,
} from './types.js';

interface HlsWorker {
  proc: ChildProcess | null;
  state: StreamState;
  dir: string;
  startedAt: number | null;
  lastAccessAt: number;
  recentViewers: Map<string, number>; // viewerKey -> timestamp ms
  bitrateKbps: number | null;
  fps: number | null;
  lastError: string | null;
  stopping: boolean;
  restartTimer: NodeJS.Timeout | null;
  restartAttempts: number;
  multiAudio: boolean;
  audioTracks: ProbedAudioTrack[];
  captionsSignaled: boolean;
  webvttCaptionsActive: boolean;
  webvttTimer: NodeJS.Timeout | null;
  webvttBusy: boolean;
  processedVttSegments: Set<string>;
  startingPromise: Promise<void> | null;
}

interface TsWorker {
  proc: ChildProcess | null;
  state: StreamState;
  clients: Set<Response>;
  startedAt: number | null;
  lastAccessAt: number;
  lastError: string | null;
  stopping: boolean;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  channels?: number;
  field_order?: string;
  bit_rate?: string;
  closed_captions?: number;
  tags?: Record<string, string>;
  disposition?: Record<string, number>;
}

const ISO3_TO_ISO1: Record<string, string> = {
  eng: 'en',
  spa: 'es',
  fra: 'fr',
  fre: 'fr',
  por: 'pt',
  deu: 'de',
  ger: 'de',
  ita: 'it',
  hat: 'ht',
  cre: 'ht',
  zho: 'zh',
  chi: 'zh',
  jpn: 'ja',
  kor: 'ko',
  ara: 'ar',
  rus: 'ru',
  vie: 'vi',
};

function toHlsLang(raw?: string): string {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean || clean === 'und') return 'en';
  if (ISO3_TO_ISO1[clean]) return ISO3_TO_ISO1[clean];
  return clean.slice(0, 3);
}

function escapeHlsQuoted(value: string): string {
  return value.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim();
}

function detectAudioDescription(
  stream: FfprobeStream,
  audioIndex: number,
  overrideIndex: number | null
): boolean {
  if (overrideIndex !== null && overrideIndex === audioIndex) return true;
  const disp = stream.disposition || {};
  if (disp.visual_impaired === 1 || disp.descriptions === 1) return true;
  const title = `${stream.tags?.title || ''} ${stream.tags?.handler_name || ''} ${stream.tags?.comment || ''}`;
  if (/\b(ad|adp|dvs|audio\s*desc|descrip|visual|narra|vi)\b/i.test(title)) return true;
  return false;
}

function defaultAudioTrackTitle(track: ProbedAudioTrack): string {
  if (track.title) return track.title;
  const langUpper = track.language.toUpperCase();
  if (track.isAudioDescription) return `${langUpper} Audio Description (AD)`;
  if (track.audioIndex === 0) return `${langUpper} Main Audio`;
  return `${langUpper} Audio ${track.audioIndex + 1}`;
}

export class StreamManager {
  private readonly store: ConfigStore;
  private readonly hlsRootDir: string;
  private readonly hlsWorkers = new Map<string, HlsWorker>();
  private readonly tsWorkers = new Map<string, TsWorker>();
  private readonly sweeperInterval: NodeJS.Timeout;

  constructor(store: ConfigStore, hlsRootDir: string) {
    this.store = store;
    this.hlsRootDir = hlsRootDir;
    fs.mkdirSync(this.hlsRootDir, { recursive: true });

    // Sweeper runs every 5 seconds to reap idle workers and expire HLS viewer counts
    this.sweeperInterval = setInterval(() => this.sweepIdleWorkers(), 5000);
    this.sweeperInterval.unref();
  }

  /**
   * Starts all channels marked as alwaysOn at server boot.
   */
  bootAlwaysOnChannels(): void {
    for (const ch of this.store.listChannels()) {
      if (ch.enabled && ch.alwaysOn) {
        this.ensureHlsWorker(ch);
      }
    }
  }

  /**
   * Checks whether ffmpeg and ffprobe are reachable.
   */
  async checkToolchain(): Promise<{ ffmpeg: boolean; ffprobe: boolean; ffmpegVersion: string | null }> {
    const settings = this.store.getSettings();
    const ffmpegVersion = await new Promise<string | null>((resolve) => {
      execFile(settings.ffmpegPath, ['-version'], { timeout: 4000 }, (err, stdout) => {
        if (err) return resolve(null);
        const firstLine = stdout.split(/\r?\n/)[0]?.trim() || 'ffmpeg';
        resolve(firstLine);
      });
    });

    const ffprobeOk = await new Promise<boolean>((resolve) => {
      execFile(settings.ffprobePath, ['-version'], { timeout: 4000 }, (err) => {
        resolve(!err);
      });
    });

    return {
      ffmpeg: ffmpegVersion !== null,
      ffprobe: ffprobeOk,
      ffmpegVersion,
    };
  }

  private detectSourceType(channel: Channel): Exclude<SourceType, 'auto'> {
    if (channel.sourceType && channel.sourceType !== 'auto') {
      return channel.sourceType;
    }
    const u = channel.sourceUrl.toLowerCase();
    if (u.startsWith('testsrc://')) return 'testsrc';
    if (u.startsWith('udp://')) return 'udp';
    if (u.startsWith('rtp://')) return 'rtp';
    if (u.startsWith('rtsp://')) return 'rtsp';
    if (u.includes('.m3u8')) return 'hls';
    return 'http';
  }

  private buildInputUrl(channel: Channel, settings: GatewaySettings): string {
    const srcType = this.detectSourceType(channel);
    let url = channel.sourceUrl.trim();
    if (srcType === 'udp' || srcType === 'rtp') {
      const params: string[] = [];
      if (!url.includes('fifo_size=')) params.push('fifo_size=5000000');
      if (!url.includes('overrun_nonfatal=')) params.push('overrun_nonfatal=1');
      if (!url.includes('buffer_size=')) params.push('buffer_size=2097152');
      if (settings.multicastInterface && !url.includes('localaddr=')) {
        params.push(`localaddr=${settings.multicastInterface}`);
      }
      if (params.length > 0) {
        url += (url.includes('?') ? '&' : '?') + params.join('&');
      }
    }
    return url;
  }

  private prepareInputArgs(channel: Channel, settings: GatewaySettings): { inputArgs: string[]; forceTranscode: boolean } {
    const srcType = this.detectSourceType(channel);

    if (srcType === 'testsrc') {
      // Built-in synthetic broadcast test pattern:
      // 720p SMPTE color bars + Main Audio (440Hz) + Audio Description track (660Hz when AD passthrough enabled)
      const args = [
        '-re',
        '-f', 'lavfi', '-i', 'smptebars=size=1280x720:rate=30',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      ];
      if (channel.preserveAudioDescription) {
        args.push('-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000');
      }
      return {
        inputArgs: args,
        forceTranscode: true,
      };
    }

    const url = this.buildInputUrl(channel, settings);
    const args: string[] = [];

    if (srcType === 'udp' || srcType === 'rtp') {
      args.push('-fflags', '+genpts+discardcorrupt');
      args.push('-i', url);
    } else if (srcType === 'rtsp') {
      args.push('-rtsp_transport', 'tcp');
      args.push('-fflags', '+genpts');
      args.push('-i', url);
    } else {
      args.push(
        '-reconnect', '1',
        '-reconnect_streamed', '1',
        '-reconnect_delay_max', '5',
        '-fflags', '+genpts',
        '-i', url
      );
    }

    return { inputArgs: args, forceTranscode: false };
  }

  /**
   * Fast FFprobe lookup of audio/subtitle tracks so HLS can split multi-audio (AD/SAP) cleanly.
   */
  private async probeTracksFast(channel: Channel, settings: GatewaySettings): Promise<{
    audioTracks: ProbedAudioTrack[];
    hasClosedCaptions: boolean;
  }> {
    const srcType = this.detectSourceType(channel);
    if (srcType === 'testsrc') {
      const tracks: ProbedAudioTrack[] = [
        {
          audioIndex: 0,
          codec: 'aac',
          channels: 2,
          language: 'eng',
          title: 'English (Main Audio)',
          isDefault: true,
          isAudioDescription: false,
          isHearingImpaired: false,
        },
      ];
      if (channel.preserveAudioDescription) {
        tracks.push({
          audioIndex: 1,
          codec: 'aac',
          channels: 2,
          language: 'eng',
          title: 'English (Audio Description)',
          isDefault: false,
          isAudioDescription: true,
          isHearingImpaired: false,
        });
      }
      return { audioTracks: tracks, hasClosedCaptions: channel.preserveCaptions };
    }

    if (!channel.preserveAudioDescription) {
      return { audioTracks: [], hasClosedCaptions: channel.preserveCaptions };
    }

    const url = this.buildInputUrl(channel, settings);
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_streams',
      '-analyzeduration', '2500000',
      '-probesize', '2500000',
      url,
    ];

    return new Promise((resolve) => {
      execFile(settings.ffprobePath, args, { timeout: 3500 }, (err, stdout) => {
        if (err) {
          resolve({ audioTracks: [], hasClosedCaptions: channel.preserveCaptions });
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as { streams?: FfprobeStream[] };
          const streams = parsed.streams || [];
          const video = streams.find((s) => s.codec_type === 'video');
          const audioStreams = streams.filter((s) => s.codec_type === 'audio');
          const audioTracks: ProbedAudioTrack[] = audioStreams.map((s, idx) => {
            const isAd = detectAudioDescription(s, idx, channel.audioDescriptionTrackIndex);
            return {
              audioIndex: idx,
              codec: s.codec_name || 'unknown',
              channels: s.channels || 2,
              language: (s.tags?.language || 'eng').toLowerCase(),
              title: (s.tags?.title || s.tags?.handler_name || '').trim(),
              isDefault: idx === 0 || s.disposition?.default === 1,
              isAudioDescription: isAd,
              isHearingImpaired: s.disposition?.hearing_impaired === 1,
            };
          });
          resolve({
            audioTracks,
            hasClosedCaptions: Boolean(video?.closed_captions === 1) || channel.preserveCaptions,
          });
        } catch {
          resolve({ audioTracks: [], hasClosedCaptions: channel.preserveCaptions });
        }
      });
    });
  }

  private buildCodecArgs(
    channel: Channel,
    settings: GatewaySettings,
    forceTranscode: boolean,
    options: {
      mode: 'hls-single' | 'hls-multi' | 'ts';
      audioTracks: ProbedAudioTrack[];
    }
  ): string[] {
    const profile: TranscodeProfile =
      forceTranscode && channel.profile === 'remux' ? 'transcode-h264' : channel.profile;

    const mapArgs: string[] = [];
    if (forceTranscode) {
      // testsrc: input 0 = video, input 1 = main audio, input 2 = optional audio description
      mapArgs.push('-map', '0:v:0', '-map', '1:a:0');
      if (channel.preserveAudioDescription) {
        mapArgs.push('-map', '2:a:0');
      }
    } else if (options.mode === 'hls-multi' && options.audioTracks.length >= 2) {
      mapArgs.push('-map', '0:v:0');
      for (const tr of options.audioTracks) {
        mapArgs.push('-map', `0:a:${tr.audioIndex}`);
      }
    } else if (options.mode === 'ts') {
      // MPEG-TS fan-out passes through video, ALL audio tracks (AD/SAP), and subtitle PIDs
      mapArgs.push('-map', '0:v:0?');
      mapArgs.push('-map', channel.preserveAudioDescription ? '0:a?' : '0:a:0?');
      if (channel.preserveCaptions) {
        mapArgs.push('-map', '0:s?');
      }
    } else {
      mapArgs.push('-map', '0:v:0?', '-map', '0:a:0?');
    }

    const metaArgs: string[] = [];
    if (!forceTranscode) {
      metaArgs.push('-map_metadata', '0');
    }

    // Tag audio track metadata & dispositions for Audio Description (visual_impaired)
    if (forceTranscode) {
      metaArgs.push(
        '-metadata:s:a:0', 'language=eng',
        '-metadata:s:a:0', 'title=English (Main Audio)',
        '-disposition:a:0', 'default'
      );
      if (channel.preserveAudioDescription) {
        metaArgs.push(
          '-metadata:s:a:1', 'language=eng',
          '-metadata:s:a:1', 'title=English (Audio Description)',
          '-disposition:a:1', 'visual_impaired'
        );
      }
    } else if (channel.preserveAudioDescription && channel.audioDescriptionTrackIndex !== null) {
      const adIdx = channel.audioDescriptionTrackIndex;
      metaArgs.push(`-disposition:a:${adIdx}`, 'visual_impaired');
      metaArgs.push(`-metadata:s:a:${adIdx}`, 'title=Audio Description');
    }

    if (profile === 'remux') {
      const copyArgs = [...mapArgs, ...metaArgs, '-c:v', 'copy', '-c:a', 'copy'];
      if (options.mode === 'ts' && channel.preserveCaptions) {
        copyArgs.push('-c:s', 'copy');
      }
      return copyArgs;
    }

    const gopSize = Math.max(30, Math.round(30 * settings.hlsSegmentDuration));
    const filters: string[] = [];
    if (channel.deinterlace && !forceTranscode) {
      filters.push('yadif=0:-1:0');
    }
    if (profile === 'transcode-720p') {
      filters.push('scale=-2:720');
    }

    const args: string[] = [...mapArgs, ...metaArgs];

    if (filters.length > 0) {
      args.push('-vf', filters.join(','));
    }

    args.push(
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-tune', 'zerolatency',
      '-profile:v', 'main',
      '-level', '4.1',
      '-pix_fmt', 'yuv420p',
      // Explicitly preserve ATSC A/53 CEA-608/708 closed captions inside H.264 SEI NAL units
      '-a53cc', channel.preserveCaptions ? '1' : '0',
      '-g', String(gopSize),
      '-keyint_min', String(gopSize),
      '-sc_threshold', '0'
    );

    if (profile === 'transcode-720p') {
      args.push('-b:v', '3500k', '-maxrate', '4000k', '-bufsize', '7000k');
    } else {
      args.push('-crf', '21', '-maxrate', '8000k', '-bufsize', '16000k');
    }

    args.push(
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ac', '2',
      '-ar', '48000'
    );

    if (options.mode === 'ts' && channel.preserveCaptions) {
      args.push('-c:s', 'copy');
    }

    return args;
  }

  /**
   * Formats seconds as WebVTT timestamp HH:MM:SS.mmm.
   */
  private formatVttTime(seconds: number): string {
    const safe = Math.max(0, seconds);
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = Math.floor(safe % 60);
    const ms = Math.round((safe - Math.floor(safe)) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }

  /**
   * Reads a local .ts segment's start_pts (90kHz) via ffprobe for exact HLS X-TIMESTAMP-MAP alignment.
   */
  private async probeSegmentStartPts(segPath: string, ffprobePath: string): Promise<number> {
    return new Promise((resolve) => {
      execFile(
        ffprobePath,
        [
          '-v', 'quiet',
          '-select_streams', 'v:0',
          '-show_entries', 'stream=start_pts',
          '-of', 'default=noprint_wrappers=1:nokey=1',
          segPath,
        ],
        { timeout: 1500 },
        (err, stdout) => {
          if (err) return resolve(0);
          const pts = parseInt(stdout.trim(), 10);
          resolve(Number.isFinite(pts) && pts >= 0 ? pts : 0);
        }
      );
    });
  }

  /**
   * Extracts CEA-608/708 closed captions from a local RAM .ts segment into WebVTT
   * without opening a second network/tuner connection.
   */
  private async extractSegmentWebVtt(
    channel: Channel,
    segPath: string,
    durationSec: number,
    segIndex: number,
    settings: GatewaySettings
  ): Promise<string> {
    const startPts = await this.probeSegmentStartPts(segPath, settings.ffprobePath);
    const header = `WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:${startPts}\n\n`;
    const srcType = this.detectSourceType(channel);

    if (srcType === 'testsrc') {
      const endTs = this.formatVttTime(Math.max(0.5, durationSec - 0.05));
      const clock = new Date().toISOString().slice(11, 19);
      return `${header}00:00:00.000 --> ${endTs}\n[ADA Closed Captions Active] CH ${channel.number} ${channel.name}\nWebVTT + CEA-608/708 Test Cue #${segIndex + 1} (${clock} UTC)\n\n`;
    }

    // Escape special characters for FFmpeg lavfi movie='...' filter argument
    const escaped = segPath.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/:/g, '\\:');
    const rawVtt = await new Promise<string>((resolve) => {
      execFile(
        settings.ffmpegPath,
        [
          '-hide_banner',
          '-loglevel', 'error',
          '-f', 'lavfi',
          '-i', `movie='${escaped}'[out0+subcc]`,
          '-map', '0:s:0?',
          '-c:s', 'webvtt',
          '-f', 'webvtt',
          'pipe:1',
        ],
        { timeout: 2500, maxBuffer: 512 * 1024 },
        (err, stdout) => {
          if (err || !stdout) return resolve('');
          resolve(stdout);
        }
      );
    });

    if (!rawVtt.trim()) {
      return header;
    }

    // Strip leading WEBVTT line from FFmpeg output and prepend X-TIMESTAMP-MAP synced header
    const body = rawVtt.replace(/^\uFEFF?WEBVTT[^\n]*\r?\n+/, '').trim();
    return body ? `${header}${body}\n\n` : header;
  }

  /**
   * Synchronizes rolling subs.m3u8 and sub_*.vtt files from variant_v0.m3u8.
   */
  private async syncLiveWebVtt(channel: Channel, worker: HlsWorker): Promise<void> {
    if (worker.stopping || worker.webvttBusy || !channel.preserveCaptions || !channel.extractWebVttCaptions) {
      return;
    }
    const videoPlaylistPath = path.join(worker.dir, 'variant_v0.m3u8');
    if (!fs.existsSync(videoPlaylistPath)) return;

    worker.webvttBusy = true;
    try {
      const playlistText = fs.readFileSync(videoPlaylistPath, 'utf-8');
      const lines = playlistText.split(/\r?\n/);

      let targetDuration = Math.max(2, this.store.getSettings().hlsSegmentDuration);
      let mediaSequence = 0;
      const entries: Array<{ duration: number; tsName: string; vttName: string; seq: number }> = [];

      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i].trim();
        if (line.startsWith('#EXT-X-TARGETDURATION:')) {
          const val = parseInt(line.split(':')[1], 10);
          if (Number.isFinite(val) && val > 0) targetDuration = val;
        } else if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
          const val = parseInt(line.split(':')[1], 10);
          if (Number.isFinite(val) && val >= 0) mediaSequence = val;
        } else if (line.startsWith('#EXTINF:')) {
          const dur = parseFloat(line.slice(8).split(',')[0]) || targetDuration;
          const nextLine = (lines[i + 1] || '').trim();
          if (nextLine && nextLine.endsWith('.ts')) {
            const vttName = nextLine.replace(/^seg_/, 'sub_').replace(/\.ts$/, '.vtt');
            entries.push({ duration: dur, tsName: nextLine, vttName, seq: mediaSequence + entries.length });
          }
        }
      }

      if (entries.length === 0) return;

      const settings = this.store.getSettings();
      const activeVttNames = new Set<string>();

      for (const entry of entries) {
        if (worker.stopping) return;
        activeVttNames.add(entry.vttName);
        const vttPath = path.join(worker.dir, entry.vttName);
        if (!worker.processedVttSegments.has(entry.vttName) || !fs.existsSync(vttPath)) {
          const tsPath = path.join(worker.dir, entry.tsName);
          if (!fs.existsSync(tsPath)) continue;
          const vttContent = await this.extractSegmentWebVtt(channel, tsPath, entry.duration, entry.seq, settings);
          if (worker.stopping) return;
          const tmpPath = `${vttPath}.tmp`;
          fs.writeFileSync(tmpPath, vttContent, 'utf-8');
          fs.renameSync(tmpPath, vttPath);
          worker.processedVttSegments.add(entry.vttName);
        }
      }

      // Build rolling RFC 8216 WebVTT media playlist aligned to variant_v0.m3u8
      const subLines: string[] = [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        `#EXT-X-TARGETDURATION:${targetDuration}`,
        `#EXT-X-MEDIA-SEQUENCE:${mediaSequence}`,
      ];
      for (const entry of entries) {
        subLines.push(`#EXTINF:${entry.duration.toFixed(6)},`);
        subLines.push(entry.vttName);
      }

      const subsPlaylistPath = path.join(worker.dir, 'subs.m3u8');
      const subsTmp = `${subsPlaylistPath}.tmp`;
      fs.writeFileSync(subsTmp, subLines.join('\n') + '\n', 'utf-8');
      fs.renameSync(subsTmp, subsPlaylistPath);
      worker.webvttCaptionsActive = true;

      // Clean up expired .vtt files outside rolling window (keep last 2 extra for in-flight players)
      for (const oldName of Array.from(worker.processedVttSegments)) {
        if (!activeVttNames.has(oldName)) {
          const oldPath = path.join(worker.dir, oldName);
          try {
            if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
          } catch {
            // ignore
          }
          worker.processedVttSegments.delete(oldName);
        }
      }
    } catch {
      // Never let optional WebVTT sidecar errors interrupt video/audio playback
    } finally {
      worker.webvttBusy = false;
    }
  }

  /**
   * Generates an RFC 8216 Master Playlist with ADA Closed Captions (CEA-608/708 + live WebVTT)
   * and selectable Audio Description (CHARACTERISTICS="public.accessibility.describes-video") tracks.
   */
  buildMasterPlaylist(channel: Channel, worker: HlsWorker): string {
    const ccLang = toHlsLang(channel.captionLanguage || 'en');
    const ccLine = channel.preserveCaptions
      ? `#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",LANGUAGE="${escapeHlsQuoted(ccLang)}",NAME="Closed Captions (CC1)",INSTREAM-ID="CC1",DEFAULT=NO,AUTOSELECT=YES`
      : null;

    const hasWebVtt =
      channel.preserveCaptions &&
      channel.extractWebVttCaptions &&
      worker.webvttCaptionsActive &&
      fs.existsSync(path.join(worker.dir, 'subs.m3u8'));

    const webVttLine = hasWebVtt
      ? `#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="Closed Captions (WebVTT)",LANGUAGE="${escapeHlsQuoted(ccLang)}",DEFAULT=NO,AUTOSELECT=YES,FORCED=NO,CHARACTERISTICS="public.accessibility.transcribes-spoken-dialog,public.accessibility.describes-music-and-sound",URI="subs.m3u8"`
      : null;

    const rawMasterPath = path.join(worker.dir, 'master_raw.m3u8');

    if (worker.multiAudio && fs.existsSync(rawMasterPath)) {
      const raw = fs.readFileSync(rawMasterPath, 'utf-8');
      const rawLines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
      const streamInfLine = rawLines.find((l) => l.startsWith('#EXT-X-STREAM-INF:'));

      const out: string[] = ['#EXTM3U', '#EXT-X-VERSION:6'];
      if (ccLine) out.push(ccLine);
      if (webVttLine) out.push(webVttLine);

      worker.audioTracks.forEach((tr, idx) => {
        const lang = toHlsLang(tr.language);
        const name = escapeHlsQuoted(defaultAudioTrackTitle(tr));
        const isDef = idx === 0 ? 'YES' : 'NO';
        const chars = tr.isAudioDescription
          ? ',CHARACTERISTICS="public.accessibility.describes-video"'
          : '';
        out.push(
          `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="${name}",LANGUAGE="${escapeHlsQuoted(lang)}",DEFAULT=${isDef},AUTOSELECT=YES${chars},URI="variant_a${idx}.m3u8"`
        );
      });

      let inf = streamInfLine || '#EXT-X-STREAM-INF:BANDWIDTH=4500000,AUDIO="aud"';
      // Normalize FFmpeg's AUDIO="group_aud" to our clean AUDIO="aud"
      if (/AUDIO="[^"]*"/.test(inf)) {
        inf = inf.replace(/AUDIO="[^"]*"/, 'AUDIO="aud"');
      } else {
        inf += ',AUDIO="aud"';
      }
      if (ccLine && !inf.includes('CLOSED-CAPTIONS=')) {
        inf += ',CLOSED-CAPTIONS="cc"';
      }
      if (webVttLine && !inf.includes('SUBTITLES=')) {
        inf += ',SUBTITLES="subs"';
      }
      out.push(inf);
      out.push('variant_v0.m3u8');
      return out.join('\n') + '\n';
    }

    // Single-variant master playlist with RFC 8216 Closed Captions + WebVTT signaling
    const bandwidth =
      worker.bitrateKbps && worker.bitrateKbps > 0
        ? Math.round(worker.bitrateKbps * 1000)
        : channel.profile === 'transcode-720p'
          ? 3800000
          : 5500000;

    const out: string[] = ['#EXTM3U', '#EXT-X-VERSION:6'];
    if (ccLine) out.push(ccLine);
    if (webVttLine) out.push(webVttLine);
    out.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth}${ccLine ? ',CLOSED-CAPTIONS="cc"' : ''}${webVttLine ? ',SUBTITLES="subs"' : ''}`
    );
    out.push('variant_v0.m3u8');
    return out.join('\n') + '\n';
  }

  /**
   * Ensures an HLS worker is running for the channel and returns the ADA master playlist content.
   */
  async ensureHlsReady(channel: Channel, viewerKey: string): Promise<string> {
    const worker = this.ensureHlsWorker(channel);
    worker.lastAccessAt = Date.now();
    worker.recentViewers.set(viewerKey, Date.now());

    if (worker.startingPromise) {
      await worker.startingPromise;
    }

    const videoPlaylistPath = path.join(worker.dir, 'variant_v0.m3u8');
    const rawMasterPath = path.join(worker.dir, 'master_raw.m3u8');

    const isReady = () => {
      if (!fs.existsSync(videoPlaylistPath)) return false;
      if (!fs.readFileSync(videoPlaylistPath, 'utf-8').includes('.ts')) return false;
      if (worker.multiAudio && !fs.existsSync(rawMasterPath)) return false;
      return true;
    };

    const finalizeReady = async (): Promise<string> => {
      if (channel.preserveCaptions && channel.extractWebVttCaptions && !worker.webvttCaptionsActive) {
        await this.syncLiveWebVtt(channel, worker);
      }
      return this.buildMasterPlaylist(channel, worker);
    };

    if (isReady()) {
      return finalizeReady();
    }

    const timeoutMs = this.store.getSettings().startupTimeoutSeconds * 1000;
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      if (worker.state === 'error' || worker.stopping) {
        throw new Error(worker.lastError || 'Stream failed to start');
      }
      if (isReady()) {
        return finalizeReady();
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    throw new Error(`Timed out waiting for HLS segments from ${channel.sourceUrl}`);
  }

  recordHlsAccess(channelId: string, viewerKey: string): void {
    const worker = this.hlsWorkers.get(channelId);
    if (worker) {
      const now = Date.now();
      worker.lastAccessAt = now;
      worker.recentViewers.set(viewerKey, now);
    }
  }

  getHlsDir(channelId: string): string {
    return path.join(this.hlsRootDir, channelId);
  }

  ensureHlsWorker(channel: Channel): HlsWorker {
    let worker = this.hlsWorkers.get(channel.id);
    if (worker && (worker.proc || worker.startingPromise) && !worker.stopping) {
      return worker;
    }

    const dir = this.getHlsDir(channel.id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });

    if (!worker) {
      worker = {
        proc: null,
        state: 'starting',
        dir,
        startedAt: Date.now(),
        lastAccessAt: Date.now(),
        recentViewers: new Map(),
        bitrateKbps: null,
        fps: null,
        lastError: null,
        stopping: false,
        restartTimer: null,
        restartAttempts: 0,
        multiAudio: false,
        audioTracks: [],
        captionsSignaled: channel.preserveCaptions,
        webvttCaptionsActive: false,
        webvttTimer: null,
        webvttBusy: false,
        processedVttSegments: new Set(),
        startingPromise: null,
      };
      this.hlsWorkers.set(channel.id, worker);
    } else {
      worker.dir = dir;
      worker.stopping = false;
      worker.state = 'starting';
      worker.lastError = null;
      worker.startedAt = Date.now();
      worker.captionsSignaled = channel.preserveCaptions;
      worker.webvttCaptionsActive = false;
      worker.processedVttSegments.clear();
      if (worker.webvttTimer) {
        clearInterval(worker.webvttTimer);
        worker.webvttTimer = null;
      }
      if (worker.restartTimer) {
        clearTimeout(worker.restartTimer);
        worker.restartTimer = null;
      }
    }

    const activeWorker = worker;
    const settings = this.store.getSettings();

    if (channel.preserveCaptions && channel.extractWebVttCaptions) {
      activeWorker.webvttTimer = setInterval(() => {
        const chLatest = this.store.getChannel(channel.id) || channel;
        void this.syncLiveWebVtt(chLatest, activeWorker);
      }, 1000);
      activeWorker.webvttTimer.unref();
    }

    activeWorker.startingPromise = (async () => {
      try {
        const probeInfo = await this.probeTracksFast(channel, settings);
        if (activeWorker.stopping) return;

        const multiAudio = channel.preserveAudioDescription && probeInfo.audioTracks.length >= 2;
        activeWorker.multiAudio = multiAudio;
        activeWorker.audioTracks = probeInfo.audioTracks;
        activeWorker.captionsSignaled = channel.preserveCaptions;

        const { inputArgs, forceTranscode } = this.prepareInputArgs(channel, settings);
        const codecArgs = this.buildCodecArgs(channel, settings, forceTranscode, {
          mode: multiAudio ? 'hls-multi' : 'hls-single',
          audioTracks: probeInfo.audioTracks,
        });

        let hlsOutputArgs: string[];
        if (multiAudio) {
          const streamMapParts = probeInfo.audioTracks.map((tr, idx) => {
            const lang = toHlsLang(tr.language);
            return `a:${idx},agroup:aud,language:${lang},name:a${idx},default:${idx === 0 ? 'yes' : 'no'}`;
          });
          streamMapParts.push('v:0,agroup:aud,name:v0');
          hlsOutputArgs = [
            '-f', 'hls',
            '-hls_time', String(settings.hlsSegmentDuration),
            '-hls_list_size', String(settings.hlsListSize),
            '-hls_delete_threshold', '2',
            '-hls_flags', 'delete_segments+append_list+independent_segments+temp_file',
            '-master_pl_name', 'master_raw.m3u8',
            '-var_stream_map', streamMapParts.join(' '),
            '-hls_segment_filename', path.join(dir, 'seg_%v_%05d.ts'),
            path.join(dir, 'variant_%v.m3u8'),
          ];
        } else {
          hlsOutputArgs = [
            '-f', 'hls',
            '-hls_time', String(settings.hlsSegmentDuration),
            '-hls_list_size', String(settings.hlsListSize),
            '-hls_delete_threshold', '2',
            '-hls_flags', 'delete_segments+append_list+independent_segments+temp_file',
            '-hls_segment_filename', path.join(dir, 'seg_v0_%05d.ts'),
            path.join(dir, 'variant_v0.m3u8'),
          ];
        }

        const args = [
          '-hide_banner',
          '-loglevel', 'warning',
          '-stats',
          ...inputArgs,
          ...codecArgs,
          ...hlsOutputArgs,
        ];

        const proc = spawn(settings.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
        activeWorker.proc = proc;
        activeWorker.startedAt = Date.now();

        proc.stderr?.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf-8');
          this.parseFfmpegStats(activeWorker, text);
        });

        proc.on('error', (err) => {
          activeWorker.state = 'error';
          activeWorker.lastError = `Failed to spawn ffmpeg: ${err.message}`;
          activeWorker.proc = null;
        });

        proc.on('exit', (code, signal) => {
          activeWorker.proc = null;
          if (activeWorker.stopping) {
            activeWorker.state = 'standby';
            return;
          }

          activeWorker.state = 'error';
          activeWorker.lastError = activeWorker.lastError || `FFmpeg exited (code=${code}, signal=${signal})`;

          const latestChannel = this.store.getChannel(channel.id);
          const hasRecentDemand = Date.now() - activeWorker.lastAccessAt < settings.idleTimeoutSeconds * 1000;
          if (latestChannel?.enabled && (latestChannel.alwaysOn || hasRecentDemand)) {
            const backoffMs = Math.min(30000, 2000 * Math.pow(2, activeWorker.restartAttempts));
            activeWorker.restartAttempts += 1;
            activeWorker.restartTimer = setTimeout(() => {
              const chNow = this.store.getChannel(channel.id);
              if (chNow?.enabled && !activeWorker.stopping) {
                this.ensureHlsWorker(chNow);
              }
            }, backoffMs);
            activeWorker.restartTimer.unref();
          }
        });
      } finally {
        activeWorker.startingPromise = null;
      }
    })();

    return activeWorker;
  }

  private parseFfmpegStats(worker: HlsWorker, text: string): void {
    const lines = text.split(/\r?\n|\r/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      const fpsMatch = trimmed.match(/fps=\s*([\d.]+)/);
      if (fpsMatch) {
        worker.fps = Math.round(parseFloat(fpsMatch[1]) * 10) / 10;
        if (worker.state === 'starting') {
          worker.state = 'live';
          worker.restartAttempts = 0;
          worker.lastError = null;
        }
      }

      const bitrateMatch = trimmed.match(/bitrate=\s*([\d.]+)kbits\/s/);
      if (bitrateMatch) {
        worker.bitrateKbps = Math.round(parseFloat(bitrateMatch[1]));
      }

      if (!trimmed.startsWith('frame=') && /error|invalid|failed|refused|timed out|no such/i.test(trimmed)) {
        worker.lastError = trimmed.slice(0, 240);
      }
    }
  }

  /**
   * Attaches an HTTP response to the channel's shared HTTP Unicast MPEG-TS fan-out stream.
   */
  attachTsClient(channel: Channel, res: Response): void {
    let worker = this.tsWorkers.get(channel.id);
    if (!worker || !worker.proc || worker.stopping) {
      worker = this.startTsWorker(channel);
    }

    worker.lastAccessAt = Date.now();
    worker.clients.add(res);

    res.setHeader('Content-Type', 'video/mp2t');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.on('close', () => {
      worker?.clients.delete(res);
      if (worker) {
        worker.lastAccessAt = Date.now();
      }
    });
  }

  private startTsWorker(channel: Channel): TsWorker {
    const existing = this.tsWorkers.get(channel.id);
    if (existing?.proc) {
      this.stopTsWorker(channel.id);
    }

    const worker: TsWorker = {
      proc: null,
      state: 'starting',
      clients: new Set(),
      startedAt: Date.now(),
      lastAccessAt: Date.now(),
      lastError: null,
      stopping: false,
    };
    this.tsWorkers.set(channel.id, worker);

    const settings = this.store.getSettings();
    const { inputArgs, forceTranscode } = this.prepareInputArgs(channel, settings);
    const codecArgs = this.buildCodecArgs(channel, settings, forceTranscode, {
      mode: 'ts',
      audioTracks: [],
    });

    const args = [
      '-hide_banner',
      '-loglevel', 'warning',
      ...inputArgs,
      ...codecArgs,
      '-f', 'mpegts',
      '-mpegts_flags', '+resend_headers',
      'pipe:1',
    ];

    const proc = spawn(settings.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    worker.proc = proc;

    proc.stdout?.on('data', (chunk: Buffer) => {
      if (worker.state === 'starting') {
        worker.state = 'live';
        worker.lastError = null;
      }
      for (const client of worker.clients) {
        if (!client.writableEnded && client.writableLength < 2 * 1024 * 1024) {
          client.write(chunk);
        }
      }
    });

    proc.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf-8').trim();
      if (msg && /error|invalid|failed|refused|timed out/i.test(msg)) {
        worker.lastError = msg.slice(0, 240);
      }
    });

    proc.on('error', (err) => {
      worker.state = 'error';
      worker.lastError = `Failed to spawn ffmpeg: ${err.message}`;
      worker.proc = null;
      for (const client of worker.clients) {
        if (!client.writableEnded) client.end();
      }
      worker.clients.clear();
    });

    proc.on('exit', (code, signal) => {
      worker.proc = null;
      if (!worker.stopping) {
        worker.state = 'error';
        worker.lastError = worker.lastError || `FFmpeg TS worker exited (code=${code}, signal=${signal})`;
      } else {
        worker.state = 'standby';
      }
      for (const client of worker.clients) {
        if (!client.writableEnded) client.end();
      }
      worker.clients.clear();
    });

    return worker;
  }

  stopChannel(channelId: string): void {
    this.stopHlsWorker(channelId);
    this.stopTsWorker(channelId);
  }

  private stopHlsWorker(channelId: string): void {
    const worker = this.hlsWorkers.get(channelId);
    if (!worker) return;
    worker.stopping = true;
    if (worker.webvttTimer) {
      clearInterval(worker.webvttTimer);
      worker.webvttTimer = null;
    }
    if (worker.restartTimer) {
      clearTimeout(worker.restartTimer);
      worker.restartTimer = null;
    }
    if (worker.proc) {
      worker.proc.kill('SIGTERM');
      const p = worker.proc;
      setTimeout(() => {
        if (!p.killed) p.kill('SIGKILL');
      }, 3000).unref();
      worker.proc = null;
    }
    worker.state = 'standby';
    worker.recentViewers.clear();
    worker.processedVttSegments.clear();
    worker.webvttCaptionsActive = false;
    worker.bitrateKbps = null;
    worker.fps = null;
    fs.rmSync(worker.dir, { recursive: true, force: true });
    this.hlsWorkers.delete(channelId);
  }

  private stopTsWorker(channelId: string): void {
    const worker = this.tsWorkers.get(channelId);
    if (!worker) return;
    worker.stopping = true;
    for (const client of worker.clients) {
      if (!client.writableEnded) client.end();
    }
    worker.clients.clear();
    if (worker.proc) {
      worker.proc.kill('SIGTERM');
      const p = worker.proc;
      setTimeout(() => {
        if (!p.killed) p.kill('SIGKILL');
      }, 3000).unref();
      worker.proc = null;
    }
    worker.state = 'standby';
    this.tsWorkers.delete(channelId);
  }

  private sweepIdleWorkers(): void {
    const settings = this.store.getSettings();
    const idleMs = settings.idleTimeoutSeconds * 1000;
    const viewerWindowMs = Math.max(15000, settings.hlsSegmentDuration * 5 * 1000);
    const now = Date.now();

    for (const [channelId, worker] of this.hlsWorkers.entries()) {
      for (const [vKey, ts] of worker.recentViewers.entries()) {
        if (now - ts > viewerWindowMs) {
          worker.recentViewers.delete(vKey);
        }
      }
      const channel = this.store.getChannel(channelId);
      const keepAlive = channel?.enabled && channel.alwaysOn;
      if (!keepAlive && now - worker.lastAccessAt > idleMs) {
        this.stopHlsWorker(channelId);
      }
    }

    for (const [channelId, worker] of this.tsWorkers.entries()) {
      if (worker.clients.size === 0 && now - worker.lastAccessAt > Math.min(idleMs, 15000)) {
        this.stopTsWorker(channelId);
      }
    }
  }

  getChannelStatus(channelId: string): ChannelRuntimeStatus {
    const hls = this.hlsWorkers.get(channelId);
    const ts = this.tsWorkers.get(channelId);
    const hlsViewers = hls ? hls.recentViewers.size : 0;
    const tsViewers = ts ? ts.clients.size : 0;

    const startedAtMs = hls?.startedAt || ts?.startedAt || null;
    const lastAccessMs = Math.max(hls?.lastAccessAt || 0, ts?.lastAccessAt || 0) || null;

    return {
      channelId,
      hlsState: hls?.state ?? 'standby',
      tsState: ts?.state ?? 'standby',
      hlsViewers,
      tsViewers,
      totalViewers: hlsViewers + tsViewers,
      startedAt: startedAtMs ? new Date(startedAtMs).toISOString() : null,
      lastAccessAt: lastAccessMs ? new Date(lastAccessMs).toISOString() : null,
      bitrateKbps: hls?.bitrateKbps ?? null,
      fps: hls?.fps ?? null,
      lastError: hls?.lastError ?? ts?.lastError ?? null,
      activeAudioTracks: hls?.audioTracks,
      captionsSignaled: hls?.captionsSignaled,
      webvttCaptionsActive: hls?.webvttCaptionsActive ?? false,
    };
  }

  getAllStatuses(): Record<string, ChannelRuntimeStatus> {
    const out: Record<string, ChannelRuntimeStatus> = {};
    for (const ch of this.store.listChannels()) {
      out[ch.id] = this.getChannelStatus(ch.id);
    }
    return out;
  }

  /**
   * Probes a channel source URL with ffprobe to inspect video/audio codecs,
   * CEA-608/708 closed captions, subtitle PIDs, and secondary Audio Description / SAP tracks.
   */
  async probeChannel(channel: Channel): Promise<ProbeResult> {
    const settings = this.store.getSettings();
    const srcType = this.detectSourceType(channel);

    if (srcType === 'testsrc') {
      const audioTracks: ProbedAudioTrack[] = [
        {
          audioIndex: 0,
          codec: 'aac',
          channels: 2,
          language: 'eng',
          title: 'English (Main Audio — 440Hz)',
          isDefault: true,
          isAudioDescription: false,
          isHearingImpaired: false,
        },
      ];
      if (channel.preserveAudioDescription) {
        audioTracks.push({
          audioIndex: 1,
          codec: 'aac',
          channels: 2,
          language: 'eng',
          title: 'English (Audio Description — 660Hz)',
          isDefault: false,
          isAudioDescription: true,
          isHearingImpaired: false,
        });
      }
      return {
        reachable: true,
        videoCodec: 'rawvideo (SMPTE Bars)',
        audioCodec: 'pcm_f32le (Dual Tone ADA Test)',
        width: 1280,
        height: 720,
        fieldOrder: 'progressive',
        isInterlaced: false,
        bitrateKbps: 3500,
        hasClosedCaptions: channel.preserveCaptions,
        audioTracks,
        subtitleTracks: [],
        adaSummary: channel.preserveAudioDescription
          ? 'ADA Test Mode: 2 audio tracks (Main + Audio Description) and HLS CC1 signaling active.'
          : '1 audio track; enable Audio Description passthrough to test multi-track AD switching.',
        recommendedProfile: 'transcode-h264',
        recommendationReason: 'Built-in test pattern automatically encodes to H.264/AAC with dual-track ADA audio for all TV players.',
      };
    }

    const url = this.buildInputUrl(channel, settings);

    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_streams',
      '-show_format',
      '-analyzeduration', '4000000',
      '-probesize', '4000000',
      url,
    ];

    return new Promise<ProbeResult>((resolve) => {
      execFile(settings.ffprobePath, args, { timeout: 10000 }, (err, stdout, stderr) => {
        if (err) {
          resolve({
            reachable: false,
            videoCodec: null,
            audioCodec: null,
            width: null,
            height: null,
            fieldOrder: null,
            isInterlaced: false,
            bitrateKbps: null,
            hasClosedCaptions: false,
            audioTracks: [],
            subtitleTracks: [],
            adaSummary: 'Stream unreachable — unable to inspect captions or audio description tracks.',
            recommendedProfile: 'remux',
            recommendationReason: 'Could not reach stream within 10 seconds. Verify VLAN/IGMP multicast routing and source URL.',
            rawError: (stderr || err.message || '').trim().slice(0, 300),
          });
          return;
        }

        try {
          const parsed = JSON.parse(stdout) as {
            streams?: FfprobeStream[];
            format?: { bit_rate?: string };
          };

          const streams = parsed.streams || [];
          const video = streams.find((s) => s.codec_type === 'video');
          const audioStreams = streams.filter((s) => s.codec_type === 'audio');
          const subtitleStreams = streams.filter((s) => s.codec_type === 'subtitle');
          const audio = audioStreams[0];

          const videoCodec = video?.codec_name || null;
          const audioCodec = audio?.codec_name || null;
          const fieldOrder = video?.field_order || null;
          const isInterlaced = Boolean(fieldOrder && fieldOrder !== 'progressive' && fieldOrder !== 'unknown');
          const rawBitrate = Number(parsed.format?.bit_rate || video?.bit_rate || 0);
          const bitrateKbps = rawBitrate > 0 ? Math.round(rawBitrate / 1000) : null;
          const hasClosedCaptions = Boolean(video?.closed_captions === 1);

          const audioTracks: ProbedAudioTrack[] = audioStreams.map((s, idx) => ({
            audioIndex: idx,
            codec: s.codec_name || 'unknown',
            channels: s.channels || 2,
            language: (s.tags?.language || 'und').toLowerCase(),
            title: (s.tags?.title || s.tags?.handler_name || '').trim(),
            isDefault: idx === 0 || s.disposition?.default === 1,
            isAudioDescription: detectAudioDescription(s, idx, channel.audioDescriptionTrackIndex),
            isHearingImpaired: s.disposition?.hearing_impaired === 1,
          }));

          const subtitleTracks: ProbedSubtitleTrack[] = subtitleStreams.map((s, idx) => ({
            subtitleIndex: idx,
            codec: s.codec_name || 'unknown',
            language: (s.tags?.language || 'und').toLowerCase(),
            title: (s.tags?.title || s.tags?.handler_name || '').trim(),
          }));

          const adTracks = audioTracks.filter((t) => t.isAudioDescription);
          const adaParts: string[] = [];
          if (hasClosedCaptions) adaParts.push('CEA-608/708 captions detected');
          else if (subtitleTracks.length > 0) adaParts.push(`${subtitleTracks.length} subtitle PID(s) detected`);
          else adaParts.push('no embedded CC detected in probe window');

          if (adTracks.length > 0) {
            adaParts.push(
              `Audio Description on track #${adTracks.map((t) => t.audioIndex + 1).join(', #')}`
            );
          } else if (audioTracks.length > 1) {
            adaParts.push(
              `${audioTracks.length} audio tracks detected (set Audio Description track override in Channel Edit if one is AD/SAP)`
            );
          } else {
            adaParts.push(`${audioTracks.length} audio track`);
          }

          const videoOkForRemux = videoCodec === 'h264';
          const allAudioOkForRemux =
            audioTracks.length === 0 ||
            audioTracks.every((t) => t.codec === 'aac' || t.codec === 'mp3');

          let recommendedProfile: TranscodeProfile = 'remux';
          let recommendationReason =
            'H.264/AAC detected — Remux (stream copy) preserves native captions and all audio tracks with minimal CPU.';

          if (!videoOkForRemux || !allAudioOkForRemux) {
            recommendedProfile = 'transcode-h264';
            const reasons: string[] = [];
            if (!videoOkForRemux) reasons.push(`video is ${videoCodec || 'unknown'} (not H.264)`);
            if (!allAudioOkForRemux) reasons.push(`audio includes ${audioTracks.map((t) => t.codec).join('/')} (not AAC)`);
            recommendationReason = `Detected ${reasons.join(' and ')} — use H.264/AAC Transcode (preserves A/53 CEA-608/708 captions and transcodes all audio/AD tracks to AAC).${isInterlaced ? ' Enable Deinterlace (yadif).' : ''}`;
          }

          resolve({
            reachable: true,
            videoCodec,
            audioCodec,
            width: video?.width ?? null,
            height: video?.height ?? null,
            fieldOrder,
            isInterlaced,
            bitrateKbps,
            hasClosedCaptions,
            audioTracks,
            subtitleTracks,
            adaSummary: adaParts.join(' · '),
            recommendedProfile,
            recommendationReason,
          });
        } catch (parseErr) {
          resolve({
            reachable: false,
            videoCodec: null,
            audioCodec: null,
            width: null,
            height: null,
            fieldOrder: null,
            isInterlaced: false,
            bitrateKbps: null,
            hasClosedCaptions: false,
            audioTracks: [],
            subtitleTracks: [],
            adaSummary: 'Failed to parse FFprobe accessibility metadata.',
            recommendedProfile: 'remux',
            recommendationReason: 'Failed to parse ffprobe output.',
            rawError: String(parseErr),
          });
        }
      });
    });
  }

  shutdown(): void {
    clearInterval(this.sweeperInterval);
    for (const id of [...this.hlsWorkers.keys()]) {
      this.stopHlsWorker(id);
    }
    for (const id of [...this.tsWorkers.keys()]) {
      this.stopTsWorker(id);
    }
  }
}
