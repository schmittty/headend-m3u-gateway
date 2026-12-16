import path from 'node:path';
import fs from 'node:fs';
import { Router, type Request, type Response } from 'express';
import type { ConfigStore } from '../store.js';
import type { StreamManager } from '../streamManager.js';

function escapeM3uAttr(value: string): string {
  return value.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function resolveBaseUrl(req: Request, store: ConfigStore): string {
  const configured = store.getSettings().publicBaseUrl;
  if (configured) return configured;
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'localhost:8888';
  return `${proto}://${host}`;
}

function getViewerKey(req: Request): string {
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const ua = (req.headers['user-agent'] || '').slice(0, 40);
  return `${ip}|${ua}`;
}

export function createPlaylistRouter(store: ConfigStore, streams: StreamManager): Router {
  const router = Router();

  // Standard M3U / M3U8 playlist for Apple TV, Roku, Android TV, Smart TVs, VLC, Kodi
  const servePlaylist = (req: Request, res: Response) => {
    const baseUrl = resolveBaseUrl(req, store);
    const format = String(req.query.format || 'hls').toLowerCase() === 'ts' ? 'ts' : 'hls';
    const groupFilter = typeof req.query.group === 'string' ? req.query.group.trim().toLowerCase() : '';

    let channels = store.listChannels().filter((c) => c.enabled);
    if (groupFilter) {
      channels = channels.filter((c) => c.group.toLowerCase() === groupFilter);
    }

    const epgUrl = `${baseUrl}/epg.xml`;
    const lines: string[] = [`#EXTM3U url-tvg="${epgUrl}" x-tvg-url="${epgUrl}"`];

    for (const ch of channels) {
      const tvgId = escapeM3uAttr(ch.tvgId || ch.id);
      const tvgName = escapeM3uAttr(ch.name);
      const groupTitle = escapeM3uAttr(ch.group || 'General');
      const logoPart = ch.logoUrl ? ` tvg-logo="${escapeM3uAttr(ch.logoUrl)}"` : '';
      const streamUrl =
        format === 'ts'
          ? `${baseUrl}/streams/${encodeURIComponent(ch.id)}/live.ts`
          : `${baseUrl}/streams/${encodeURIComponent(ch.id)}/index.m3u8`;

      lines.push(
        `#EXTINF:-1 tvg-id="${tvgId}" tvg-name="${tvgName}" tvg-chno="${ch.number}"${logoPart} group-title="${groupTitle}",${ch.name}`
      );
      lines.push(streamUrl);
    }

    res.setHeader('Content-Type', 'audio/x-mpegurl; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="playlist.m3u"');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(lines.join('\n') + '\n');
  };

  router.get('/playlist.m3u', servePlaylist);
  router.get('/playlist.m3u8', servePlaylist);

  // Minimal XMLTV EPG stub listing enabled channels
  router.get('/epg.xml', (_req, res) => {
    const settings = store.getSettings();
    const channels = store.listChannels().filter((c) => c.enabled);
    const lines: string[] = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<tv generator-info-name="${escapeXml(settings.serverName)}">`,
    ];

    for (const ch of channels) {
      const id = escapeXml(ch.tvgId || ch.id);
      lines.push(`  <channel id="${id}">`);
      lines.push(`    <display-name>${escapeXml(ch.name)}</display-name>`);
      lines.push(`    <display-name>${ch.number}</display-name>`);
      if (ch.logoUrl) {
        lines.push(`    <icon src="${escapeXml(ch.logoUrl)}" />`);
      }
      lines.push('  </channel>');
    }

    lines.push('</tv>');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(lines.join('\n') + '\n');
  });

  // Optional HDHomeRun emulation endpoints (for Plex, Jellyfin, Emby, Channels DVR)
  router.get('/hdhr/discover.json', (req, res) => {
    const baseUrl = resolveBaseUrl(req, store);
    const settings = store.getSettings();
    res.json({
      FriendlyName: settings.serverName,
      Manufacturer: 'Headend M3U Gateway',
      ModelNumber: 'HDHR-GW1',
      FirmwareName: 'headend_m3u_gateway',
      FirmwareVersion: '1.0.0',
      DeviceID: '12345678',
      DeviceAuth: 'headend-gateway',
      BaseURL: `${baseUrl}/hdhr`,
      LineupURL: `${baseUrl}/hdhr/lineup.json`,
    });
  });

  router.get('/hdhr/lineup_status.json', (_req, res) => {
    res.json({
      ScanInProgress: 0,
      ScanPossible: 1,
      Source: 'Cable',
      SourceList: ['Cable'],
    });
  });

  router.get('/hdhr/lineup.json', (req, res) => {
    const baseUrl = resolveBaseUrl(req, store);
    const channels = store.listChannels().filter((c) => c.enabled);
    res.json(
      channels.map((ch) => ({
        GuideNumber: String(ch.number),
        GuideName: ch.name,
        URL: `${baseUrl}/streams/${encodeURIComponent(ch.id)}/live.ts`,
      }))
    );
  });

  // HLS master/media playlist for a channel
  router.get('/streams/:id/index.m3u8', async (req, res) => {
    const channel = store.getChannel(req.params.id);
    if (!channel || !channel.enabled) {
      res.status(404).json({ error: 'Channel not found or disabled' });
      return;
    }

    try {
      const playlistPath = await streams.ensureHlsReady(channel, getViewerKey(req));
      const content = fs.readFileSync(playlistPath, 'utf-8');
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.send(content);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to start HLS stream',
      });
    }
  });

  // HLS .ts segments
  router.get('/streams/:id/:segment', (req, res) => {
    const { id, segment } = req.params;
    if (!/^seg_\d+\.ts$/.test(segment)) {
      res.status(400).send('Invalid segment name');
      return;
    }
    const channel = store.getChannel(id);
    if (!channel || !channel.enabled) {
      res.status(404).send('Channel not found');
      return;
    }

    streams.recordHlsAccess(id, getViewerKey(req));
    const segPath = path.join(streams.getHlsDir(id), segment);
    if (!fs.existsSync(segPath)) {
      res.status(404).send('Segment expired or not ready');
      return;
    }

    res.setHeader('Content-Type', 'video/mp2t');
    res.setHeader('Cache-Control', 'public, max-age=10');
    res.sendFile(segPath);
  });

  // HTTP Unicast MPEG-TS stream (lowest latency for TiviMate, Android TV, VLC, Plex)
  router.get('/streams/:id/live.ts', (req, res) => {
    const channel = store.getChannel(req.params.id);
    if (!channel || !channel.enabled) {
      res.status(404).json({ error: 'Channel not found or disabled' });
      return;
    }

    streams.attachTsClient(channel, res);
  });

  return router;
}
