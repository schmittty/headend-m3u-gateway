import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { ConfigStore } from './store.js';
import { AuthStore } from './authStore.js';
import { ActivityLog } from './activityLog.js';
import { StreamManager } from './streamManager.js';
import { TelemetryCollector } from './telemetry.js';
import { VodAdaManager } from './vodAdaManager.js';
import { buildJellyfinBrandingCss } from './jellyfinClient.js';
import { createApiCorsMiddleware, createIptvCorsMiddleware } from './corsMiddleware.js';
import { createSessionResolver } from './authMiddleware.js';
import { createPlaylistRouter, resolveBaseUrl } from './routes/playlist.js';
import { createAuthRouter } from './routes/auth.js';
import { createMetricsRouter } from './routes/metrics.js';
import { createPortalRouter } from './routes/portal.js';
import { createIntegrationsRouter } from './routes/integrations.js';
import { createApiRouter } from './routes/api.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '8888', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '../../data');
const HLS_DIR = process.env.HLS_DIR || '/tmp/headend-hls';

const bootTimeMs = Date.now();
const store = new ConfigStore(DATA_DIR);
const authStore = new AuthStore(DATA_DIR);
const activity = new ActivityLog(DATA_DIR);
const streams = new StreamManager(store, HLS_DIR);
const telemetry = new TelemetryCollector(DATA_DIR, store, streams);
const vodAda = new VodAdaManager(store);

if (authStore.bootstrappedDefaultAdmin) {
  activity.record({
    level: 'warning',
    category: 'system',
    actor: 'system',
    action: 'Default admin initialized',
    detail: 'Created initial local admin account (username: admin). Change the password on first sign-in.',
  });
}

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '6mb' }));

// IPTV-grade CORS for open playback, public branding, and /watch portal API routes
const iptvCors = createIptvCorsMiddleware(store);
app.use(['/playlist.m3u', '/playlist.m3u8', '/epg.xml', '/streams', '/hdhr', '/branding', '/api/portal'], iptvCors);

// Public custom logo asset (displayed on sign-in screen, sidebar, and /watch portal)
app.get('/branding/logo', (_req, res) => {
  const logo = store.getCustomLogoFile();
  if (!logo) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', logo.contentType);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (logo.contentType === 'image/svg+xml') {
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
  }
  res.sendFile(logo.filePath);
});

// Public generated Jellyfin Custom Branding CSS (Web, LG webOS, Samsung Tizen 6+, Desktop)
app.get('/branding/jellyfin-custom.css', (req, res) => {
  const css = buildJellyfinBrandingCss(store.getBranding(), resolveBaseUrl(req, store));
  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(css);
});

// Open LAN playback endpoints: M3U playlists, XMLTV EPG, HLS/MPEG-TS streams, HDHomeRun
app.use(createPlaylistRouter(store, streams));

// Public/LAN Branded WCAG 2.1 AA /watch Portal API (Live TV + Jellyfin/Local VOD)
app.use('/api/portal', createPortalRouter(store, authStore, streams, vodAda));

// Scoped CORS + authenticated session cookie resolver for /api routes
app.use('/api', createApiCorsMiddleware(store));
app.use('/api', createSessionResolver(authStore));

// Authentication, Users/Roles, and Active Directory / LDAP endpoints
app.use('/api', createAuthRouter(authStore, store, activity));

// Executive Dashboard Metrics API, Prometheus exporter, and Zabbix 8.0 template
app.use('/api', createMetricsRouter(store, streams, authStore, activity, telemetry, bootTimeMs, vodAda));

// Jellyfin integration & VOD ADA compliance audit/remediation endpoints
app.use('/api', createIntegrationsRouter(store, authStore, activity, vodAda));

// Protected Admin/Operator/Viewer Gateway API
app.use('/api', createApiRouter(store, streams, authStore, activity, telemetry, bootTimeMs));

// Serve built React frontend in production
const webDistDir = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get('*', (req, res, next) => {
    if (
      req.path.startsWith('/api') ||
      req.path.startsWith('/streams') ||
      req.path.startsWith('/hdhr') ||
      req.path.startsWith('/branding')
    ) {
      return next();
    }
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

const server = app.listen(PORT, HOST, () => {
  console.log(`[headend-m3u-gateway] listening on http://${HOST}:${PORT}`);
  console.log(`[headend-m3u-gateway] Branded Portal: http://localhost:${PORT}/watch`);
  console.log(`[headend-m3u-gateway] M3U (HLS):  http://localhost:${PORT}/playlist.m3u?format=hls`);
  console.log(`[headend-m3u-gateway] M3U (TS):   http://localhost:${PORT}/playlist.m3u?format=ts`);
  console.log(`[headend-m3u-gateway] XMLTV EPG:  http://localhost:${PORT}/epg.xml`);
  if (authStore.bootstrappedDefaultAdmin) {
    console.log('[headend-m3u-gateway] First-run local admin created (username: admin, password: INITIAL_ADMIN_PASSWORD or "admin")');
  }
  activity.record({
    level: 'info',
    category: 'system',
    actor: 'system',
    action: 'Gateway started',
    detail: `Listening on http://${HOST}:${PORT}`,
  });
  streams.bootAlwaysOnChannels();
});

function gracefulShutdown(signal: string) {
  console.log(`\n[headend-m3u-gateway] received ${signal}, stopping FFmpeg workers...`);
  telemetry.shutdown();
  streams.shutdown();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 4000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
