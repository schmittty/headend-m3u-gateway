import React, { useEffect, useState } from 'react';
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
  const [preserveCaptions, setPreserveCaptions] = useState(initial?.preserveCaptions ?? true);
  const [extractWebVttCaptions, setExtractWebVttCaptions] = useState(
    initial?.extractWebVttCaptions ?? true
  );
  const [preserveAudioDescription, setPreserveAudioDescription] = useState(
    initial?.preserveAudioDescription ?? true
  );
  const [audioDescriptionTrackIndex, setAudioDescriptionTrackIndex] = useState<string>(
    initial?.audioDescriptionTrackIndex !== undefined && initial?.audioDescriptionTrackIndex !== null
      ? String(initial.audioDescriptionTrackIndex)
      : ''
  );
  const [captionLanguage, setCaptionLanguage] = useState(initial?.captionLanguage ?? 'en');
  const [logoUrl, setLogoUrl] = useState(initial?.logoUrl ?? '');
  const [tvgId, setTvgId] = useState(initial?.tvgId ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
        preserveCaptions,
        extractWebVttCaptions,
        preserveAudioDescription,
        audioDescriptionTrackIndex: audioDescriptionTrackIndex === '' ? null : Number(audioDescriptionTrackIndex),
        captionLanguage: captionLanguage.trim() || 'en',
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="channel-modal-title"
    >
      <div className="gw-card max-h-[90vh] w-full max-w-2xl overflow-y-auto shadow-2xl">
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border)' }}
        >
          <h3 id="channel-modal-title" className="text-sm font-semibold">
            {initial ? `Edit Channel ${initial.number}: ${initial.name}` : 'Add IP Video Channel'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 transition hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Close channel dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div
              role="alert"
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
              <label htmlFor="ch-number" className="mb-1 block text-xs font-medium">
                Channel #
              </label>
              <input
                id="ch-number"
                type="number"
                min={1}
                value={number}
                onChange={(e) => setNumber(Number(e.target.value))}
                className="gw-input w-full px-3 py-2 text-xs"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ch-name" className="mb-1 block text-xs font-medium">
                Channel Name
              </label>
              <input
                id="ch-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Channel 20, ESPN HD, Local CBS"
                className="gw-input w-full px-3 py-2 text-xs"
                required
              />
            </div>
            <div>
              <label htmlFor="ch-group" className="mb-1 block text-xs font-medium">
                Group
              </label>
              <input
                id="ch-group"
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="Public, News, Lobby"
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ch-source-url" className="mb-1 block text-xs font-medium">
              Headend Input Stream URL
            </label>
            <input
              id="ch-source-url"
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
              <label htmlFor="ch-source-type" className="mb-1 block text-xs font-medium">
                Source Protocol
              </label>
              <select
                id="ch-source-type"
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
                <option value="testsrc">Built-in SMPTE Test Pattern (with ADA Audio)</option>
              </select>
            </div>

            <div>
              <label htmlFor="ch-profile" className="mb-1 block text-xs font-medium">
                Codec / Transcode Profile
              </label>
              <select
                id="ch-profile"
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

          {/* ADA Broadcast Accessibility Section */}
          <fieldset
            className="space-y-3 rounded-md border p-4 text-xs"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
          >
            <legend className="px-1 font-semibold">
              ADA Compliance — Closed Captions &amp; Audio Description
            </legend>

            <div className="flex flex-wrap gap-5">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={preserveCaptions}
                  onChange={(e) => setPreserveCaptions(e.target.checked)}
                />
                Pass through Closed Captions (CEA-608/708 A/53 &amp; Subtitle PIDs)
              </label>

              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!preserveCaptions}
                  checked={preserveCaptions && extractWebVttCaptions}
                  onChange={(e) => setExtractWebVttCaptions(e.target.checked)}
                />
                <span style={{ opacity: preserveCaptions ? 1 : 0.5 }}>
                  Extract Live HLS WebVTT Captions (Jellyfin Web, Apple TV, Roku)
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={preserveAudioDescription}
                  onChange={(e) => setPreserveAudioDescription(e.target.checked)}
                />
                Pass through Audio Description &amp; Secondary Audio (AD / SAP)
              </label>
            </div>

            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              <div>
                <label htmlFor="ch-cc-lang" className="mb-1 block text-[11px] font-medium">
                  Caption Language (ISO-639)
                </label>
                <input
                  id="ch-cc-lang"
                  type="text"
                  value={captionLanguage}
                  onChange={(e) => setCaptionLanguage(e.target.value)}
                  disabled={!preserveCaptions}
                  placeholder="en"
                  className="gw-input w-full px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="ch-ad-track" className="mb-1 block text-[11px] font-medium">
                  Audio Description Track Mapping
                </label>
                <select
                  id="ch-ad-track"
                  value={audioDescriptionTrackIndex}
                  onChange={(e) => setAudioDescriptionTrackIndex(e.target.value)}
                  disabled={!preserveAudioDescription}
                  className="gw-input w-full px-2.5 py-1.5 text-xs"
                >
                  <option value="">Auto-detect from MPEG-TS descriptor</option>
                  <option value="1">Force Audio Track #2 as Audio Description</option>
                  <option value="2">Force Audio Track #3 as Audio Description</option>
                  <option value="3">Force Audio Track #4 as Audio Description</option>
                </select>
              </div>
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ch-logo" className="mb-1 block text-xs font-medium">
                Logo URL (optional)
              </label>
              <input
                id="ch-logo"
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://.../logo.png"
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="ch-tvgid" className="mb-1 block text-xs font-medium">
                TVG-ID / EPG ID (optional)
              </label>
              <input
                id="ch-tvgid"
                type="text"
                value={tvgId}
                onChange={(e) => setTvgId(e.target.value)}
                placeholder="ch20.pbc"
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
            <label htmlFor="ch-notes" className="mb-1 block text-xs font-medium">
              Notes (optional)
            </label>
            <input
              id="ch-notes"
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
