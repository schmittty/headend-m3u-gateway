import { spawn, execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import type { ConfigStore } from './store.js';
import type {
  Channel,
  ChannelRuntimeStatus,
  GatewaySettings,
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

  private prepareInputArgs(channel: Channel, settings: GatewaySettings): { inputArgs: string[]; forceTranscode: boolean } {
    const srcType = this.detectSourceType(channel);

    if (srcType === 'testsrc') {
      // Built-in synthetic broadcast test pattern (SMPTE color bars + 440Hz tone)
      // Useful for verifying Apple TV, Roku, and Android TV players before headend hardware arrives.
      return {
        inputArgs: [
          '-re',
          '-f', 'lavfi', '-i', 'smptebars=size=1280x720:rate=30',
          '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
        ],
        forceTranscode: true,
      };
    }

    let url = channel.sourceUrl.trim();
    const args: string[] = [];

    if (srcType === 'udp' || srcType === 'rtp') {
      // Tune FFmpeg UDP/RTP multicast socket options for commercial headend streams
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
      args.push('-fflags', '+genpts+discardcorrupt');
      args.push('-i', url);
    } else if (srcType === 'rtsp') {
      args.push('-rtsp_transport', 'tcp');
      args.push('-fflags', '+genpts');
      args.push('-i', url);
    } else {
      // HTTP / HLS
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

  private buildCodecArgs(channel: Channel, settings: GatewaySettings, forceTranscode: boolean): string[] {
    const profile: TranscodeProfile = forceTranscode && channel.profile === 'remux'
      ? 'transcode-h264'
      : channel.profile;

    if (profile === 'remux') {
      return [
        '-map', '0:v:0?',
        '-map', '0:a:0?',
        '-c:v', 'copy',
        '-c:a', 'copy',
      ];
    }

    const gopSize = Math.max(30, Math.round(30 * settings.hlsSegmentDuration));
    const filters: string[] = [];
    if (channel.deinterlace && !forceTranscode) {
      filters.push('yadif=0:-1:0');
    }
    if (profile === 'transcode-720p') {
      filters.push('scale=-2:720');
    }

    const args: string[] = [];
    if (forceTranscode) {
      // testsrc has video on input 0 and audio on input 1
      args.push('-map', '0:v:0', '-map', '1:a:0');
    } else {
      args.push('-map', '0:v:0?', '-map', '0:a:0?');
    }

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

    return args;
  }

  /**
   * Ensures an HLS worker is running for the channel and waits until index.m3u8 is ready.
   */
  async ensureHlsReady(channel: Channel, viewerKey: string): Promise<string> {
    const worker = this.ensureHlsWorker(channel);
    worker.lastAccessAt = Date.now();
    worker.recentViewers.set(viewerKey, Date.now());

    const playlistPath = path.join(worker.dir, 'index.m3u8');
    if (fs.existsSync(playlistPath) && fs.readFileSync(playlistPath, 'utf-8').includes('.ts')) {
      return playlistPath;
    }

    const timeoutMs = this.store.getSettings().startupTimeoutSeconds * 1000;
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      if (worker.state === 'error' || worker.stopping) {
        throw new Error(worker.lastError || 'Stream failed to start');
      }
      if (fs.existsSync(playlistPath)) {
        const content = fs.readFileSync(playlistPath, 'utf-8');
        if (content.includes('.ts')) {
          return playlistPath;
        }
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
    if (worker && worker.proc && !worker.stopping) {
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
        startedAt: null,
        lastAccessAt: Date.now(),
        recentViewers: new Map(),
        bitrateKbps: null,
        fps: null,
        lastError: null,
        stopping: false,
        restartTimer: null,
        restartAttempts: 0,
      };
      this.hlsWorkers.set(channel.id, worker);
    } else {
      worker.dir = dir;
      worker.stopping = false;
      worker.state = 'starting';
      worker.lastError = null;
      if (worker.restartTimer) {
        clearTimeout(worker.restartTimer);
        worker.restartTimer = null;
      }
    }

    const settings = this.store.getSettings();
    const { inputArgs, forceTranscode } = this.prepareInputArgs(channel, settings);
    const codecArgs = this.buildCodecArgs(channel, settings, forceTranscode);

    const playlistPath = path.join(dir, 'index.m3u8');
    const segmentPattern = path.join(dir, 'seg_%05d.ts');

    const args = [
      '-hide_banner',
      '-loglevel', 'warning',
      '-stats',
      ...inputArgs,
      ...codecArgs,
      '-f', 'hls',
      '-hls_time', String(settings.hlsSegmentDuration),
      '-hls_list_size', String(settings.hlsListSize),
      '-hls_delete_threshold', '2',
      '-hls_flags', 'delete_segments+append_list+independent_segments+temp_file',
      '-hls_segment_filename', segmentPattern,
      playlistPath,
    ];

    const proc = spawn(settings.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    worker.proc = proc;
    worker.startedAt = Date.now();

    proc.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      this.parseFfmpegStats(worker!, text);
    });

    proc.on('error', (err) => {
      worker!.state = 'error';
      worker!.lastError = `Failed to spawn ffmpeg: ${err.message}`;
      worker!.proc = null;
    });

    proc.on('exit', (code, signal) => {
      worker!.proc = null;
      if (worker!.stopping) {
        worker!.state = 'standby';
        return;
      }

      worker!.state = 'error';
      worker!.lastError = worker!.lastError || `FFmpeg exited (code=${code}, signal=${signal})`;

      // Auto-restart if channel is still alwaysOn or has recent viewers
      const latestChannel = this.store.getChannel(channel.id);
      const hasRecentDemand = Date.now() - worker!.lastAccessAt < settings.idleTimeoutSeconds * 1000;
      if (latestChannel?.enabled && (latestChannel.alwaysOn || hasRecentDemand)) {
        const backoffMs = Math.min(30000, 2000 * Math.pow(2, worker!.restartAttempts));
        worker!.restartAttempts += 1;
        worker!.restartTimer = setTimeout(() => {
          const chNow = this.store.getChannel(channel.id);
          if (chNow?.enabled && !worker!.stopping) {
            this.ensureHlsWorker(chNow);
          }
        }, backoffMs);
        worker!.restartTimer.unref();
      }
    });

    return worker;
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
    const codecArgs = this.buildCodecArgs(channel, settings, forceTranscode);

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
   * Probes a channel source URL with ffprobe to inspect video/audio codecs and recommend remux vs transcode.
   */
  async probeChannel(channel: Channel): Promise<ProbeResult> {
    const settings = this.store.getSettings();
    const srcType = this.detectSourceType(channel);

    if (srcType === 'testsrc') {
      return {
        reachable: true,
        videoCodec: 'rawvideo (SMPTE Bars)',
        audioCodec: 'pcm_f32le (440Hz Tone)',
        width: 1280,
        height: 720,
        fieldOrder: 'progressive',
        isInterlaced: false,
        bitrateKbps: 3500,
        recommendedProfile: 'transcode-h264',
        recommendationReason: 'Built-in test pattern automatically encodes to H.264/AAC for all TV players.',
      };
    }

    let url = channel.sourceUrl.trim();
    if ((srcType === 'udp' || srcType === 'rtp') && settings.multicastInterface && !url.includes('localaddr=')) {
      url += (url.includes('?') ? '&' : '?') + `localaddr=${settings.multicastInterface}`;
    }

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
            recommendedProfile: 'remux',
            recommendationReason: 'Could not reach stream within 10 seconds. Verify VLAN/IGMP multicast routing and source URL.',
            rawError: (stderr || err.message || '').trim().slice(0, 300),
          });
          return;
        }

        try {
          const parsed = JSON.parse(stdout) as {
            streams?: Array<{
              codec_type?: string;
              codec_name?: string;
              width?: number;
              height?: number;
              field_order?: string;
              bit_rate?: string;
            }>;
            format?: { bit_rate?: string };
          };

          const streams = parsed.streams || [];
          const video = streams.find((s) => s.codec_type === 'video');
          const audio = streams.find((s) => s.codec_type === 'audio');

          const videoCodec = video?.codec_name || null;
          const audioCodec = audio?.codec_name || null;
          const fieldOrder = video?.field_order || null;
          const isInterlaced = Boolean(fieldOrder && fieldOrder !== 'progressive' && fieldOrder !== 'unknown');
          const rawBitrate = Number(parsed.format?.bit_rate || video?.bit_rate || 0);
          const bitrateKbps = rawBitrate > 0 ? Math.round(rawBitrate / 1000) : null;

          const videoOkForRemux = videoCodec === 'h264';
          const audioOkForRemux = !audioCodec || audioCodec === 'aac' || audioCodec === 'mp3';

          let recommendedProfile: TranscodeProfile = 'remux';
          let recommendationReason = 'H.264/AAC detected — Remux (stream copy) works natively on Apple TV, Roku, Android TV, and browsers with minimal CPU.';

          if (!videoOkForRemux || !audioOkForRemux) {
            recommendedProfile = 'transcode-h264';
            const reasons: string[] = [];
            if (!videoOkForRemux) reasons.push(`video is ${videoCodec || 'unknown'} (not H.264)`);
            if (!audioOkForRemux) reasons.push(`audio is ${audioCodec} (not AAC)`);
            recommendationReason = `Detected ${reasons.join(' and ')} — use H.264/AAC Transcode for Apple TV, Roku, and Smart TV compatibility.${isInterlaced ? ' Enable Deinterlace (yadif).' : ''}`;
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
