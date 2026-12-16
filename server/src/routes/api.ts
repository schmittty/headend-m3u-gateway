import { Router } from 'express';
import type { ConfigStore } from '../store.js';
import type { StreamManager } from '../streamManager.js';
import { parseBulkImport } from '../parsers.js';
import { resolveBaseUrl } from './playlist.js';
import type { ImportChannelInput } from '../types.js';

export function createApiRouter(store: ConfigStore, streams: StreamManager, bootTimeMs: number): Router {
  const router = Router();

  router.get('/health', async (req, res) => {
    const toolchain = await streams.checkToolchain();
    const statuses = Object.values(streams.getAllStatuses());
    const activeStreams = statuses.filter((s) => s.hlsState === 'live' || s.tsState === 'live').length;
    const totalViewers = statuses.reduce((acc, s) => acc + s.totalViewers, 0);

    res.json({
      ok: true,
      uptimeSeconds: Math.floor((Date.now() - bootTimeMs) / 1000),
      baseUrl: resolveBaseUrl(req, store),
      toolchain,
      channelCount: store.listChannels().length,
      activeStreams,
      totalViewers,
    });
  });

  router.get('/settings', (_req, res) => {
    res.json(store.getSettings());
  });

  router.put('/settings', (req, res) => {
    const updated = store.updateSettings(req.body || {});
    res.json(updated);
  });

  router.get('/channels', (_req, res) => {
    const channels = store.listChannels();
    const statuses = streams.getAllStatuses();
    res.json({ channels, statuses });
  });

  router.get('/status', (_req, res) => {
    res.json(streams.getAllStatuses());
  });

  router.post('/channels', (req, res) => {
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
      notes: body.notes,
    });

    if (created.enabled && created.alwaysOn) {
      streams.ensureHlsWorker(created);
    }

    res.status(201).json(created);
  });

  router.put('/channels/:id', (req, res) => {
    const existing = store.getChannel(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }

    const updated = store.updateChannel(req.params.id, req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }

    // Restart worker if stream-affecting properties changed
    const streamChanged =
      existing.sourceUrl !== updated.sourceUrl ||
      existing.sourceType !== updated.sourceType ||
      existing.profile !== updated.profile ||
      existing.deinterlace !== updated.deinterlace ||
      !updated.enabled;

    if (streamChanged) {
      streams.stopChannel(updated.id);
    }

    if (updated.enabled && updated.alwaysOn) {
      streams.ensureHlsWorker(updated);
    }

    res.json(updated);
  });

  router.delete('/channels/:id', (req, res) => {
    streams.stopChannel(req.params.id);
    const deleted = store.deleteChannel(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    res.json({ deleted: true });
  });

  router.post('/channels/:id/start', (req, res) => {
    const ch = store.getChannel(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    streams.ensureHlsWorker(ch);
    res.json(streams.getChannelStatus(ch.id));
  });

  router.post('/channels/:id/stop', (req, res) => {
    const ch = store.getChannel(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    streams.stopChannel(ch.id);
    res.json(streams.getChannelStatus(ch.id));
  });

  router.post('/channels/:id/probe', async (req, res) => {
    const ch = store.getChannel(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    const result = await streams.probeChannel(ch);
    res.json(result);
  });

  router.post('/channels/import/preview', (req, res) => {
    const raw = typeof req.body?.text === 'string' ? req.body.text : '';
    const parsed = parseBulkImport(raw);
    res.json({ count: parsed.length, channels: parsed });
  });

  router.post('/channels/import', (req, res) => {
    const raw = typeof req.body?.text === 'string' ? req.body.text : '';
    const items: ImportChannelInput[] = Array.isArray(req.body?.channels)
      ? req.body.channels
      : parseBulkImport(raw);

    if (items.length === 0) {
      res.status(400).json({ error: 'No valid channels found in import payload' });
      return;
    }

    const created = store.bulkCreate(items);
    res.status(201).json({ imported: created.length, channels: created });
  });

  // Convenience endpoint to add a built-in SMPTE Color Bars test channel
  router.post('/channels/add-test-pattern', (_req, res) => {
    const created = store.createChannel({
      name: 'Headend Test Pattern (SMPTE)',
      group: 'Diagnostics',
      sourceUrl: 'testsrc://smptebars',
      sourceType: 'testsrc',
      profile: 'transcode-h264',
      alwaysOn: false,
      enabled: true,
      notes: 'Built-in 720p SMPTE color bars + 440Hz tone for testing Apple TV, Roku, and Android TV players.',
    });
    res.status(201).json(created);
  });

  return router;
}
