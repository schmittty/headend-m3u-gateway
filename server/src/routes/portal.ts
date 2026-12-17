import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { Router, type Request, type Response } from 'express';
import type { ConfigStore } from '../store.js';
import type { AuthStore } from '../authStore.js';
import type { StreamManager } from '../streamManager.js';
import type { VodAdaManager } from '../vodAdaManager.js';
import { convertSrtToWebVtt } from '../vodAdaManager.js';
import {
  listJellyfinVodItems,
  listJellyfinVodLibraries,
  normalizeJellyfinUrl,
} from '../jellyfinClient.js';
import { resolveBaseUrl } from './playlist.js';
import type { PortalChannel, PortalVodItem, PortalVodLibrary, StreamState } from '../types.js';

function combineState(hls: StreamState, ts: StreamState): StreamState {
  if (hls === 'error' || ts === 'error') return 'error';
  if (hls === 'live' || ts === 'live') return 'live';
  if (hls === 'starting' || ts === 'starting') return 'starting';
  return 'standby';
}

function guessVideoContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.mp4' || ext === '.m4v') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mkv') return 'video/x-matroska';
  if (ext === '.mov') return 'video/quicktime';
  if (ext === '.ts') return 'video/mp2t';
  return 'application/octet-stream';
}

export function createPortalRouter(
  store: ConfigStore,
  authStore: AuthStore,
  streams: StreamManager,
  vodAda: VodAdaManager
): Router {
  const router = Router();

  function requirePortalEnabled(_req: Request, res: Response, next: () => void): void {
    const settings = store.getSettings();
    if (settings.portalEnabled === false) {
      res.status(404).json({ error: 'Public viewer portal (/watch) is disabled by administrator.' });
      return;
    }
    next();
  }

  router.use(requirePortalEnabled);

  // Public portal configuration & branding (no secrets exposed)
  router.get('/config', async (req, res) => {
    const branding = store.getBranding();
    const jf = authStore.getJellyfinConfigPublic();
    const jfKey = authStore.getJellyfinApiKey();
    const jellyfinConnected = Boolean(jf.enabled && jf.serverUrl && jfKey);
    const localVodDir = vodAda.getConfiguredDir();
    const localVodConfigured = Boolean(localVodDir && fs.existsSync(localVodDir));
    const baseUrl = resolveBaseUrl(req, store);

    res.json({
      portalEnabled: true,
      branding,
      baseUrl,
      jellyfinConnected,
      jellyfinPublicUrl: jf.publicUrl || '',
      localVodConfigured,
      vodAvailable: jellyfinConnected || localVodConfigured,
      endpoints: {
        hlsPlaylistUrl: `${baseUrl}/playlist.m3u?format=hls`,
        tsPlaylistUrl: `${baseUrl}/playlist.m3u?format=ts`,
        epgUrl: `${baseUrl}/epg.xml`,
        hdhrUrl: `${baseUrl}/hdhr`,
      },
    });
  });

  // Public Live TV lineup (sanitized: never exposes internal multicast source URLs or notes)
  router.get('/live', (_req, res) => {
    const channels = store.listChannels().filter((c) => c.enabled);
    const statuses = streams.getAllStatuses();

    const list: PortalChannel[] = channels.map((ch) => {
      const st = statuses[ch.id];
      const state = combineState(st?.hlsState ?? 'standby', st?.tsState ?? 'standby');
      return {
        id: ch.id,
        number: ch.number,
        name: ch.name,
        group: ch.group || 'General',
        logoUrl: ch.logoUrl,
        hlsUrl: `/streams/${encodeURIComponent(ch.id)}/index.m3u8`,
        tsUrl: `/streams/${encodeURIComponent(ch.id)}/live.ts`,
        preserveCaptions: ch.preserveCaptions,
        extractWebVttCaptions: ch.extractWebVttCaptions,
        preserveAudioDescription: ch.preserveAudioDescription,
        captionLanguage: ch.captionLanguage || 'en',
        state,
        viewers: st?.totalViewers ?? 0,
        webvttCaptionsActive: Boolean(st?.webvttCaptionsActive),
      };
    });

    res.json({ channels: list });
  });

  // Unified VOD Libraries (Jellyfin + Local VOD directory)
  router.get('/vod/libraries', async (_req, res) => {
    const libraries: PortalVodLibrary[] = [];
    const warnings: string[] = [];

    const jf = authStore.getJellyfinConfigPublic();
    const jfKey = authStore.getJellyfinApiKey();
    if (jf.enabled && jf.serverUrl && jfKey) {
      try {
        const resJf = await listJellyfinVodLibraries(
          jf.serverUrl,
          jfKey,
          jf.userId,
          jf.includedLibraries
        );
        libraries.push(...resJf.libraries);
      } catch (err) {
        warnings.push(
          `Jellyfin unavailable: ${err instanceof Error ? err.message : 'connection error'}`
        );
      }
    }

    // Add local VOD folders when Jellyfin is not connected (or if local assets exist independently)
    const localVodDir = vodAda.getConfiguredDir();
    if (localVodDir && fs.existsSync(localVodDir) && libraries.length === 0) {
      const audit = await vodAda.scanLibrary();
      const counts = new Map<string, number>();
      for (const asset of audit.assets) {
        counts.set(asset.library, (counts.get(asset.library) || 0) + 1);
      }
      for (const [libName, count] of Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
        libraries.push({
          id: `local:${libName}`,
          name: libName,
          source: 'local',
          collectionType: 'videos',
          itemCount: count,
        });
      }
    }

    res.json({ libraries, warnings });
  });

  // Unified VOD Items (Jellyfin or Local VOD)
  router.get('/vod/items', async (req, res) => {
    const libraryId = typeof req.query.libraryId === 'string' ? req.query.libraryId.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const items: PortalVodItem[] = [];
    const warnings: string[] = [];

    const jf = authStore.getJellyfinConfigPublic();
    const jfKey = authStore.getJellyfinApiKey();
    const useJellyfin = Boolean(jf.enabled && jf.serverUrl && jfKey && !libraryId.startsWith('local:'));

    if (useJellyfin) {
      try {
        const { userId, libraries } = await listJellyfinVodLibraries(
          jf.serverUrl,
          jfKey,
          jf.userId,
          jf.includedLibraries
        );
        const libMap = new Map(libraries.map((l) => [l.id, l.name]));
        const jfItems = await listJellyfinVodItems(jf.serverUrl, jfKey, userId, libMap, {
          libraryId: libraryId || undefined,
          search: search || undefined,
          limit: 60,
        });
        items.push(...jfItems);
      } catch (err) {
        warnings.push(
          `Jellyfin unavailable: ${err instanceof Error ? err.message : 'connection error'}`
        );
      }
    }

    // Serve local VOD assets if Jellyfin isn't enabled or a local: library was selected
    if (!useJellyfin || libraryId.startsWith('local:')) {
      const localVodDir = vodAda.getConfiguredDir();
      if (localVodDir && fs.existsSync(localVodDir)) {
        const audit = await vodAda.scanLibrary();
        const targetLib = libraryId.startsWith('local:') ? libraryId.slice(6) : '';
        const q = search.toLowerCase();

        for (const asset of audit.assets) {
          if (targetLib && asset.library !== targetLib) continue;
          if (q && !asset.title.toLowerCase().includes(q) && !asset.library.toLowerCase().includes(q)) continue;

          const captions = asset.subtitles
            .filter((s) => s.source === 'sidecar' && s.fileName)
            .map((s) => ({
              label: s.label,
              language: s.language,
              url: `/api/portal/vod/local/subtitles/${encodeURIComponent(asset.id)}/${encodeURIComponent(s.fileName!)}`,
              isSdh: s.isSdh,
            }));

          const audioTracks = asset.audioTracks.map((a) => ({
            index: a.audioIndex,
            label: a.title,
            language: a.language,
            isAudioDescription: a.isAudioDescription,
          }));

          items.push({
            id: `local:${asset.id}`,
            source: 'local',
            libraryId: `local:${asset.library}`,
            libraryName: asset.library,
            title: asset.title,
            overview: asset.adaNotes,
            date: asset.modifiedAt,
            durationSeconds: asset.durationSeconds,
            thumbnailUrl: null,
            streamUrl: `/api/portal/vod/local/stream/${encodeURIComponent(asset.id)}`,
            streamType: 'mp4',
            captions,
            audioTracks,
            hasCaptions: captions.length > 0 || asset.hasEmbeddedSubtitles || asset.hasClosedCaptions,
            hasAudioDescription: asset.hasAudioDescription,
          });
        }
      }
    }

    res.json({ items, warnings });
  });

  // Local VOD video streaming with HTTP Range support
  router.get('/vod/local/stream/:assetId', (req, res) => {
    const asset = vodAda.resolveAssetById(String(req.params.assetId));
    if (!asset) {
      res.status(404).send('VOD asset not found');
      return;
    }

    const stat = fs.statSync(asset.fullPath);
    const total = stat.size;
    const contentType = guessVideoContentType(asset.fullPath);
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(asset.fullPath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(asset.fullPath).pipe(res);
  });

  // Local VOD WebVTT subtitle serving (converts .srt -> WebVTT on the fly)
  router.get('/vod/local/subtitles/:assetId/:fileName', (req, res) => {
    const sidecar = vodAda.resolveSidecarPath(String(req.params.assetId), String(req.params.fileName));
    if (!sidecar) {
      res.status(404).send('Caption file not found');
      return;
    }

    const raw = fs.readFileSync(sidecar.fullPath, 'utf-8');
    const vtt = sidecar.format === 'srt' ? convertSrtToWebVtt(raw) : raw;
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.send(vtt);
  });

  // Helper to get active Jellyfin credentials
  function getActiveJellyfin(): { baseUrl: string; apiKey: string } | null {
    const jf = authStore.getJellyfinConfigPublic();
    const apiKey = authStore.getJellyfinApiKey();
    if (!jf.enabled || !jf.serverUrl || !apiKey) return null;
    try {
      return { baseUrl: normalizeJellyfinUrl(jf.serverUrl), apiKey };
    } catch {
      return null;
    }
  }

  // Proxy Jellyfin primary artwork (hides API key from browser)
  router.get('/vod/jellyfin/image/:itemId', async (req, res) => {
    const jf = getActiveJellyfin();
    if (!jf) {
      res.status(404).end();
      return;
    }
    const itemId = String(req.params.itemId).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!itemId) {
      res.status(400).end();
      return;
    }

    try {
      const upstream = await fetch(
        `${jf.baseUrl}/Items/${encodeURIComponent(itemId)}/Images/Primary?maxWidth=640&quality=85`,
        { headers: { 'X-Emby-Token': jf.apiKey } }
      );
      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status || 404).end();
        return;
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream).pipe(res);
    } catch {
      res.status(502).end();
    }
  });

  // Proxy Jellyfin WebVTT subtitle track (hides API key from browser)
  router.get('/vod/jellyfin/subtitles/:itemId/:mediaSourceId/:index.vtt', async (req, res) => {
    const jf = getActiveJellyfin();
    if (!jf) {
      res.status(404).send('Jellyfin integration is not configured');
      return;
    }
    const itemId = String(req.params.itemId).replace(/[^a-zA-Z0-9_-]/g, '');
    const mediaSourceId = String(req.params.mediaSourceId).replace(/[^a-zA-Z0-9_-]/g, '');
    const index = parseInt(String(req.params.index), 10);
    if (!itemId || !mediaSourceId || !Number.isFinite(index) || index < 0) {
      res.status(400).send('Invalid subtitle reference');
      return;
    }

    try {
      const url = `${jf.baseUrl}/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${index}/0/Stream.vtt`;
      const upstream = await fetch(url, { headers: { 'X-Emby-Token': jf.apiKey } });
      if (!upstream.ok) {
        res.status(upstream.status).send('Subtitle unavailable');
        return;
      }
      const text = await upstream.text();
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(text);
    } catch {
      res.status(502).send('Unable to fetch Jellyfin captions');
    }
  });

  // Proxy Jellyfin Direct Stream video with HTTP Range support (hides API key from browser)
  router.get('/vod/jellyfin/stream/:itemId', async (req, res) => {
    const jf = getActiveJellyfin();
    if (!jf) {
      res.status(404).send('Jellyfin integration is not configured');
      return;
    }
    const itemId = String(req.params.itemId).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!itemId) {
      res.status(400).send('Invalid item ID');
      return;
    }

    const controller = new AbortController();
    req.on('close', () => controller.abort());

    try {
      const headers: Record<string, string> = { 'X-Emby-Token': jf.apiKey };
      if (req.headers.range) {
        headers.Range = req.headers.range;
      }
      const upstream = await fetch(
        `${jf.baseUrl}/Videos/${encodeURIComponent(itemId)}/stream?Static=true`,
        { headers, signal: controller.signal }
      );
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send('Unable to stream VOD asset from Jellyfin');
        return;
      }

      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!upstream.body) {
        res.end();
        return;
      }
      Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream).pipe(res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).send(err instanceof Error ? err.message : 'Jellyfin stream error');
      }
    }
  });

  return router;
}
