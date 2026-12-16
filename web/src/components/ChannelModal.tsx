import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { Channel, SourceType, TranscodeProfile } from '../types';

interface Props {
  initial?: Channel | null;
  suggestedNumber: number;
  onSave: (data: Partial<Channel>) => Promise<void>;
  onClose: () => void;
}

export const ChannelModal: React.FC<Props> = ({ initial, suggestedNumber, onSave, onClose }) => {
  const [number, setNumber] = useState<number>(initial?.number ?? suggestedNumber);
  const [name, setName] = useState(initial?.name ?? '');
  const [group, setGroup] = useState(initial?.group ?? 'General');
  const [sourceUrl, setSourceUrl] = useState(initial?.sourceUrl ?? '');
  const [sourceType, setSourceType] = useState<SourceType>(initial?.sourceType ?? 'auto');
  const [profile, setProfile] = useState<TranscodeProfile>(initial?.profile ?? 'remux');
  const [deinterlace, setDeinterlace] = useState(initial?.deinterlace ?? false);
  const [alwaysOn, setAlwaysOn] = useState(initial?.alwaysOn ?? false);
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [logoUrl, setLogoUrl] = useState(initial?.logoUrl ?? '');
  const [tvgId, setTvgId] = useState(initial?.tvgId ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !sourceUrl.trim()) {
      setError('Channel name and source URL are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        number,
        name,
        group,
        sourceUrl,
        sourceType,
        profile,
        deinterlace,
        alwaysOn,
        enabled,
        logoUrl,
        tvgId,
        notes,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save channel');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="gw-card max-h-[90vh] w-full max-w-2xl overflow-y-auto shadow-2xl">
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border)' }}
        >
          <h3 className="text-sm font-semibold">
            {initial ? `Edit Channel ${initial.number}: ${initial.name}` : 'Add IP Video Channel'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 transition hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div
              className="rounded-md border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--danger-bg)',
                borderColor: 'var(--danger-border)',
                color: 'var(--danger-text)',
              }}
            >
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium">Channel #</label>
              <input
                type="number"
                min={1}
                value={number}
                onChange={(e) => setNumber(Number(e.target.value))}
                className="gw-input w-full px-3 py-2 text-xs"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">Channel Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. ESPN HD, CNN, Local CBS"
                className="gw-input w-full px-3 py-2 text-xs"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Group</label>
              <input
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="Sports, News, Lobby"
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Headend Input Stream URL</label>
            <input
              type="text"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="udp://@239.10.1.1:5000 or rtp://@239.10.1.2:5004 or rtsp://..."
              className="gw-input w-full px-3 py-2 font-mono text-xs"
              required
            />
            <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Supports multicast (<code>udp://@239.x.x.x:port</code>, <code>rtp://@239.x.x.x:port</code>),{' '}
              <code>rtsp://</code>, <code>http://</code>, or <code>testsrc://smptebars</code>.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Source Protocol</label>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as SourceType)}
                className="gw-input w-full px-3 py-2 text-xs"
              >
                <option value="auto">Auto-detect from URL</option>
                <option value="udp">Multicast / Unicast UDP (MPEG-TS)</option>
                <option value="rtp">RTP Multicast / Unicast</option>
                <option value="rtsp">RTSP (TCP Transport)</option>
                <option value="http">HTTP MPEG-TS</option>
                <option value="hls">HTTP HLS (.m3u8)</option>
                <option value="testsrc">Built-in SMPTE Test Pattern</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">Codec / Transcode Profile</label>
              <select
                value={profile}
                onChange={(e) => setProfile(e.target.value as TranscodeProfile)}
                className="gw-input w-full px-3 py-2 text-xs"
              >
                <option value="remux">Remux / Copy (Lowest CPU — H.264/AAC encoders)</option>
                <option value="transcode-h264">Transcode H.264 + AAC (Apple TV / Roku / MPEG-2 fix)</option>
                <option value="transcode-720p">Transcode 720p @ 3.5 Mbps (Wi-Fi / Lobby optimized)</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Logo URL (optional)</label>
              <input
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://.../logo.png"
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">TVG-ID / EPG ID (optional)</label>
              <input
                type="text"
                value={tvgId}
                onChange={(e) => setTvgId(e.target.value)}
                placeholder="espn.us"
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div
            className="flex flex-wrap gap-5 rounded-md border px-4 py-3 text-xs"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
          >
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Enabled in M3U
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={alwaysOn}
                onChange={(e) => setAlwaysOn(e.target.checked)}
              />
              Always-On (instant channel switch)
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={deinterlace}
                onChange={(e) => setDeinterlace(e.target.checked)}
                disabled={profile === 'remux'}
              />
              <span style={{ opacity: profile === 'remux' ? 0.5 : 1 }}>Deinterlace 1080i/480i (yadif)</span>
            </label>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Blonder Tongue Blade 2, QAM Ch 74-1"
              className="gw-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div
            className="flex justify-end gap-2 border-t pt-4"
            style={{ borderColor: 'var(--border)' }}
          >
            <button type="button" onClick={onClose} className="gw-btn-secondary px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="gw-btn-primary px-4 py-2 text-xs">
              {saving ? 'Saving...' : initial ? 'Save Changes' : 'Add Channel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
