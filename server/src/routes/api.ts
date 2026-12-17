import { Router } from 'express';
import type { ConfigStore } from '../store.js';
import type { StreamManager } from '../streamManager.js';
import type { AuthStore } from '../authStore.js';
import type { ActivityLog } from '../activityLog.js';
import type { TelemetryCollector } from '../telemetry.js';
import { parseBulkImport } from '../parsers.js';
import { scanHdhrDevice } from '../hdhrImport.js';
import { resolveBaseUrl } from './playlist.js';
import {
  getClientIp,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../authMiddleware.js';
import type { ActivityCategory, ActivityLevel, ImportChannelInput } from '../types.js';

export function createApiRouter(
  store: ConfigStore,
  streams: StreamManager,
  authStore: AuthStore,
  activity: ActivityLog,
  telemetry: TelemetryCollector,
  bootTimeMs: number
): Router {
  const router = Router();

  // All gateway API routes require an authenticated session
  router.use(requireAuth);

  router.get('/health', async (req, res) => {
    const toolchain = await streams.checkToolchain();
    const statuses = Object.values(streams.getAllStatuses());
    const activeStreams = statuses.filter((s) => s.hlsState === 'live' || s.tsState === 'live').length;
    const totalViewers = statuses.reduce((acc, s) => acc + s.totalViewers, 0);
    const adConfig = authStore.getActiveDirectoryConfigPublic();

    const warnings: Array<{ id: string; level: 'warning' | 'error'; title: string; detail: string }> = [];
    if (!toolchain.ffmpeg) {
      warnings.push({
        id: 'ffmpeg-missing',
        level: 'error',
        title: 'FFmpeg not found on PATH',
        detail: 'Install FFmpeg or check the configured FFmpeg path in System settings.',
      });
    }
    if (authStore.hasDefaultPasswordWarning()) {
      warnings.push({
        id: 'default-password',
        level: 'warning',
        title: 'Default administrator password needs updating',
        detail: 'Change the default admin password to secure this gateway.',
      });
    }
    if (adConfig.enabled && (!adConfig.url || !adConfig.baseDn)) {
      warnings.push({
        id: 'ad-incomplete',
        level: 'warning',
        title: 'Active Directory is enabled but incomplete',
        detail: 'Configure the LDAP/LDAPS server URL and Base DN under People → Active Directory.',
      });
    }
    for (const ch of store.listChannels()) {
      const st = streams.getChannelStatus(ch.id);
      if (st.hlsState === 'error' || st.tsState === 'error') {
        warnings.push({
          id: `ch-err-${ch.id}`,
          level: 'error',
          title: `Channel ${ch.number} (${ch.name}) reported a stream error`,
          detail: st.lastError || 'FFmpeg worker exited unexpectedly.',
        });
      }
    }

    res.json({
      ok: true,
      uptimeSeconds: Math.floor((Date.now() - bootTimeMs) / 1000),
      nodeVersion: process.version,
      baseUrl: resolveBaseUrl(req, store),
      toolchain,
      channelCount: store.listChannels().length,
      activeStreams,
      totalViewers,
      warnings,
    });
  });

  router.get('/telemetry', (_req, res) => {
    res.json(telemetry.getSnapshot());
  });

  router.get('/activity', (req, res) => {
    const level = typeof req.query.level === 'string' && ['info', 'warning', 'error'].includes(req.query.level)
      ? (req.query.level as ActivityLevel)
      : undefined;
    const category =
      typeof req.query.category === 'string' &&
      ['auth', 'channel', 'stream', 'user', 'system'].includes(req.query.category)
        ? (req.query.category as ActivityCategory)
        : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 150;
    res.json({
      entries: activity.list({
        level,
        category,
        search,
        limit: Number.isFinite(limit) ? limit : 150,
      }),
    });
  });

  router.get('/settings', (_req, res) => {
    res.json(store.getSettings());
  });

  router.put('/settings', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const updated = store.updateSettings(req.body || {});
    activity.record({
      level: 'info',
      category: 'system',
      actor: req.user!.username,
      action: 'System settings updated',
      detail: `Updated gateway configuration (${updated.serverName})`,
      ip: getClientIp(req),
    });
    res.json(updated);
  });

  router.post('/settings/logo', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    try {
      const branding = store.saveCustomLogo(dataUrl);
      activity.record({
        level: 'info',
        category: 'system',
        actor: req.user!.username,
        action: 'Custom logo uploaded',
        detail: 'Updated application brand logo',
        ip: getClientIp(req),
      });
      res.json({ branding });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save logo' });
    }
  });

  router.delete('/settings/logo', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const branding = store.deleteCustomLogo();
    activity.record({
      level: 'info',
      category: 'system',
      actor: req.user!.username,
      action: 'Custom logo reset',
      detail: 'Restored default application brand logo',
      ip: getClientIp(req),
    });
    res.json({ branding });
  });

  router.get('/channels', (_req, res) => {
    const channels = store.listChannels();
    const statuses = streams.getAllStatuses();
    res.json({ channels, statuses });
  });

  router.get('/status', (_req, res) => {
    res.json(streams.getAllStatuses());
  });

  router.post('/channels', requireRole('admin', 'operator'), (req: AuthenticatedRequest, res) => {
    const body = req.body as Partial<ImportChannelInput>;
    if (!body?.name?.trim() || !body?.sourceUrl?.trim()) {
      res.status(400).json({ error: 'Channel name and sourceUrl are required' });
      return;
    }

    const created = store.createChannel({
      number: body.number,
      name: body.name,
      group: body.group,
      logoUrl: body.logoUrl,
      tvgId: body.tvgId,
      sourceUrl: body.sourceUrl,
      sourceType: body.sourceType,
      profile: body.profile,
      deinterlace: body.deinterlace,
      alwaysOn: body.alwaysOn,
      enabled: body.enabled,
      preserveCaptions: body.preserveCaptions,
      extractWebVttCaptions: body.extractWebVttCaptions,
      preserveAudioDescription: body.preserveAudioDescription,
      audioDescriptionTrackIndex: body.audioDescriptionTrackIndex,
      captionLanguage: body.captionLanguage,
      notes: body.notes,
    });

    if (created.enabled && created.alwaysOn) {
      streams.ensureHlsWorker(created);
    }

    activity.record({
      level: 'info',
      category: 'channel',
      actor: req.user!.username,
      action: 'Channel created',
      detail: `CH ${created.number} "${created.name}" (${created.profile})`,
      ip: getClientIp(req),
    });

    res.status(201).json(created);
  });

  router.put('/channels/:id', requireRole('admin', 'operator'), (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const existing = store.getChannel(id);
    if (!existing) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }

    const updated = store.updateChannel(id, req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }

    // Restart worker if stream-affecting or ADA properties changed
    const streamChanged =
      existing.sourceUrl !== updated.sourceUrl ||
      existing.sourceType !== updated.sourceType ||
      existing.profile !== updated.profile ||
      existing.deinterlace !== updated.deinterlace ||
      existing.preserveCaptions !== updated.preserveCaptions ||
      existing.extractWebVttCaptions !== updated.extractWebVttCaptions ||
      existing.preserveAudioDescription !== updated.preserveAudioDescription ||
      existing.audioDescriptionTrackIndex !== updated.audioDescriptionTrackIndex ||
      existing.captionLanguage !== updated.captionLanguage ||
      !updated.enabled;

    if (streamChanged) {
      streams.stopChannel(updated.id);
    }

    if (updated.enabled && updated.alwaysOn) {
      streams.ensureHlsWorker(updated);
    }

    activity.record({
      level: 'info',
      category: 'channel',
      actor: req.user!.username,
      action: 'Channel updated',
      detail: `CH ${updated.number} "${updated.name}"`,
      ip: getClientIp(req),
    });

    res.json(updated);
  });

  router.delete('/channels/:id', requireRole('admin', 'operator'), (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const existing = store.getChannel(id);
    streams.stopChannel(id);
    const deleted = store.deleteChannel(id);
    if (!deleted) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    activity.record({
      level: 'warning',
      category: 'channel',
      actor: req.user!.username,
      action: 'Channel deleted',
      detail: existing ? `CH ${existing.number} "${existing.name}"` : id,
      ip: getClientIp(req),
    });
    res.json({ deleted: true });
  });

  router.post('/channels/:id/start', requireRole('admin', 'operator'), (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const ch = store.getChannel(id);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    streams.ensureHlsWorker(ch);
    activity.record({
      level: 'info',
      category: 'stream',
      actor: req.user!.username,
      action: 'Stream started',
      detail: `Started HLS worker for CH ${ch.number} "${ch.name}"`,
      ip: getClientIp(req),
    });
    res.json(streams.getChannelStatus(ch.id));
  });

  router.post('/channels/:id/stop', requireRole('admin', 'operator'), (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const ch = store.getChannel(id);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    streams.stopChannel(ch.id);
    activity.record({
      level: 'info',
      category: 'stream',
      actor: req.user!.username,
      action: 'Stream stopped',
      detail: `Stopped workers for CH ${ch.number} "${ch.name}"`,
      ip: getClientIp(req),
    });
    res.json(streams.getChannelStatus(ch.id));
  });

  router.post('/channels/:id/probe', requireRole('admin', 'operator'), async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const ch = store.getChannel(id);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    const result = await streams.probeChannel(ch);
    activity.record({
      level: result.reachable ? 'info' : 'warning',
      category: 'stream',
      actor: req.user!.username,
      action: 'Stream probed',
      detail: result.reachable
        ? `CH ${ch.number} "${ch.name}": ${result.videoCodec || 'unknown'}/${result.audioCodec || 'unknown'} → ${result.recommendedProfile}`
        : `CH ${ch.number} "${ch.name}" unreachable (${result.rawError || 'probe failed'})`,
      ip: getClientIp(req),
    });
    res.json(result);
  });

  router.post('/channels/import/preview', requireRole('admin', 'operator'), (req, res) => {
    const raw = typeof req.body?.text === 'string' ? req.body.text : '';
    const parsed = parseBulkImport(raw);
    res.json({ count: parsed.length, channels: parsed });
  });

  router.post('/channels/import', requireRole('admin', 'operator'), (req: AuthenticatedRequest, res) => {
    const raw = typeof req.body?.text === 'string' ? req.body.text : '';
    const items: ImportChannelInput[] = Array.isArray(req.body?.channels)
      ? req.body.channels
      : parseBulkImport(raw);

    if (items.length === 0) {
      res.status(400).json({ error: 'No valid channels found in import payload' });
      return;
    }

    const created = store.bulkCreate(items);
    activity.record({
      level: 'info',
      category: 'channel',
      actor: req.user!.username,
      action: 'Bulk channel import',
      detail: `Imported ${created.length} channel${created.length === 1 ? '' : 's'}`,
      ip: getClientIp(req),
    });
    res.status(201).json({ imported: created.length, channels: created });
  });

  // Phase 1: HDHomeRun OTA / Cable tuner discovery & one-click lineup import
  router.post('/channels/hdhr/scan', requireRole('admin', 'operator'), async (req: AuthenticatedRequest, res) => {
    const host = typeof req.body?.host === 'string' ? req.body.host : '';
    try {
      const scan = await scanHdhrDevice(host, store.listChannels());
      activity.record({
        level: 'info',
        category: 'channel',
        actor: req.user!.username,
        action: 'HDHomeRun tuner scanned',
        detail: `${scan.device.friendlyName} (${scan.device.modelNumber}) at ${scan.device.host}: ${scan.totalCount} channels found`,
        ip: getClientIp(req),
      });
      res.json(scan);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to scan HDHomeRun device',
      });
    }
  });

  router.post('/channels/hdhr/import', requireRole('admin', 'operator'), (req: AuthenticatedRequest, res) => {
    const rawChannels = Array.isArray(req.body?.channels) ? req.body.channels : [];
    const deviceLabel = typeof req.body?.deviceName === 'string' ? req.body.deviceName.trim() : 'HDHomeRun';
    const skipDuplicates = req.body?.skipDuplicates !== false;

    if (rawChannels.length === 0) {
      res.status(400).json({ error: 'Select at least one HDHomeRun channel to import.' });
      return;
    }

    const existingUrls = new Set(store.listChannels().map((c) => c.sourceUrl.trim().toLowerCase()));
    const inputs: ImportChannelInput[] = [];
    let skipped = 0;

    for (const item of rawChannels) {
      const url = typeof item?.sourceUrl === 'string' ? item.sourceUrl.trim() : typeof item?.url === 'string' ? item.url.trim() : '';
      const name = typeof item?.name === 'string' ? item.name.trim() : typeof item?.guideName === 'string' ? item.guideName.trim() : '';
      if (!url || !name) continue;
      if (skipDuplicates && existingUrls.has(url.toLowerCase())) {
        skipped += 1;
        continue;
      }
      existingUrls.add(url.toLowerCase());
      inputs.push({
        number: Number.isFinite(Number(item.number)) ? Number(item.number) : undefined,
        name,
        group: typeof item.group === 'string' && item.group.trim() ? item.group.trim() : 'OTA (HDHomeRun)',
        tvgId: typeof item.tvgId === 'string' ? item.tvgId.trim() : typeof item.guideNumber === 'string' ? item.guideNumber.trim() : '',
        sourceUrl: url,
        sourceType: 'http',
        profile: item.profile === 'remux' || item.profile === 'transcode-720p' ? item.profile : 'transcode-h264',
        deinterlace: item.deinterlace !== undefined ? Boolean(item.deinterlace) : true,
        alwaysOn: Boolean(item.alwaysOn),
        enabled: true,
        preserveCaptions: item.preserveCaptions !== false,
        extractWebVttCaptions: item.extractWebVttCaptions !== false,
        preserveAudioDescription: item.preserveAudioDescription !== false,
        captionLanguage: typeof item.captionLanguage === 'string' ? item.captionLanguage : 'en',
        notes:
          typeof item.notes === 'string' && item.notes.trim()
            ? item.notes.trim()
            : `Imported from ${deviceLabel}${item.guideNumber ? ` (OTA ${item.guideNumber})` : ''}`,
      });
    }

    if (inputs.length === 0) {
      res.status(400).json({
        error: skipped > 0 ? 'All selected HDHomeRun channels are already imported.' : 'No valid channels to import.',
      });
      return;
    }

    const created = store.bulkCreate(inputs);
    activity.record({
      level: 'info',
      category: 'channel',
      actor: req.user!.username,
      action: 'HDHomeRun channels imported',
      detail: `Imported ${created.length} OTA channel${created.length === 1 ? '' : 's'} from ${deviceLabel}${skipped > 0 ? ` (${skipped} duplicates skipped)` : ''}`,
      ip: getClientIp(req),
    });

    res.status(201).json({ imported: created.length, skipped, channels: created });
  });

  // Convenience endpoint to add a built-in SMPTE Color Bars test channel
  router.post('/channels/add-test-pattern', requireRole('admin', 'operator'), (req: AuthenticatedRequest, res) => {
    const created = store.createChannel({
      name: 'Headend Test Pattern (SMPTE)',
      group: 'Diagnostics',
      sourceUrl: 'testsrc://smptebars',
      sourceType: 'testsrc',
      profile: 'transcode-h264',
      alwaysOn: false,
      enabled: true,
      preserveCaptions: true,
      extractWebVttCaptions: true,
      preserveAudioDescription: true,
      notes: 'Built-in 720p SMPTE color bars + dual-track ADA audio (440Hz Main / 660Hz AD) + live WebVTT test captions.',
    });
    activity.record({
      level: 'info',
      category: 'channel',
      actor: req.user!.username,
      action: 'Test pattern added',
      detail: `Created CH ${created.number} "${created.name}"`,
      ip: getClientIp(req),
    });
    res.status(201).json(created);
  });

  return router;
}
