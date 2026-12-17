import { Router } from 'express';
import type { ConfigStore } from '../store.js';
import type { AuthStore } from '../authStore.js';
import type { ActivityLog } from '../activityLog.js';
import type { VodAdaManager } from '../vodAdaManager.js';
import { buildJellyfinBrandingCss, testJellyfinConnection } from '../jellyfinClient.js';
import { resolveBaseUrl } from './playlist.js';
import {
  getClientIp,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../authMiddleware.js';

export function createIntegrationsRouter(
  store: ConfigStore,
  authStore: AuthStore,
  activity: ActivityLog,
  vodAda: VodAdaManager
): Router {
  const router = Router();
  router.use(requireAuth);

  // --- Jellyfin Integration (Admin) ---

  router.get('/integrations/jellyfin', requireRole('admin'), (req, res) => {
    const config = authStore.getJellyfinConfigPublic();
    const baseUrl = resolveBaseUrl(req, store);
    const css = buildJellyfinBrandingCss(store.getBranding(), baseUrl);
    res.json({
      config,
      brandingCss: css,
      brandingCssUrl: `${baseUrl}/branding/jellyfin-custom.css`,
    });
  });

  router.put('/integrations/jellyfin', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const body = req.body || {};
    const updated = authStore.updateJellyfinConfig({
      enabled: body.enabled,
      serverUrl: body.serverUrl,
      publicUrl: body.publicUrl,
      userId: body.userId,
      includedLibraries: body.includedLibraries,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      clearApiKey: Boolean(body.clearApiKey),
    });

    activity.record({
      level: 'info',
      category: 'system',
      actor: req.user!.username,
      action: 'Jellyfin integration updated',
      detail: updated.enabled
        ? `Connected to ${updated.serverUrl || '(no URL)'}`
        : 'Jellyfin integration disabled',
      ip: getClientIp(req),
    });

    res.json({ config: updated });
  });

  router.post('/integrations/jellyfin/test', requireRole('admin'), async (req: AuthenticatedRequest, res) => {
    const body = req.body || {};
    const stored = authStore.getJellyfinConfigPublic();
    const serverUrl = typeof body.serverUrl === 'string' ? body.serverUrl : stored.serverUrl;
    const apiKey =
      typeof body.apiKey === 'string' && body.apiKey.trim().length > 0
        ? body.apiKey.trim()
        : authStore.getJellyfinApiKey();
    const userId = typeof body.userId === 'string' ? body.userId : stored.userId;

    const result = await testJellyfinConnection(serverUrl, apiKey, userId);

    activity.record({
      level: result.ok ? 'info' : 'warning',
      category: 'system',
      actor: req.user!.username,
      action: 'Jellyfin connection tested',
      detail: result.ok
        ? `Connected to ${result.serverName} v${result.version} (${result.libraries?.length ?? 0} VOD libraries)`
        : `Jellyfin test failed: ${result.error || 'unreachable'}`,
      ip: getClientIp(req),
    });

    res.json(result);
  });

  // --- VOD ADA Compliance Audit & Remediation ---

  router.get('/vod/audit', async (_req, res) => {
    try {
      const summary = await vodAda.scanLibrary();
      res.json(summary);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to scan VOD directory',
      });
    }
  });

  router.post('/vod/extract-captions', requireRole('admin', 'operator'), async (req: AuthenticatedRequest, res) => {
    const assetId = typeof req.body?.assetId === 'string' ? req.body.assetId : '';
    const language = typeof req.body?.language === 'string' ? req.body.language : 'en';
    if (!assetId) {
      res.status(400).json({ error: 'assetId is required' });
      return;
    }

    try {
      const result = await vodAda.extractCaptionsToWebVtt(assetId, language);
      activity.record({
        level: 'info',
        category: 'system',
        actor: req.user!.username,
        action: 'VOD WebVTT captions extracted',
        detail: `Generated ${result.outputFileName} (${result.method}, ${result.bytes} bytes)`,
        ip: getClientIp(req),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to extract WebVTT captions',
      });
    }
  });

  router.post('/vod/upload-captions', requireRole('admin', 'operator'), (req: AuthenticatedRequest, res) => {
    const assetId = typeof req.body?.assetId === 'string' ? req.body.assetId : '';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const language = typeof req.body?.language === 'string' ? req.body.language : 'en';
    const isSdh = req.body?.isSdh !== false;

    if (!assetId || !content.trim()) {
      res.status(400).json({ error: 'assetId and caption file content are required' });
      return;
    }

    try {
      const result = vodAda.saveUploadedCaptions(assetId, content, language, isSdh);
      activity.record({
        level: 'info',
        category: 'system',
        actor: req.user!.username,
        action: 'VOD ADA captions uploaded',
        detail: `Saved ${result.outputFileName} (${result.bytes} bytes)`,
        ip: getClientIp(req),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save caption file',
      });
    }
  });

  return router;
}
