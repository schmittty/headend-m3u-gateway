import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, type NextFunction, type Response } from 'express';
import type { ConfigStore } from '../store.js';
import type { StreamManager } from '../streamManager.js';
import type { AuthStore } from '../authStore.js';
import type { ActivityLog } from '../activityLog.js';
import type { TelemetryCollector } from '../telemetry.js';
import type { VodAdaManager } from '../vodAdaManager.js';
import {
  getClientIp,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../authMiddleware.js';
import type {
  ExecutiveChannelMetric,
  ExecutiveMetricsResponse,
  StreamState,
} from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function extractApiKey(req: AuthenticatedRequest): string | undefined {
  const xApiKey = req.headers['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey.trim()) return xApiKey.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return undefined;
}

function combineChannelState(hlsState: StreamState, tsState: StreamState): {
  state: StreamState;
  stateCode: number;
} {
  if (hlsState === 'error' || tsState === 'error') return { state: 'error', stateCode: 3 };
  if (hlsState === 'live' || tsState === 'live') return { state: 'live', stateCode: 2 };
  if (hlsState === 'starting' || tsState === 'starting') return { state: 'starting', stateCode: 1 };
  return { state: 'standby', stateCode: 0 };
}

function escapePromLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function createMetricsRouter(
  store: ConfigStore,
  streams: StreamManager,
  authStore: AuthStore,
  activity: ActivityLog,
  telemetry: TelemetryCollector,
  bootTimeMs: number,
  vodAda?: VodAdaManager
): Router {
  const router = Router();

  function requireMetricsAccess(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const cfg = authStore.getMetricsApiConfigPublic();
    if (!cfg.enabled) {
      res.status(404).json({ error: 'Executive Metrics API is disabled in System settings.' });
      return;
    }

    // Allow signed-in UI users, valid API key holders, or open LAN access if enabled
    if (req.user) {
      next();
      return;
    }
    const candidateKey = extractApiKey(req);
    if (candidateKey && authStore.verifyMetricsApiKey(candidateKey)) {
      next();
      return;
    }
    if (cfg.allowUnauthenticated) {
      next();
      return;
    }

    res.status(401).json({
      error: 'Unauthorized. Provide a valid X-API-Key or Authorization: Bearer <key> header.',
    });
  }

  async function buildExecutivePayload(): Promise<ExecutiveMetricsResponse> {
    const [toolchain, snap] = await Promise.all([
      streams.checkToolchain(),
      Promise.resolve(telemetry.getSnapshot()),
    ]);

    const settings = store.getSettings();
    const channels = store.listChannels();
    const statuses = streams.getAllStatuses();
    const users = authStore.listUsers();
    const adConfig = authStore.getActiveDirectoryConfigPublic();
    const defaultAdminWarn = authStore.hasDefaultPasswordWarning();

    const alerts: ExecutiveMetricsResponse['service']['alerts'] = [];
    if (!toolchain.ffmpeg) {
      alerts.push({
        id: 'ffmpeg-missing',
        level: 'error',
        title: 'FFmpeg not found on PATH',
        detail: 'Install FFmpeg or check the configured FFmpeg path in System settings.',
      });
    }
    if (!toolchain.ffprobe) {
      alerts.push({
        id: 'ffprobe-missing',
        level: 'warning',
        title: 'FFprobe not found on PATH',
        detail: 'Stream probing requires FFprobe on PATH.',
      });
    }
    if (defaultAdminWarn) {
      alerts.push({
        id: 'default-password',
        level: 'warning',
        title: 'Default administrator password needs updating',
        detail: 'Change the default admin password to secure this gateway.',
      });
    }
    if (adConfig.enabled && (!adConfig.url || !adConfig.baseDn)) {
      alerts.push({
        id: 'ad-incomplete',
        level: 'warning',
        title: 'Active Directory is enabled but incomplete',
        detail: 'Configure the LDAP/LDAPS server URL and Base DN under People -> Active Directory.',
      });
    }

    let enabledChannels = 0;
    let alwaysOnChannels = 0;
    let erroredChannels = 0;

    const channelMetrics: ExecutiveChannelMetric[] = channels.map((ch) => {
      if (ch.enabled) enabledChannels += 1;
      if (ch.alwaysOn) alwaysOnChannels += 1;

      const st = statuses[ch.id];
      const hlsState: StreamState = st?.hlsState ?? 'standby';
      const tsState: StreamState = st?.tsState ?? 'standby';
      const { state, stateCode } = combineChannelState(hlsState, tsState);

      if (state === 'error') {
        erroredChannels += 1;
        alerts.push({
          id: `ch-err-${ch.id}`,
          level: 'error',
          title: `Channel ${ch.number} (${ch.name}) stream error`,
          detail: st?.lastError || 'FFmpeg worker exited unexpectedly.',
        });
      }

      const viewers = st?.totalViewers ?? 0;
      const bitrateKbps = st?.bitrateKbps ?? 0;
      const perViewerKbps =
        bitrateKbps > 0
          ? bitrateKbps
          : state === 'live'
            ? ch.profile === 'transcode-720p'
              ? 3500
              : ch.profile === 'transcode-h264'
                ? 5000
                : 6000
            : 0;
      const bandwidthMbps = viewers > 0 ? round2((perViewerKbps * viewers) / 1000) : 0;

      return {
        id: ch.id,
        number: ch.number,
        name: ch.name,
        group: ch.group || 'General',
        profile: ch.profile,
        enabled: ch.enabled ? 1 : 0,
        alwaysOn: ch.alwaysOn ? 1 : 0,
        preserveCaptions: ch.preserveCaptions ? 1 : 0,
        preserveAudioDescription: ch.preserveAudioDescription ? 1 : 0,
        state,
        stateCode,
        hlsState,
        tsState,
        viewers,
        hlsViewers: st?.hlsViewers ?? 0,
        tsViewers: st?.tsViewers ?? 0,
        bitrateKbps,
        bandwidthMbps,
        fps: st?.fps ?? 0,
        lastError: st?.lastError || '',
      };
    });

    const captionsPassthroughChannels = channels.filter((c) => c.enabled && c.preserveCaptions).length;
    const audioDescriptionPassthroughChannels = channels.filter(
      (c) => c.enabled && c.preserveAudioDescription
    ).length;
    const adaConfiguredChannels = channels.filter(
      (c) => c.enabled && c.preserveCaptions && c.preserveAudioDescription
    ).length;
    const adaCoveragePercent =
      enabledChannels > 0 ? round1((adaConfiguredChannels / enabledChannels) * 100) : 100;

    const errorsCount = alerts.filter((a) => a.level === 'error').length;
    const warningsCount = alerts.filter((a) => a.level === 'warning').length;

    let status: 'healthy' | 'degraded' | 'critical' = 'healthy';
    let statusCode = 0;
    if (!toolchain.ffmpeg || (enabledChannels > 0 && erroredChannels === enabledChannels)) {
      status = 'critical';
      statusCode = 2;
    } else if (errorsCount > 0 || warningsCount > 0) {
      status = 'degraded';
      statusCode = 1;
    }

    const channelAvailabilityPercent =
      enabledChannels > 0 ? round1(((enabledChannels - erroredChannels) / enabledChannels) * 100) : 100;

    // 24h & 30d executive roll-ups
    const peakViewers24h = Math.max(0, ...snap.hourly24h.map((h) => h.peakViewers), snap.current.watchingNow);
    const peakBandwidth24hMbps = round1(
      Math.max(0, ...snap.hourly24h.map((h) => h.peakBandwidthMbps), snap.current.bandwidthMbps)
    );
    const avgViewers24h =
      snap.hourly24h.length > 0
        ? round1(snap.hourly24h.reduce((sum, h) => sum + h.avgViewers, 0) / snap.hourly24h.length)
        : 0;
    const dataSent24hMb = snap.hourly24h.reduce((sum, h) => sum + h.dataSentMb, 0);

    const viewerHours30d = round1(snap.daily30d.reduce((sum, d) => sum + d.viewerHours, 0));
    const dataSent30dMb = snap.daily30d.reduce((sum, d) => sum + d.dataSentMb, 0);
    const peakViewers30d = Math.max(0, ...snap.daily30d.map((d) => d.peakViewers), snap.current.watchingNow);

    // 24h auth security summary
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
    const recentAuth = activity.list({ category: 'auth', limit: 500 }).filter((e) => {
      const ts = Date.parse(e.timestamp);
      return Number.isFinite(ts) && ts >= cutoff24h;
    });
    const failedLogins24h = recentAuth.filter((e) => e.action === 'Sign-in failed').length;
    const signIns24h = recentAuth.filter((e) => e.action === 'Signed in').length;

    const gpu = snap.host.gpu;

    const webvttEnabledChannels = channels.filter(
      (c) => c.enabled && c.preserveCaptions && c.extractWebVttCaptions
    ).length;
    const vodSummary = vodAda?.getLastSummary();

    return {
      schemaVersion: '1.0',
      generatedAt: new Date().toISOString(),
      service: {
        name: settings.serverName,
        status,
        statusCode,
        ok: 1,
        uptimeSeconds: Math.floor((Date.now() - bootTimeMs) / 1000),
        nodeVersion: process.version,
        ffmpegReady: toolchain.ffmpeg ? 1 : 0,
        ffprobeReady: toolchain.ffprobe ? 1 : 0,
        ffmpegVersion: toolchain.ffmpegVersion || '',
        warningsCount,
        errorsCount,
        alerts,
      },
      executive: {
        watchingNow: snap.current.watchingNow,
        bandwidthNowMbps: snap.current.bandwidthMbps,
        activeChannels: snap.current.activeChannels,
        enabledChannels,
        totalChannels: snap.current.totalChannels,
        alwaysOnChannels,
        erroredChannels,
        channelAvailabilityPercent,
        activeWorkers: snap.host.activeWorkers,
        viewerHoursToday: snap.current.viewerHoursToday,
        peakViewersToday: snap.current.peakViewersToday,
        dataSentTodayMb: snap.current.dataSentTodayMb,
        dataSentTodayGb: round2(snap.current.dataSentTodayMb / 1024),
        peakViewers24h,
        peakBandwidth24hMbps,
        avgViewers24h,
        dataSent24hGb: round2(dataSent24hMb / 1024),
        viewerHours30d,
        dataSent30dGb: round2(dataSent30dMb / 1024),
        peakViewers30d,
      },
      accessibility: {
        captionsPassthroughChannels,
        audioDescriptionPassthroughChannels,
        adaConfiguredChannels,
        adaCoveragePercent,
        webvttEnabledChannels,
        ...(vodSummary
          ? {
              vodTotalAssets: vodSummary.totalAssets,
              vodCompliantAssets: vodSummary.compliantCount,
              vodAdaCoveragePercent: vodSummary.adaCoveragePercent,
            }
          : {}),
      },
      host: {
        cpuCores: snap.host.cpuCores,
        cpuPercent: snap.host.cpuPercent,
        memoryUsedGb: snap.host.memoryUsedGb,
        memoryTotalGb: snap.host.memoryTotalGb,
        memoryPercent: snap.host.memoryPercent,
        activeWorkers: snap.host.activeWorkers,
        gpuAvailable: gpu ? 1 : 0,
        gpuName: gpu?.name ?? '',
        gpuTempC: gpu?.tempC ?? 0,
        gpuUtilizationPercent: gpu?.utilizationPercent ?? 0,
        gpuMemoryPercent: gpu?.memoryPercent ?? 0,
      },
      security: {
        totalUsers: users.length,
        localUsers: users.filter((u) => u.source === 'local').length,
        adUsers: users.filter((u) => u.source === 'ad').length,
        adEnabled: adConfig.enabled ? 1 : 0,
        defaultAdminPasswordWarning: defaultAdminWarn ? 1 : 0,
        failedLogins24h,
        signIns24h,
      },
      channels: channelMetrics,
      series: {
        hourly24h: snap.hourly24h,
        daily30d: snap.daily30d,
      },
    };
  }

  // Executive Dashboard & Zabbix 8.0 JSON Metrics API
  router.get('/metrics/executive', requireMetricsAccess, async (_req, res) => {
    const payload = await buildExecutivePayload();
    res.setHeader('Cache-Control', 'no-store');
    res.json(payload);
  });

  // Prometheus text exposition endpoint (optional companion to JSON API)
  router.get('/metrics/prometheus', requireMetricsAccess, async (_req, res) => {
    const m = await buildExecutivePayload();
    const lines: string[] = [
      '# HELP headend_up Whether Headend M3U Gateway is responding (1=up)',
      '# TYPE headend_up gauge',
      `headend_up ${m.service.ok}`,
      '# HELP headend_service_status Overall service health (0=healthy, 1=degraded, 2=critical)',
      '# TYPE headend_service_status gauge',
      `headend_service_status ${m.service.statusCode}`,
      '# HELP headend_uptime_seconds Gateway process uptime in seconds',
      '# TYPE headend_uptime_seconds counter',
      `headend_uptime_seconds ${m.service.uptimeSeconds}`,
      '# HELP headend_ffmpeg_ready Whether FFmpeg binary is available (1=ready, 0=missing)',
      '# TYPE headend_ffmpeg_ready gauge',
      `headend_ffmpeg_ready ${m.service.ffmpegReady}`,
      '# HELP headend_ffprobe_ready Whether FFprobe binary is available (1=ready, 0=missing)',
      '# TYPE headend_ffprobe_ready gauge',
      `headend_ffprobe_ready ${m.service.ffprobeReady}`,
      '# HELP headend_viewers_current Current concurrent viewers across all channels',
      '# TYPE headend_viewers_current gauge',
      `headend_viewers_current ${m.executive.watchingNow}`,
      '# HELP headend_bandwidth_mbps Current estimated egress bandwidth in Mbps',
      '# TYPE headend_bandwidth_mbps gauge',
      `headend_bandwidth_mbps ${m.executive.bandwidthNowMbps}`,
      '# HELP headend_channels_active Currently live channels',
      '# TYPE headend_channels_active gauge',
      `headend_channels_active ${m.executive.activeChannels}`,
      '# HELP headend_channels_total Total configured channels',
      '# TYPE headend_channels_total gauge',
      `headend_channels_total ${m.executive.totalChannels}`,
      '# HELP headend_channels_errored Channels currently in error state',
      '# TYPE headend_channels_errored gauge',
      `headend_channels_errored ${m.executive.erroredChannels}`,
      '# HELP headend_channel_availability_percent Percentage of enabled channels not in error',
      '# TYPE headend_channel_availability_percent gauge',
      `headend_channel_availability_percent ${m.executive.channelAvailabilityPercent}`,
      '# HELP headend_workers_active Active FFmpeg worker processes',
      '# TYPE headend_workers_active gauge',
      `headend_workers_active ${m.executive.activeWorkers}`,
      '# HELP headend_viewer_hours_today Viewer-hours accumulated today',
      '# TYPE headend_viewer_hours_today gauge',
      `headend_viewer_hours_today ${m.executive.viewerHoursToday}`,
      '# HELP headend_viewer_hours_30d Viewer-hours accumulated over the last 30 days',
      '# TYPE headend_viewer_hours_30d gauge',
      `headend_viewer_hours_30d ${m.executive.viewerHours30d}`,
      '# HELP headend_data_sent_today_gb Estimated gigabytes transmitted today',
      '# TYPE headend_data_sent_today_gb gauge',
      `headend_data_sent_today_gb ${m.executive.dataSentTodayGb}`,
      '# HELP headend_data_sent_30d_gb Estimated gigabytes transmitted over the last 30 days',
      '# TYPE headend_data_sent_30d_gb gauge',
      `headend_data_sent_30d_gb ${m.executive.dataSent30dGb}`,
      '# HELP headend_host_cpu_percent Host CPU utilization percentage',
      '# TYPE headend_host_cpu_percent gauge',
      `headend_host_cpu_percent ${m.host.cpuPercent}`,
      '# HELP headend_host_memory_percent Host memory utilization percentage',
      '# TYPE headend_host_memory_percent gauge',
      `headend_host_memory_percent ${m.host.memoryPercent}`,
      '# HELP headend_security_failed_logins_24h Failed sign-in attempts in the last 24 hours',
      '# TYPE headend_security_failed_logins_24h gauge',
      `headend_security_failed_logins_24h ${m.security.failedLogins24h}`,
      '# HELP headend_ada_coverage_percent Percentage of enabled channels with both Captions and Audio Description passthrough enabled',
      '# TYPE headend_ada_coverage_percent gauge',
      `headend_ada_coverage_percent ${m.accessibility.adaCoveragePercent}`,
      '# HELP headend_channel_state Per-channel runtime state (0=standby, 1=starting, 2=live, 3=error)',
      '# TYPE headend_channel_state gauge',
    ];

    for (const ch of m.channels) {
      const labels = `channel_id="${escapePromLabel(ch.id)}",number="${ch.number}",name="${escapePromLabel(ch.name)}",group="${escapePromLabel(ch.group)}"`;
      lines.push(`headend_channel_state{${labels}} ${ch.stateCode}`);
    }

    lines.push('# HELP headend_channel_viewers Per-channel concurrent viewers');
    lines.push('# TYPE headend_channel_viewers gauge');
    for (const ch of m.channels) {
      const labels = `channel_id="${escapePromLabel(ch.id)}",number="${ch.number}",name="${escapePromLabel(ch.name)}",group="${escapePromLabel(ch.group)}"`;
      lines.push(`headend_channel_viewers{${labels}} ${ch.viewers}`);
    }

    lines.push('# HELP headend_channel_bitrate_kbps Per-channel stream bitrate in kbps');
    lines.push('# TYPE headend_channel_bitrate_kbps gauge');
    for (const ch of m.channels) {
      const labels = `channel_id="${escapePromLabel(ch.id)}",number="${ch.number}",name="${escapePromLabel(ch.name)}",group="${escapePromLabel(ch.group)}"`;
      lines.push(`headend_channel_bitrate_kbps{${labels}} ${ch.bitrateKbps}`);
    }

    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(lines.join('\n') + '\n');
  });

  // Downloadable Zabbix 8.0 YAML template for signed-in users
  router.get('/metrics/zabbix-template.yaml', requireAuth, (_req, res) => {
    const candidates = [
      path.resolve(__dirname, '../../../monitoring/zabbix/template_headend_m3u_gateway_zbx8.yaml'),
      path.resolve(process.cwd(), 'monitoring/zabbix/template_headend_m3u_gateway_zbx8.yaml'),
    ];
    const found = candidates.find((p) => fs.existsSync(p));
    if (!found) {
      res.status(404).json({ error: 'Zabbix 8.0 template file not found on server.' });
      return;
    }
    res.setHeader('Content-Type', 'application/x-yaml; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="template_headend_m3u_gateway_zbx8.yaml"');
    res.sendFile(found);
  });

  // Admin: Manage Executive Metrics API settings & read-only API key
  router.get('/metrics/config', requireRole('admin'), (_req, res) => {
    res.json(authStore.getMetricsApiConfigPublic());
  });

  router.put('/metrics/config', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const updated = authStore.updateMetricsApiConfig({
      enabled: req.body?.enabled,
      allowUnauthenticated: req.body?.allowUnauthenticated,
    });
    activity.record({
      level: 'info',
      category: 'system',
      actor: req.user!.username,
      action: 'Metrics API settings updated',
      detail: `enabled=${updated.enabled}, allowUnauthenticated=${updated.allowUnauthenticated}`,
      ip: getClientIp(req),
    });
    res.json(updated);
  });

  router.post('/metrics/key/rotate', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const result = authStore.rotateMetricsApiKey();
    activity.record({
      level: 'info',
      category: 'system',
      actor: req.user!.username,
      action: 'Metrics API key rotated',
      detail: `Generated new read-only metrics API key (${result.config.apiKeyPrefix})`,
      ip: getClientIp(req),
    });
    res.json(result);
  });

  router.delete('/metrics/key', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const config = authStore.revokeMetricsApiKey();
    activity.record({
      level: 'warning',
      category: 'system',
      actor: req.user!.username,
      action: 'Metrics API key revoked',
      detail: 'Revoked stored read-only metrics API key',
      ip: getClientIp(req),
    });
    res.json({ config });
  });

  return router;
}
