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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h3 className="text-base font-semibold text-white">
            {initial ? `Edit Channel ${initial.number}: ${initial.name}` : 'Add IP Video Channel'}
          </h3>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-sm text-rose-200">
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Channel #</label>
              <input
                type="number"
                min={1}
                value={number}
                onChange={(e) => setNumber(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-300">Channel Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. ESPN HD, CNN, Local CBS"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Group</label>
              <input
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="Sports, News, Lobby"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Headend Input Stream URL</label>
            <input
              type="text"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="udp://@239.10.1.1:5000 or rtp://@239.10.1.2:5004 or rtsp://..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-sky-500 focus:outline-none"
              required
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Supports Blonder Tongue / Exterity / Contemporary Research multicast (<code className="text-slate-300">udp://@239.x.x.x:port</code>,{' '}
              <code className="text-slate-300">rtp://@239.x.x.x:port</code>), <code className="text-slate-300">rtsp://</code>,{' '}
              <code className="text-slate-300">http://</code>, or <code className="text-slate-300">testsrc://smptebars</code>.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Source Protocol</label>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as SourceType)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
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
              <label className="mb-1 block text-xs font-medium text-slate-300">Codec / Transcode Profile</label>
              <select
                value={profile}
                onChange={(e) => setProfile(e.target.value as TranscodeProfile)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              >
                <option value="remux">Remux / Copy (Lowest CPU — H.264/AAC encoders)</option>
                <option value="transcode-h264">Transcode H.264 + AAC (Apple TV / Roku / MPEG-2 fix)</option>
                <option value="transcode-720p">Transcode 720p @ 3.5 Mbps (Wi-Fi / Lobby optimized)</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Logo URL (optional)</label>
              <input
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://.../logo.png"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">TVG-ID / EPG ID (optional)</label>
              <input
                type="text"
                value={tvgId}
                onChange={(e) => setTvgId(e.target.value)}
                placeholder="espn.us"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3 text-sm">
            <label className="flex cursor-pointer items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-sky-500"
              />
              Enabled in M3U
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={alwaysOn}
                onChange={(e) => setAlwaysOn(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-sky-500"
              />
              Always-On (instant channel switch)
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={deinterlace}
                onChange={(e) => setDeinterlace(e.target.checked)}
                disabled={profile === 'remux'}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-sky-500 disabled:opacity-40"
              />
              <span className={profile === 'remux' ? 'text-slate-500' : ''}>Deinterlace 1080i/480i (yadif)</span>
            </label>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Blonder Tongue Blade 2, QAM Ch 74-1"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {saving ? 'Saving...' : initial ? 'Save Changes' : 'Add Channel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
