import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import type { GatewaySettings, HealthInfo, UserRole } from '../types';

interface Props {
  role: UserRole;
  settings: GatewaySettings;
  health: HealthInfo | null;
  onSave: (patch: Partial<GatewaySettings>) => Promise<void>;
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${seconds % 60}s`;
}

export const SystemView: React.FC<Props> = ({ role, settings, health, onSave }) => {
  const [form, setForm] = useState<GatewaySettings>({ ...settings });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = role === 'admin';

  useEffect(() => {
    setForm({ ...settings });
  }, [settings]);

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

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">System</h1>
        <p className="mt-1 text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
          Gateway branding, multicast network interface, HLS worker tuning, and FFmpeg toolchain status.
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
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
            <div style={{ color: 'var(--text-muted)' }}>FFmpeg</div>
            <div className="mt-1 font-semibold">
              {health?.toolchain.ffmpeg ? 'Ready' : 'Missing'}
            </div>
          </div>
          <div className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
            <div style={{ color: 'var(--text-muted)' }}>FFprobe</div>
            <div className="mt-1 font-semibold">
              {health?.toolchain.ffprobe ? 'Ready' : 'Missing'}
            </div>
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

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Branding */}
        <div className="gw-card space-y-4 p-5">
          <div>
            <h2 className="text-sm font-semibold">Branding &amp; Sign-in Screen</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Customize the title, subtitle, and security notice displayed in the sidebar and sign-in page.
            </p>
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

          {isAdmin && (
            <div className="flex justify-end pt-2">
              <button type="submit" disabled={saving} className="gw-btn-primary px-4 py-2 text-xs">
                {saving ? 'Saving...' : 'Save system settings'}
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
};
