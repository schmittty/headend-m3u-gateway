import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import type { ConfigStore } from './store.js';
import type { StreamManager } from './streamManager.js';
import type {
  DailyMetricPoint,
  HostLoadInfo,
  HourlyMetricPoint,
  TelemetrySnapshot,
} from './types.js';

interface HourlyBucket {
  samples: number;
  viewerSum: number;
  peakViewers: number;
  bandwidthSumMbps: number;
  peakBandwidthMbps: number;
  dataSentMb: number;
}

interface DailyBucket {
  viewerSeconds: number;
  peakViewers: number;
  dataSentMb: number;
}

interface MetricsFile {
  version: number;
  hourly: Record<string, HourlyBucket>;
  daily: Record<string, DailyBucket>;
}

const SAMPLE_INTERVAL_MS = 15_000;

function formatHourKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const h = String(date.getUTCHours()).padStart(2, '0');
  return `${y}-${m}-${d}T${h}`;
}

function formatDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatHourLabel(date: Date): string {
  const h = date.getHours();
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${suffix}`;
}

function formatDateLabel(date: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

function snapshotCpuTimes(): { idle: number; total: number } {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle;
  }
  return { idle, total };
}

export class TelemetryCollector {
  private readonly filePath: string;
  private readonly store: ConfigStore;
  private readonly streams: StreamManager;
  private data: MetricsFile;
  private prevCpu = snapshotCpuTimes();
  private lastCpuPercent = 0;
  private lastSampleMs = Date.now();
  private hasNvidiaSmi: boolean | null = null;
  private lastGpu: HostLoadInfo['gpu'] = null;
  private timer: NodeJS.Timeout;
  private persistCounter = 0;

  constructor(dataDir: string, store: ConfigStore, streams: StreamManager) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'metrics.json');
    this.store = store;
    this.streams = streams;
    this.data = this.load();

    this.sampleNow();
    this.timer = setInterval(() => this.sampleNow(), SAMPLE_INTERVAL_MS);
    this.timer.unref();
  }

  private load(): MetricsFile {
    if (!fs.existsSync(this.filePath)) {
      return { version: 1, hourly: {}, daily: {} };
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<MetricsFile>;
      return {
        version: 1,
        hourly: parsed.hourly && typeof parsed.hourly === 'object' ? parsed.hourly : {},
        daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
      };
    } catch {
      return { version: 1, hourly: {}, daily: {} };
    }
  }

  private persist(): void {
    try {
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf-8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      // non-fatal
    }
  }

  private pruneOldBuckets(now: Date): void {
    const cutoffHour = new Date(now.getTime() - 48 * 3600 * 1000);
    const cutoffHourKey = formatHourKey(cutoffHour);
    for (const k of Object.keys(this.data.hourly)) {
      if (k < cutoffHourKey) delete this.data.hourly[k];
    }

    const cutoffDay = new Date(now.getTime() - 45 * 24 * 3600 * 1000);
    const cutoffDayKey = formatDateKey(cutoffDay);
    for (const k of Object.keys(this.data.daily)) {
      if (k < cutoffDayKey) delete this.data.daily[k];
    }
  }

  private computeLiveStats(): {
    watchingNow: number;
    activeChannels: number;
    totalChannels: number;
    activeWorkers: number;
    bandwidthMbps: number;
  } {
    const channels = this.store.listChannels();
    const statuses = this.streams.getAllStatuses();
    let watchingNow = 0;
    let activeChannels = 0;
    let activeWorkers = 0;
    let bandwidthKbps = 0;

    for (const ch of channels) {
      const st = statuses[ch.id];
      if (!st) continue;
      const isHlsLive = st.hlsState === 'live' || st.hlsState === 'starting';
      const isTsLive = st.tsState === 'live' || st.tsState === 'starting';
      if (isHlsLive) activeWorkers += 1;
      if (isTsLive) activeWorkers += 1;
      if (st.hlsState === 'live' || st.tsState === 'live') activeChannels += 1;

      watchingNow += st.totalViewers;
      if (st.totalViewers > 0) {
        const perViewerKbps =
          st.bitrateKbps && st.bitrateKbps > 0
            ? st.bitrateKbps
            : ch.profile === 'transcode-720p'
              ? 3500
              : ch.profile === 'transcode-h264'
                ? 5000
                : 6000;
        bandwidthKbps += perViewerKbps * st.totalViewers;
      }
    }

    return {
      watchingNow,
      activeChannels,
      totalChannels: channels.length,
      activeWorkers,
      bandwidthMbps: Math.round((bandwidthKbps / 1000) * 10) / 10,
    };
  }

  private probeGpuIfAvailable(): void {
    if (this.hasNvidiaSmi === false) return;
    execFile(
      'nvidia-smi',
      [
        '--query-gpu=name,temperature.gpu,utilization.gpu,utilization.encoder,memory.used,memory.total',
        '--format=csv,noheader,nounits',
      ],
      { timeout: 1500 },
      (err, stdout) => {
        if (err) {
          this.hasNvidiaSmi = false;
          this.lastGpu = null;
          return;
        }
        this.hasNvidiaSmi = true;
        const line = stdout.trim().split(/\r?\n/)[0];
        if (!line) return;
        const parts = line.split(',').map((p) => p.trim());
        if (parts.length < 6) return;
        const memUsedMb = parseFloat(parts[4]) || 0;
        const memTotalMb = parseFloat(parts[5]) || 1;
        this.lastGpu = {
          name: parts[0],
          tempC: Number.isFinite(parseFloat(parts[1])) ? Math.round(parseFloat(parts[1])) : null,
          utilizationPercent: Math.round(parseFloat(parts[2]) || 0),
          encoderPercent: Number.isFinite(parseFloat(parts[3])) ? Math.round(parseFloat(parts[3])) : null,
          encoderSessions: null,
          memoryUsedGb: Math.round((memUsedMb / 1024) * 10) / 10,
          memoryTotalGb: Math.round((memTotalMb / 1024) * 10) / 10,
          memoryPercent: Math.round((memUsedMb / memTotalMb) * 100),
        };
      }
    );
  }

  sampleNow(): void {
    const now = new Date();
    const nowMs = now.getTime();
    const elapsedSec = Math.max(1, Math.min(60, (nowMs - this.lastSampleMs) / 1000));
    this.lastSampleMs = nowMs;

    // CPU percent delta
    const curCpu = snapshotCpuTimes();
    const totalDelta = curCpu.total - this.prevCpu.total;
    const idleDelta = curCpu.idle - this.prevCpu.idle;
    if (totalDelta > 0) {
      this.lastCpuPercent = Math.max(0, Math.min(100, Math.round(((totalDelta - idleDelta) / totalDelta) * 100)));
    }
    this.prevCpu = curCpu;

    this.probeGpuIfAvailable();

    const live = this.computeLiveStats();
    const dataDeltaMb = (live.bandwidthMbps * elapsedSec) / 8;

    const hourKey = formatHourKey(now);
    const hBucket =
      this.data.hourly[hourKey] ||
      (this.data.hourly[hourKey] = {
        samples: 0,
        viewerSum: 0,
        peakViewers: 0,
        bandwidthSumMbps: 0,
        peakBandwidthMbps: 0,
        dataSentMb: 0,
      });
    hBucket.samples += 1;
    hBucket.viewerSum += live.watchingNow;
    hBucket.peakViewers = Math.max(hBucket.peakViewers, live.watchingNow);
    hBucket.bandwidthSumMbps += live.bandwidthMbps;
    hBucket.peakBandwidthMbps = Math.max(hBucket.peakBandwidthMbps, live.bandwidthMbps);
    hBucket.dataSentMb += dataDeltaMb;

    const dateKey = formatDateKey(now);
    const dBucket =
      this.data.daily[dateKey] ||
      (this.data.daily[dateKey] = {
        viewerSeconds: 0,
        peakViewers: 0,
        dataSentMb: 0,
      });
    dBucket.viewerSeconds += live.watchingNow * elapsedSec;
    dBucket.peakViewers = Math.max(dBucket.peakViewers, live.watchingNow);
    dBucket.dataSentMb += dataDeltaMb;

    this.persistCounter += 1;
    if (this.persistCounter >= 4) {
      this.persistCounter = 0;
      this.pruneOldBuckets(now);
      this.persist();
    }
  }

  getSnapshot(): TelemetrySnapshot {
    const now = new Date();
    const live = this.computeLiveStats();

    const totalMemBytes = os.totalmem();
    const freeMemBytes = os.freemem();
    const usedMemBytes = Math.max(0, totalMemBytes - freeMemBytes);
    const memoryTotalGb = Math.round((totalMemBytes / 1024 ** 3) * 10) / 10;
    const memoryUsedGb = Math.round((usedMemBytes / 1024 ** 3) * 10) / 10;
    const memoryPercent = totalMemBytes > 0 ? Math.round((usedMemBytes / totalMemBytes) * 100) : 0;

    // Build 24 hourly points ending at current hour
    const hourly24h: HourlyMetricPoint[] = [];
    const currentHourStart = new Date(now);
    currentHourStart.setUTCMinutes(0, 0, 0);
    for (let i = 23; i >= 0; i--) {
      const dt = new Date(currentHourStart.getTime() - i * 3600 * 1000);
      const key = formatHourKey(dt);
      const b = this.data.hourly[key];
      const samples = b?.samples || 0;
      hourly24h.push({
        hourKey: key,
        label: formatHourLabel(dt),
        avgViewers: samples > 0 ? Math.round((b.viewerSum / samples) * 10) / 10 : 0,
        peakViewers: b?.peakViewers ?? 0,
        peakBandwidthMbps: Math.round((b?.peakBandwidthMbps ?? 0) * 10) / 10,
        avgBandwidthMbps: samples > 0 ? Math.round((b.bandwidthSumMbps / samples) * 10) / 10 : 0,
        dataSentMb: Math.round((b?.dataSentMb ?? 0) * 10) / 10,
      });
    }

    // Build 30 daily points ending today
    const daily30d: DailyMetricPoint[] = [];
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    for (let i = 29; i >= 0; i--) {
      const dt = new Date(todayUtc.getTime() - i * 24 * 3600 * 1000);
      const key = formatDateKey(dt);
      const b = this.data.daily[key];
      daily30d.push({
        dateKey: key,
        label: formatDateLabel(dt),
        viewerHours: Math.round(((b?.viewerSeconds ?? 0) / 3600) * 10) / 10,
        peakViewers: b?.peakViewers ?? 0,
        dataSentMb: Math.round((b?.dataSentMb ?? 0) * 10) / 10,
      });
    }

    const todayBucket = this.data.daily[formatDateKey(now)];
    return {
      sampledAt: now.toISOString(),
      host: {
        cpuCores: os.cpus().length,
        cpuPercent: this.lastCpuPercent,
        memoryUsedGb,
        memoryTotalGb,
        memoryPercent,
        activeWorkers: live.activeWorkers,
        gpu: this.lastGpu,
      },
      current: {
        watchingNow: live.watchingNow,
        activeChannels: live.activeChannels,
        totalChannels: live.totalChannels,
        bandwidthMbps: live.bandwidthMbps,
        viewerHoursToday: Math.round(((todayBucket?.viewerSeconds ?? 0) / 3600) * 10) / 10,
        peakViewersToday: Math.max(todayBucket?.peakViewers ?? 0, live.watchingNow),
        dataSentTodayMb: Math.round((todayBucket?.dataSentMb ?? 0) * 10) / 10,
      },
      hourly24h,
      daily30d,
    };
  }

  shutdown(): void {
    clearInterval(this.timer);
    this.persist();
  }
}
