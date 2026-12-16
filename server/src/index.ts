import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { ConfigStore } from './store.js';
import { StreamManager } from './streamManager.js';
import { createPlaylistRouter } from './routes/playlist.js';
import { createApiRouter } from './routes/api.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '8888', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '../../data');
const HLS_DIR = process.env.HLS_DIR || '/tmp/headend-hls';

const bootTimeMs = Date.now();
const store = new ConfigStore(DATA_DIR);
const streams = new StreamManager(store, HLS_DIR);

const app = express();
app.set('trust proxy', true);
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Streaming, M3U playlists, XMLTV EPG, and HDHomeRun endpoints
app.use(createPlaylistRouter(store, streams));

// Admin REST API
app.use('/api', createApiRouter(store, streams, bootTimeMs));

// Serve built React frontend in production
const webDistDir = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/streams') || req.path.startsWith('/hdhr')) {
      return next();
    }
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

const server = app.listen(PORT, HOST, () => {
  console.log(`[headend-m3u-gateway] listening on http://${HOST}:${PORT}`);
  console.log(`[headend-m3u-gateway] M3U (HLS):  http://localhost:${PORT}/playlist.m3u?format=hls`);
  console.log(`[headend-m3u-gateway] M3U (TS):   http://localhost:${PORT}/playlist.m3u?format=ts`);
  console.log(`[headend-m3u-gateway] XMLTV EPG:  http://localhost:${PORT}/epg.xml`);
  streams.bootAlwaysOnChannels();
});

function gracefulShutdown(signal: string) {
  console.log(`\n[headend-m3u-gateway] received ${signal}, stopping FFmpeg workers...`);
  streams.shutdown();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 4000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
