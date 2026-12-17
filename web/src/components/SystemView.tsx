import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Upload,
  RotateCcw,
  KeyRound,
  Copy,
  Check,
  Download,
  Trash2,
  Tv,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api';
import { copyTextToClipboard } from '../clipboard';
import type {
  BrandingInfo,
  GatewaySettings,
  HealthInfo,
  JellyfinConfig,
  JellyfinTestResult,
  MetricsApiConfig,
  UserRole,
} from '../types';
import { BrandMark } from './BrandMark';

interface Props {
  role: UserRole;
  baseUrl: string;
  branding: BrandingInfo;
  settings: GatewaySettings;
  health: HealthInfo | null;
  onSave: (patch: Partial<GatewaySettings>) => Promise<void>;
  onBrandingChange: (branding: BrandingInfo) => void;
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${seconds % 60}s`;
}

export const SystemView: React.FC<Props> = ({
  role,
  baseUrl,
  branding,
  settings,
  health,
  onSave,
  onBrandingChange,
}) => {
  const [form, setForm] = useState<GatewaySettings>({ ...settings });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Logo upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);

  // Metrics API & Zabbix state
  const [metricsCfg, setMetricsCfg] = useState<MetricsApiConfig | null>(null);
  const [metricsBusy, setMetricsBusy] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Jellyfin integration & branding CSS state
  const [jfCfg, setJfCfg] = useState<JellyfinConfig | null>(null);
  const [jfApiKeyInput, setJfApiKeyInput] = useState('');
  const [jfCss, setJfCss] = useState('');
  const [jfCssUrl, setJfCssUrl] = useState('');
  const [jfBusy, setJfBusy] = useState(false);
  const [jfTestResult, setJfTestResult] = useState<JellyfinTestResult | null>(null);

  const isAdmin = role === 'admin';

  useEffect(() => {
    setForm({ ...settings });
  }, [settings]);

  const loadMetricsCfg = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [cfg, jf] = await Promise.all([
        api.getMetricsConfig(),
        api.getJellyfinConfig(),
      ]);
      setMetricsCfg(cfg);
      setJfCfg(jf.config);
      setJfCss(jf.brandingCss);
      setJfCssUrl(jf.brandingCssUrl);
    } catch {
      // non-admin or unavailable
    }
  }, [isAdmin]);

  useEffect(() => {
    loadMetricsCfg();
  }, [loadMetricsCfg]);

  const handleSaveJellyfin = async () => {
    if (!isAdmin || !jfCfg) return;
    setJfBusy(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await api.updateJellyfinConfig({
        enabled: jfCfg.enabled,
        serverUrl: jfCfg.serverUrl,
        publicUrl: jfCfg.publicUrl,
        userId: jfCfg.userId,
        includedLibraries: jfCfg.includedLibraries,
        apiKey: jfApiKeyInput.trim() || undefined,
      });
      setJfCfg(res.config);
      setJfApiKeyInput('');
      setSavedMsg('Jellyfin integration settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Jellyfin settings');
    } finally {
      setJfBusy(false);
    }
  };

  const handleTestJellyfin = async () => {
    if (!isAdmin || !jfCfg) return;
    setJfBusy(true);
    setError(null);
    setJfTestResult(null);
    try {
      const res = await api.testJellyfinConnection({
        serverUrl: jfCfg.serverUrl,
        apiKey: jfApiKeyInput.trim() || undefined,
        userId: jfCfg.userId,
      });
      setJfTestResult(res);
      if (res.ok && res.resolvedUserId && !jfCfg.userId) {
        setJfCfg((prev) => (prev ? { ...prev, userId: res.resolvedUserId || '' } : prev));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Jellyfin connection test failed');
    } finally {
      setJfBusy(false);
    }
  };

  const handleCopy = async (key: string, value: string) => {
    if (await copyTextToClipboard(value)) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setSavedMsg(null);
    setError(null);
    try {
      await onSave(form);
      setSavedMsg('System settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (file.size > 2 * 1024 * 1024) {
      setError('Logo image must be 2 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      setLogoBusy(true);
      setError(null);
      setSavedMsg(null);
      try {
        const res = await api.uploadLogo(reader.result);
        onBrandingChange(res.branding);
        setSavedMsg('Custom application logo uploaded.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to upload logo');
      } finally {
        setLogoBusy(false);
      }
    };
    reader.onerror = () => {
      setError('Failed to read selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleResetLogo = async () => {
    setLogoBusy(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await api.deleteLogo();
      onBrandingChange(res.branding);
      setSavedMsg('Restored default application logo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset logo');
    } finally {
      setLogoBusy(false);
    }
  };

  const handleToggleMetrics = async (patch: { enabled?: boolean; allowUnauthenticated?: boolean }) => {
    setMetricsBusy(true);
    setError(null);
    try {
      const updated = await api.updateMetricsConfig(patch);
      setMetricsCfg(updated);
      setSavedMsg('Monitoring API settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Metrics API settings');
    } finally {
      setMetricsBusy(false);
    }
  };

  const handleRotateKey = async () => {
    if (
      metricsCfg?.hasApiKey &&
      !window.confirm('Generate a new Metrics API key? The previous key will stop working immediately.')
    ) {
      return;
    }
    setMetricsBusy(true);
    setError(null);
    try {
      const res = await api.rotateMetricsApiKey();
      setMetricsCfg(res.config);
      setRevealedKey(res.apiKey);
      setSavedMsg('New read-only Metrics API key generated. Copy it now — it will not be shown again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate Metrics API key');
    } finally {
      setMetricsBusy(false);
    }
  };

  const handleRevokeKey = async () => {
    if (!window.confirm('Revoke the stored Metrics API key? Dashboards and Zabbix using it will lose access.')) {
      return;
    }
    setMetricsBusy(true);
    setError(null);
    try {
      const res = await api.revokeMetricsApiKey();
      setMetricsCfg(res.config);
      setRevealedKey(null);
      setSavedMsg('Metrics API key revoked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke Metrics API key');
    } finally {
      setMetricsBusy(false);
    }
  };

  const executiveUrl = `${baseUrl}/api/metrics/executive`;
  const prometheusUrl = `${baseUrl}/api/metrics/prometheus`;
  const curlExample = metricsCfg?.allowUnauthenticated
    ? `curl -s "${executiveUrl}"`
    : `curl -s -H "X-API-Key: ${revealedKey || 'YOUR_API_KEY'}" "${executiveUrl}"`;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">System</h1>
        <p className="mt-1 text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
          Branding, custom logo, Executive Metrics API &amp; Zabbix 8.0 monitoring, multicast network, and FFmpeg status.
        </p>
      </div>

      {savedMsg && (
        <div
          className="flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--ok-bg)',
            borderColor: 'var(--ok-border)',
            color: 'var(--ok-text)',
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      {error && (
        <div
          className="flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--danger-bg)',
            borderColor: 'var(--danger-border)',
            color: 'var(--danger-text)',
          }}
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Toolchain Diagnostics */}
      <div className="gw-card p-5">
        <h2 className="text-sm font-semibold">Runtime &amp; Toolchain</h2>
        <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
            <div style={{ color: 'var(--text-muted)' }}>FFmpeg</div>
            <div className="mt-1 font-semibold">{health?.toolchain.ffmpeg ? 'Ready' : 'Missing'}</div>
          </div>
          <div className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
            <div style={{ color: 'var(--text-muted)' }}>FFprobe</div>
            <div className="mt-1 font-semibold">{health?.toolchain.ffprobe ? 'Ready' : 'Missing'}</div>
          </div>
          <div className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Gateway uptime</div>
            <div className="mt-1 font-mono font-semibold">
              {health ? formatUptime(health.uptimeSeconds) : '—'}
            </div>
          </div>
          <div className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Node.js</div>
            <div className="mt-1 font-mono font-semibold">{health?.nodeVersion || '—'}</div>
          </div>
        </div>
        {health?.toolchain.ffmpegVersion && (
          <div className="mt-3 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {health.toolchain.ffmpegVersion}
          </div>
        )}
      </div>

      {/* Monitoring & Executive Dashboard API (Zabbix 8.0) */}
      <div className="gw-card space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Executive Metrics API &amp; Zabbix 8.0 Monitoring</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Read-only JSON &amp; Prometheus metrics endpoints for Executive Dashboards and Zabbix 8.0 HTTP Agent monitoring (including per-channel LLD).
            </p>
          </div>
          <a
            href="/api/metrics/zabbix-template.yaml"
            download="template_headend_m3u_gateway_zbx8.yaml"
            className="gw-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
            Download Zabbix 8.0 template
          </a>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium">Executive Dashboard &amp; Zabbix JSON URL</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={executiveUrl}
                className="gw-input min-w-0 flex-1 px-2.5 py-1.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => handleCopy('exec-url', executiveUrl)}
                className="gw-btn-secondary shrink-0 p-1.5"
                title="Copy URL"
              >
                {copiedKey === 'exec-url' ? (
                  <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Prometheus Exposition URL</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={prometheusUrl}
                className="gw-input min-w-0 flex-1 px-2.5 py-1.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => handleCopy('prom-url', prometheusUrl)}
                className="gw-btn-secondary shrink-0 p-1.5"
                title="Copy URL"
              >
                {copiedKey === 'prom-url' ? (
                  <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>

        {isAdmin && metricsCfg && (
          <div
            className="space-y-3 rounded-md border p-4"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
          >
            <div className="flex flex-wrap items-center gap-5 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  disabled={metricsBusy}
                  checked={metricsCfg.enabled}
                  onChange={(e) => handleToggleMetrics({ enabled: e.target.checked })}
                />
                Enable Metrics API
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  disabled={metricsBusy || !metricsCfg.enabled}
                  checked={metricsCfg.allowUnauthenticated}
                  onChange={(e) => handleToggleMetrics({ allowUnauthenticated: e.target.checked })}
                />
                Allow unauthenticated read-only LAN access (skip API key)
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-xs">
                <div className="flex items-center gap-1.5 font-medium">
                  <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                  Read-only Metrics API Key
                </div>
                <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {metricsCfg.hasApiKey
                    ? `Active key: ${metricsCfg.apiKeyPrefix} (created ${
                        metricsCfg.apiKeyUpdatedAt ? new Date(metricsCfg.apiKeyUpdatedAt).toLocaleString() : 'recently'
                      })`
                    : metricsCfg.envKeyConfigured
                      ? 'Configured via METRICS_API_KEY environment variable.'
                      : 'No API key generated yet. Generate one for Zabbix ({$HEADEND.API_KEY}) or Executive Dashboards.'}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={metricsBusy}
                  onClick={handleRotateKey}
                  className="gw-btn-primary px-3 py-1.5 text-xs"
                >
                  {metricsCfg.hasApiKey ? 'Rotate API key' : 'Generate API key'}
                </button>
                {metricsCfg.hasApiKey && (
                  <button
                    type="button"
                    disabled={metricsBusy}
                    onClick={handleRevokeKey}
                    className="gw-btn-danger inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                )}
              </div>
            </div>

            {revealedKey && (
              <div
                className="rounded-md border p-3 text-xs"
                style={{
                  backgroundColor: 'var(--ok-bg)',
                  borderColor: 'var(--ok-border)',
                  color: 'var(--ok-text)',
                }}
              >
                <div className="font-semibold">Copy your new read-only API key now (shown once):</div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={revealedKey}
                    className="gw-input min-w-0 flex-1 px-2.5 py-1.5 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy('new-api-key', revealedKey)}
                    className="gw-btn-primary inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs"
                  >
                    {copiedKey === 'new-api-key' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedKey === 'new-api-key' ? 'Copied' : 'Copy key'}
                  </button>
                </div>
              </div>
            )}

            <div className="pt-1">
              <div className="mb-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Example request (also accepts <code>Authorization: Bearer &lt;key&gt;</code>):
              </div>
              <div className="flex items-center gap-2">
                <code
                  className="min-w-0 flex-1 overflow-x-auto rounded border px-2.5 py-1.5 font-mono text-[11px]"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border)' }}
                >
                  {curlExample}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopy('curl-cmd', curlExample)}
                  className="gw-btn-secondary shrink-0 p-1.5"
                  title="Copy curl command"
                >
                  {copiedKey === 'curl-cmd' ? (
                    <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Branding & Custom Logo */}
        <div className="gw-card space-y-4 p-5">
          <div>
            <h2 className="text-sm font-semibold">Branding &amp; Sign-in Screen</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Upload a custom logo and customize the title, subtitle, and notice displayed in the sidebar and sign-in page.
            </p>
          </div>

          {/* Logo Uploader */}
          <div
            className="flex flex-wrap items-center justify-between gap-4 rounded-md border p-4"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center gap-4">
              <BrandMark size="lg" logoUrl={branding.logoUrl} />
              <div>
                <div className="text-xs font-semibold">Application logo</div>
                <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  PNG, JPEG, WebP, GIF, or SVG up to 2 MB. Square transparent PNG or SVG looks sharpest.
                </div>
              </div>
            </div>

            {isAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  onChange={handleLogoFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={logoBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="gw-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {logoBusy ? 'Uploading...' : 'Upload logo'}
                </button>
                {branding.logoUrl && (
                  <button
                    type="button"
                    disabled={logoBusy}
                    onClick={handleResetLogo}
                    className="gw-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset to default
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Application title</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.serverName}
                onChange={(e) => setForm({ ...form, serverName: e.target.value })}
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Footer text</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.footerText}
                onChange={(e) => setForm({ ...form, footerText: e.target.value })}
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">Subtitle</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.serverSubtitle}
                onChange={(e) => setForm({ ...form, serverSubtitle: e.target.value })}
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">Sign-in notice</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.loginNotice}
                onChange={(e) => setForm({ ...form, loginNotice: e.target.value })}
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Branded /watch Portal (Zero-Login) & Shared VOD Media Directory */}
        <div className="gw-card space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Branded Viewer Portal (/watch — Zero Login) &amp; VOD Directory</h2>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                WCAG 2.1 AA Live TV &amp; On-Demand portal designed for 6,000+ internal employees with no sign-in required.
              </p>
            </div>
            <a
              href="/watch"
              target="_blank"
              rel="noopener noreferrer"
              className="gw-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              Open /watch Portal
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={form.portalEnabled}
              onChange={(e) => setForm({ ...form, portalEnabled: e.target.checked })}
            />
            Enable zero-login branded viewer portal at <code>/watch</code>
          </label>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="sys-portal-title" className="mb-1 block text-xs font-medium">
                Portal Display Title (optional)
              </label>
              <input
                id="sys-portal-title"
                type="text"
                disabled={!isAdmin}
                value={form.portalTitle}
                onChange={(e) => setForm({ ...form, portalTitle: e.target.value })}
                placeholder="Defaults to Application title"
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label htmlFor="sys-portal-accent" className="mb-1 block text-xs font-medium">
                Brand Accent Color (Portal &amp; Jellyfin CSS)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick brand accent color"
                  disabled={!isAdmin}
                  value={/^#[0-9a-fA-F]{6}$/.test(form.portalAccentColor) ? form.portalAccentColor : '#0f7f72'}
                  onChange={(e) => setForm({ ...form, portalAccentColor: e.target.value })}
                  className="h-8 w-10 cursor-pointer rounded border bg-transparent"
                  style={{ borderColor: 'var(--border)' }}
                />
                <input
                  id="sys-portal-accent"
                  type="text"
                  disabled={!isAdmin}
                  value={form.portalAccentColor}
                  onChange={(e) => setForm({ ...form, portalAccentColor: e.target.value })}
                  placeholder="#0f7f72"
                  className="gw-input min-w-0 flex-1 px-2.5 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label htmlFor="sys-vod-dir" className="mb-1 block text-xs font-medium">
                Shared VOD Media Directory (Meetings / Trainings)
              </label>
              <input
                id="sys-vod-dir"
                type="text"
                disabled={!isAdmin}
                value={form.vodMediaDir}
                onChange={(e) => setForm({ ...form, vodMediaDir: e.target.value })}
                placeholder="/app/vod-media"
                className="gw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="sys-ada-statement" className="mb-1 block text-xs font-medium">
                ADA &amp; WCAG 2.1 AA Accessibility Statement (shown in /watch portal)
              </label>
              <textarea
                id="sys-ada-statement"
                rows={2}
                disabled={!isAdmin}
                value={form.portalAccessibilityStatement}
                onChange={(e) => setForm({ ...form, portalAccessibilityStatement: e.target.value })}
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Network & Streaming */}
        <div className="gw-card space-y-4 p-5">
          <h2 className="text-sm font-semibold">Network &amp; Streaming Engine</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">
                Public Base URL (optional override for M3U links)
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.publicBaseUrl}
                onChange={(e) => setForm({ ...form, publicBaseUrl: e.target.value })}
                placeholder="http://10.0.1.50:8888 (blank = auto-detect)"
                className="gw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Multicast NIC IP (<code>localaddr</code>)
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.multicastInterface}
                onChange={(e) => setForm({ ...form, multicastInterface: e.target.value })}
                placeholder="10.10.20.5 (blank = OS default route)"
                className="gw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium">Idle Timeout (sec)</label>
              <input
                type="number"
                min={10}
                disabled={!isAdmin}
                value={form.idleTimeoutSeconds}
                onChange={(e) => setForm({ ...form, idleTimeoutSeconds: Number(e.target.value) })}
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">HLS Segment (sec)</label>
              <input
                type="number"
                min={1}
                max={10}
                disabled={!isAdmin}
                value={form.hlsSegmentDuration}
                onChange={(e) => setForm({ ...form, hlsSegmentDuration: Number(e.target.value) })}
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">HLS Window (# segs)</label>
              <input
                type="number"
                min={3}
                max={20}
                disabled={!isAdmin}
                value={form.hlsListSize}
                onChange={(e) => setForm({ ...form, hlsListSize: Number(e.target.value) })}
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Startup Timeout (sec)</label>
              <input
                type="number"
                min={3}
                max={30}
                disabled={!isAdmin}
                value={form.startupTimeoutSeconds}
                onChange={(e) => setForm({ ...form, startupTimeoutSeconds: Number(e.target.value) })}
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        {/* IPTV & API CORS */}
        <div className="gw-card space-y-4 p-5">
          <div>
            <h2 className="text-sm font-semibold">IPTV &amp; API CORS (Cross-Origin Playback)</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Controls cross-origin headers on <code>/playlist.m3u</code>, <code>/epg.xml</code>, <code>/streams/*</code>, and <code>/hdhr/*</code> for Smart TV apps (LG webOS, Samsung Tizen, BrightSign), web HLS players, and Chrome/Edge Private Network Access.
            </p>
          </div>

          <div className="flex flex-wrap gap-5 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={form.iptvCorsEnabled}
                onChange={(e) => setForm({ ...form, iptvCorsEnabled: e.target.checked })}
              />
              Enable IPTV Playback CORS (with Range &amp; exposed headers)
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                disabled={!isAdmin || !form.iptvCorsEnabled}
                checked={form.iptvCorsAllowPrivateNetwork}
                onChange={(e) => setForm({ ...form, iptvCorsAllowPrivateNetwork: e.target.checked })}
              />
              Allow Private Network Access (<code>Access-Control-Allow-Private-Network: true</code>)
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="sys-iptv-cors-origins" className="mb-1 block text-xs font-medium">
                IPTV Allowed Origins
              </label>
              <input
                id="sys-iptv-cors-origins"
                type="text"
                disabled={!isAdmin || !form.iptvCorsEnabled}
                value={form.iptvCorsOrigins}
                onChange={(e) => setForm({ ...form, iptvCorsOrigins: e.target.value })}
                placeholder="* (all players) or https://tv.corp.local, https://signage.corp.local"
                className="gw-input w-full px-3 py-2 font-mono text-xs"
              />
              <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Use <code>*</code> for maximum Smart TV &amp; web player compatibility, or comma-separated origins to restrict access.
              </p>
            </div>

            <div>
              <label htmlFor="sys-api-cors-origins" className="mb-1 block text-xs font-medium">
                External Dashboard / Admin Origins (<code>/api/*</code>)
              </label>
              <input
                id="sys-api-cors-origins"
                type="text"
                disabled={!isAdmin}
                value={form.apiCorsOrigins}
                onChange={(e) => setForm({ ...form, apiCorsOrigins: e.target.value })}
                placeholder="Blank = same-origin admin + header-key /api/metrics/*"
                className="gw-input w-full px-3 py-2 font-mono text-xs"
              />
              <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Optional comma-separated origins allowed to send cookies to <code>/api/*</code> or restrict <code>/api/metrics/*</code>.
              </p>
            </div>
          </div>

          {isAdmin && (
            <div className="flex justify-end pt-2">
              <button type="submit" disabled={saving} className="gw-btn-primary px-4 py-2 text-xs">
                {saving ? 'Saving...' : 'Save system settings'}
              </button>
            </div>
          )}
        </div>
      </form>

      {/* Stock Jellyfin Media Server Integration & Custom Branding CSS */}
      {isAdmin && jfCfg && (
        <div className="gw-card space-y-4 p-5 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <Tv className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
              <div>
                <h2 className="text-sm font-semibold">Stock Jellyfin Integration &amp; Smart TV Branding CSS</h2>
                <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Connect a stock Jellyfin server to surface Meetings, Trainings, and Media Group VOD libraries inside the zero-login <code>/watch</code> portal (API key stays encrypted server-side) and generate Custom Branding CSS for Web, LG webOS, and Samsung Tizen 6+.
                </p>
              </div>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={jfCfg.enabled}
              onChange={(e) => setJfCfg({ ...jfCfg, enabled: e.target.checked })}
            />
            Enable Jellyfin VOD integration in <code>/watch</code> portal
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="jf-server-url" className="mb-1 block font-medium">
                Jellyfin Server URL (internal backend connection)
              </label>
              <input
                id="jf-server-url"
                type="text"
                value={jfCfg.serverUrl}
                onChange={(e) => setJfCfg({ ...jfCfg, serverUrl: e.target.value })}
                placeholder="http://127.0.0.1:8096"
                className="gw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="jf-public-url" className="mb-1 block font-medium">
                Jellyfin Public / TV URL (optional, shown in Smart TV setup guide)
              </label>
              <input
                id="jf-public-url"
                type="text"
                value={jfCfg.publicUrl}
                onChange={(e) => setJfCfg({ ...jfCfg, publicUrl: e.target.value })}
                placeholder="http://tv.pbcgov.org"
                className="gw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="jf-api-key" className="mb-1 block font-medium">
                Jellyfin API Key {jfCfg.hasApiKey ? '(stored encrypted — leave blank to keep)' : ''}
              </label>
              <input
                id="jf-api-key"
                type="password"
                value={jfApiKeyInput}
                onChange={(e) => setJfApiKeyInput(e.target.value)}
                placeholder={jfCfg.hasApiKey ? '••••••••••••••••' : 'Dashboard → API Keys → +'}
                className="gw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="jf-user-id" className="mb-1 block font-medium">
                Jellyfin Viewer User ID (optional — auto-detected on Test)
              </label>
              <input
                id="jf-user-id"
                type="text"
                value={jfCfg.userId}
                onChange={(e) => setJfCfg({ ...jfCfg, userId: e.target.value })}
                placeholder="Blank = auto-detect"
                className="gw-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={jfBusy}
              onClick={handleTestJellyfin}
              className="gw-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${jfBusy ? 'animate-spin' : ''}`} />
              Test Connection
            </button>
            <button
              type="button"
              disabled={jfBusy}
              onClick={handleSaveJellyfin}
              className="gw-btn-primary px-3.5 py-1.5 text-xs"
            >
              {jfBusy ? 'Saving...' : 'Save Jellyfin settings'}
            </button>
          </div>

          {jfTestResult && (
            <div
              className="rounded-md border p-3"
              style={{
                backgroundColor: jfTestResult.ok ? 'var(--ok-bg)' : 'var(--danger-bg)',
                borderColor: jfTestResult.ok ? 'var(--ok-border)' : 'var(--danger-border)',
                color: jfTestResult.ok ? 'var(--ok-text)' : 'var(--danger-text)',
              }}
            >
              {jfTestResult.ok ? (
                <div>
                  <div className="font-semibold">
                    Connected to {jfTestResult.serverName} (v{jfTestResult.version}) in {jfTestResult.latencyMs}ms
                  </div>
                  <div className="mt-1">
                    Discovered VOD Libraries:{' '}
                    {jfTestResult.libraries && jfTestResult.libraries.length > 0
                      ? jfTestResult.libraries.map((l) => l.name).join(', ')
                      : 'None yet (add Movies/Shows/Videos libraries in Jellyfin)'}
                  </div>
                </div>
              ) : (
                <div>{jfTestResult.error || 'Connection failed'}</div>
              )}
            </div>
          )}

          {/* Zero-Login Viewer Mode Tip + Custom Branding CSS */}
          <div
            className="space-y-3 rounded-md border p-4"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold">Generated Jellyfin Custom Branding CSS</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Paste into <strong>Jellyfin Dashboard → General → Custom CSS</strong> (applies to Web, LG webOS, Samsung Tizen 6+, Desktop). For 6,000+ internal TV viewers without logins, create one read-only passwordless Jellyfin user (e.g. <code>Employee TV</code>).
                </div>
              </div>
              <div className="flex items-center gap-2">
                {jfCssUrl && (
                  <button
                    type="button"
                    onClick={() => handleCopy('jf-css-url', jfCssUrl)}
                    className="gw-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px]"
                  >
                    {copiedKey === 'jf-css-url' ? <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedKey === 'jf-css-url' ? 'Copied URL' : 'Copy CSS URL'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleCopy('jf-css', jfCss)}
                  className="gw-btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px]"
                >
                  {copiedKey === 'jf-css' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'jf-css' ? 'Copied CSS' : 'Copy Custom CSS'}
                </button>
              </div>
            </div>
            <pre
              className="max-h-40 overflow-auto rounded border p-2.5 font-mono text-[11px]"
              style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border)' }}
            >
              {jfCss}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
