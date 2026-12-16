import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ConfigStore } from './store.js';

function parseOriginList(raw: string): string[] {
  return (raw || '')
    .split(/[,\r\n]+/)
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function isOriginInList(origin: string, list: string[]): boolean {
  const norm = origin.trim().replace(/\/+$/, '').toLowerCase();
  return list.some((allowed) => allowed.toLowerCase() === norm);
}

function isSameOrigin(req: Request, origin: string): boolean {
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host');
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function appendVary(res: Response, value: string): void {
  const cur = res.getHeader('Vary');
  if (!cur) {
    res.setHeader('Vary', value);
    return;
  }
  const existing = String(cur)
    .split(',')
    .map((s) => s.trim().toLowerCase());
  if (!existing.includes(value.toLowerCase())) {
    res.setHeader('Vary', `${cur}, ${value}`);
  }
}

/**
 * Full IPTV-grade CORS middleware for open playback & branding endpoints:
 * /playlist.m3u, /playlist.m3u8, /epg.xml, /streams/*, /hdhr/*, /branding/*
 *
 * - Supports wildcard (*) for LG webOS, Samsung Tizen, BrightSign, file://, sandboxed iframes, and web players
 * - Supports optional explicit origin allowlist configured in System settings
 * - Exposes Range / Content-Length / Content-Range / Accept-Ranges / Date headers required by hls.js, Video.js, and Shaka
 * - Supports Chrome/Edge Private Network Access (Access-Control-Allow-Private-Network: true)
 * - Caches preflight for 24h to eliminate per-segment OPTIONS overhead
 */
export function createIptvCorsMiddleware(store: ConfigStore): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const settings = store.getSettings();
    if (!settings.iptvCorsEnabled) {
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    const origin = req.headers.origin;
    const configured = (settings.iptvCorsOrigins || '*').trim();

    if (configured === '*' || configured === '') {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (origin) {
      const allowed = parseOriginList(configured);
      if (isOriginInList(origin, allowed) || isSameOrigin(req, origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        appendVary(res, 'Origin');
      }
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Range, Origin, Accept, Content-Type, If-None-Match, If-Modified-Since, Cache-Control'
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Length, Content-Range, Accept-Ranges, Content-Type, Date, ETag'
    );
    res.setHeader('Access-Control-Max-Age', '86400');

    if (
      settings.iptvCorsAllowPrivateNetwork &&
      (req.headers['access-control-request-private-network'] === 'true' || req.method === 'OPTIONS')
    ) {
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

/**
 * CORS middleware for /api/* routes:
 * - Read-only Executive Metrics endpoints (/api/metrics/executive, /api/metrics/prometheus) allow header-key
 *   cross-origin access (* when apiCorsOrigins is empty, or configured allowlist) so Power BI / Grafana / portals work cleanly.
 * - Authenticated session routes (/api/auth/*, /api/channels/*, /api/users/*, /api/settings*) restrict
 *   credentialed CORS to same-origin, configured apiCorsOrigins, or localhost Vite dev server in non-production.
 */
export function createApiCorsMiddleware(store: ConfigStore): RequestHandler {
  const isDev = process.env.NODE_ENV !== 'production';

  return (req: Request, res: Response, next: NextFunction) => {
    const settings = store.getSettings();
    const origin = req.headers.origin;
    const isMetricsReadEndpoint =
      req.path === '/metrics/executive' || req.path === '/metrics/prometheus';

    const allowList = parseOriginList(settings.apiCorsOrigins || '');
    if (isDev) {
      allowList.push('http://localhost:5173', 'http://127.0.0.1:5173');
    }

    if (isMetricsReadEndpoint) {
      if (allowList.length === 0 || (allowList.length === 2 && isDev && (!origin || !isOriginInList(origin, allowList)))) {
        res.setHeader('Access-Control-Allow-Origin', '*');
      } else if (origin && (isOriginInList(origin, allowList) || isSameOrigin(req, origin))) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        appendVary(res, 'Origin');
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'X-API-Key, Authorization, Content-Type, Accept, Origin');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Type, Date');
      res.setHeader('Access-Control-Max-Age', '86400');

      if (
        settings.iptvCorsAllowPrivateNetwork &&
        (req.headers['access-control-request-private-network'] === 'true' || req.method === 'OPTIONS')
      ) {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
      }

      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    // Standard admin/console API routes (cookie-authenticated)
    if (origin && (isSameOrigin(req, origin) || isOriginInList(origin, allowList))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      appendVary(res, 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Origin, X-API-Key, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
      if (
        settings.iptvCorsAllowPrivateNetwork &&
        req.headers['access-control-request-private-network'] === 'true'
      ) {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}
