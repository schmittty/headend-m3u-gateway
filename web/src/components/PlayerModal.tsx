import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { X, Copy, Check, AlertTriangle, Radio, Subtitles, Volume2 } from 'lucide-react';
import { copyTextToClipboard } from '../clipboard';
import type { Channel } from '../types';

interface Props {
  channel: Channel;
  baseUrl: string;
  onClose: () => void;
}

interface AudioTrackItem {
  id: number;
  name: string;
  lang: string;
  isAd: boolean;
}

interface CaptionTrackItem {
  index: number;
  label: string;
  source: 'hls' | 'native';
}

export const PlayerModal: React.FC<Props> = ({ channel, baseUrl, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('Connecting to stream (starting FFmpeg worker)...');
  const [copied, setCopied] = useState<string | null>(null);

  const [audioTracks, setAudioTracks] = useState<AudioTrackItem[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<number>(0);

  const [captionTracks, setCaptionTracks] = useState<CaptionTrackItem[]>([]);
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(false);
  const [selectedCaptionKey, setSelectedCaptionKey] = useState<string>('off');

  const hlsUrl = `/streams/${encodeURIComponent(channel.id)}/index.m3u8`;
  const fullHlsUrl = `${baseUrl}${hlsUrl}`;
  const fullTsUrl = `${baseUrl}/streams/${encodeURIComponent(channel.id)}/live.ts`;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const syncNativeTextTracks = () => {
      const tracks: CaptionTrackItem[] = [];
      for (let i = 0; i < video.textTracks.length; i += 1) {
        const tt = video.textTracks[i];
        tracks.push({
          index: i,
          label: tt.label || tt.language || `Captions ${i + 1}`,
          source: 'native',
        });
      }
      if (tracks.length > 0) {
        setCaptionTracks((prev) => {
          const hlsOnly = prev.filter((p) => p.source === 'hls');
          return hlsOnly.length > 0 ? hlsOnly : tracks;
        });
      }
    };

    video.textTracks.addEventListener('addtrack', syncNativeTextTracks);

    let hls: Hls | null = null;

    if (Hls.isSupported()) {
      hls = new Hls({
        lowLatencyMode: true,
        liveSyncDurationCount: 3,
        manifestLoadingTimeOut: 20000,
        enableCEA708Captions: true,
        enableWebVTT: true,
      });
      hlsRef.current = hls;
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setStatus('Live');
        setError(null);
        video.play().catch(() => {});
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_ev, data) => {
        const list: AudioTrackItem[] = (data.audioTracks || []).map((t, idx) => {
          const attrs = (t.attrs || {}) as Record<string, string>;
          const chars = String(attrs.CHARACTERISTICS || '').toLowerCase();
          const isAd =
            chars.includes('describes-video') || /\b(ad|audio description|descrip)\b/i.test(t.name || '');
          return {
            id: typeof t.id === 'number' ? t.id : idx,
            name: t.name || `Audio ${idx + 1}`,
            lang: t.lang || 'en',
            isAd,
          };
        });
        setAudioTracks(list);
        if (hls) setSelectedAudioId(hls.audioTrack >= 0 ? hls.audioTrack : 0);
      });

      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_ev, data) => {
        setSelectedAudioId(data.id);
      });

      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_ev, data) => {
        const list: CaptionTrackItem[] = (data.subtitleTracks || []).map((t, idx) => ({
          index: typeof t.id === 'number' ? t.id : idx,
          label: t.name || t.lang || `CC ${idx + 1}`,
          source: 'hls',
        }));
        if (list.length > 0) {
          setCaptionTracks(list);
        } else {
          syncNativeTextTracks();
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setError(
            `Playback error: ${data.details}. If the source is MPEG-2 or AC-3, switch this channel to H.264/AAC Transcode.`
          );
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = hlsUrl;
      video.addEventListener('loadedmetadata', () => {
        setStatus('Live');
        syncNativeTextTracks();
        video.play().catch(() => {});
      });
    } else {
      setError('HLS is not supported in this browser.');
    }

    return () => {
      video.textTracks.removeEventListener('addtrack', syncNativeTextTracks);
      if (hls) {
        hls.destroy();
        hlsRef.current = null;
      }
    };
  }, [hlsUrl]);

  const handleSelectAudio = (trackId: number) => {
    setSelectedAudioId(trackId);
    if (hlsRef.current) {
      hlsRef.current.audioTrack = trackId;
    }
  };

  const handleSelectCaption = (value: string) => {
    setSelectedCaptionKey(value);
    const video = videoRef.current;
    const hls = hlsRef.current;

    if (value === 'off') {
      setCaptionsEnabled(false);
      if (hls) {
        hls.subtitleTrack = -1;
        hls.subtitleDisplay = false;
      }
      if (video) {
        for (let i = 0; i < video.textTracks.length; i += 1) {
          video.textTracks[i].mode = 'hidden';
        }
      }
      return;
    }

    setCaptionsEnabled(true);
    const [src, idxStr] = value.split(':');
    const idx = Number(idxStr);
    if (src === 'hls' && hls) {
      hls.subtitleTrack = idx;
      hls.subtitleDisplay = true;
    }
    if (video) {
      for (let i = 0; i < video.textTracks.length; i += 1) {
        video.textTracks[i].mode = src === 'native' && i === idx ? 'showing' : src === 'hls' && i === idx ? 'showing' : 'hidden';
      }
    }
  };

  const handleToggleCaptions = () => {
    if (captionsEnabled) {
      handleSelectCaption('off');
    } else if (captionTracks.length > 0) {
      handleSelectCaption(`${captionTracks[0].source}:${captionTracks[0].index}`);
    } else if (videoRef.current && videoRef.current.textTracks.length > 0) {
      handleSelectCaption('native:0');
    }
  };

  const copyText = async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    }
  };

  const hasAdTrack = audioTracks.some((t) => t.isAd);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-modal-title"
    >
      <div className="gw-card w-full max-w-4xl overflow-hidden shadow-2xl">
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="rounded px-2 py-0.5 font-mono text-xs font-semibold"
              style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
            >
              CH {channel.number}
            </span>
            <h3 id="player-modal-title" className="text-sm font-semibold">
              {channel.name}
            </h3>
            <span
              role="status"
              aria-live="polite"
              className="flex items-center gap-1.5 text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Radio className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
              {status}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 transition hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Close live preview"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative aspect-video bg-black">
          <video
            ref={videoRef}
            controls
            autoPlay
            playsInline
            aria-label={`Live stream player for channel ${channel.number} ${channel.name}`}
            className="h-full w-full"
          />
          {error && (
            <div
              role="alert"
              className="absolute inset-x-4 bottom-4 flex items-start gap-2.5 rounded-md border p-3 text-xs"
              style={{
                backgroundColor: 'var(--warn-bg)',
                borderColor: 'var(--warn-border)',
                color: 'var(--warn-text)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* ADA Accessibility Bar: Audio Description / SAP & Closed Captions Controls */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5 text-xs"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
              ADA Controls:
            </span>
            {channel.preserveCaptions && (
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
              >
                CC Passthrough
              </span>
            )}
            {(channel.preserveAudioDescription || hasAdTrack) && (
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
              >
                {hasAdTrack ? 'AD Track Ready' : 'Multi-Audio / AD'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Audio / Audio Description Selector */}
            <div className="flex items-center gap-1.5">
              <Volume2 className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
              <label htmlFor="player-audio-track" className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Audio:
              </label>
              <select
                id="player-audio-track"
                value={selectedAudioId}
                disabled={audioTracks.length <= 1}
                onChange={(e) => handleSelectAudio(Number(e.target.value))}
                className="gw-input px-2 py-1 text-xs"
              >
                {audioTracks.length === 0 ? (
                  <option value={0}>Default Audio</option>
                ) : (
                  audioTracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.isAd ? ' [AD]' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Closed Captions Selector & Toggle */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleCaptions}
                disabled={!channel.preserveCaptions}
                aria-pressed={captionsEnabled}
                className="gw-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-xs"
                style={
                  captionsEnabled
                    ? { backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent-border)', color: 'var(--accent-text)' }
                    : undefined
                }
              >
                <Subtitles className="h-3.5 w-3.5" />
                CC {captionsEnabled ? 'On' : 'Off'}
              </button>
              {captionTracks.length > 0 && (
                <select
                  aria-label="Closed captions track"
                  value={selectedCaptionKey}
                  onChange={(e) => handleSelectCaption(e.target.value)}
                  className="gw-input px-2 py-1 text-xs"
                >
                  <option value="off">Off</option>
                  {captionTracks.map((c) => (
                    <option key={`${c.source}:${c.index}`} value={`${c.source}:${c.index}`}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </div>

        <div
          className="grid gap-2 border-t p-4 text-xs sm:grid-cols-2"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
        >
          <div
            className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
          >
            <div className="min-w-0">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                HLS Stream URL (Apple TV / Roku / Web — CC &amp; AD Master)
              </div>
              <div className="truncate font-mono">{fullHlsUrl}</div>
            </div>
            <button
              type="button"
              onClick={() => copyText('hls', fullHlsUrl)}
              className="gw-btn-secondary shrink-0 p-1.5"
              aria-label="Copy HLS stream URL"
            >
              {copied === 'hls' ? (
                <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          <div
            className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
          >
            <div className="min-w-0">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                HTTP Unicast MPEG-TS (All Audio/AD &amp; Subtitle PIDs)
              </div>
              <div className="truncate font-mono">{fullTsUrl}</div>
            </div>
            <button
              type="button"
              onClick={() => copyText('ts', fullTsUrl)}
              className="gw-btn-secondary shrink-0 p-1.5"
              aria-label="Copy HTTP MPEG-TS stream URL"
            >
              {copied === 'ts' ? (
                <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
