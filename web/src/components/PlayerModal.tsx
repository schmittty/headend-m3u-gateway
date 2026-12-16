import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { X, Copy, Check, AlertTriangle, Radio } from 'lucide-react';
import { copyTextToClipboard } from '../clipboard';
import type { Channel } from '../types';

interface Props {
  channel: Channel;
  baseUrl: string;
  onClose: () => void;
}

export const PlayerModal: React.FC<Props> = ({ channel, baseUrl, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('Connecting to stream (starting FFmpeg worker)...');
  const [copied, setCopied] = useState<string | null>(null);

  const hlsUrl = `/streams/${encodeURIComponent(channel.id)}/index.m3u8`;
  const fullHlsUrl = `${baseUrl}${hlsUrl}`;
  const fullTsUrl = `${baseUrl}/streams/${encodeURIComponent(channel.id)}/live.ts`;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let hls: Hls | null = null;

    if (Hls.isSupported()) {
      hls = new Hls({
        lowLatencyMode: true,
        liveSyncDurationCount: 3,
        manifestLoadingTimeOut: 20000,
      });
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setStatus('Live');
        setError(null);
        video.play().catch(() => {});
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
        video.play().catch(() => {});
      });
    } else {
      setError('HLS is not supported in this browser.');
    }

    return () => {
      if (hls) {
        hls.destroy();
      }
    };
  }, [hlsUrl]);

  const copyText = async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="gw-card w-full max-w-4xl overflow-hidden shadow-2xl">
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-3">
            <span
              className="rounded px-2 py-0.5 font-mono text-xs font-semibold"
              style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
            >
              CH {channel.number}
            </span>
            <h3 className="text-sm font-semibold">{channel.name}</h3>
            <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Radio className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
              {status}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 transition hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative aspect-video bg-black">
          <video ref={videoRef} controls autoPlay playsInline className="h-full w-full" />
          {error && (
            <div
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
                HLS Stream URL (Apple TV / Roku / Web)
              </div>
              <div className="truncate font-mono">{fullHlsUrl}</div>
            </div>
            <button
              type="button"
              onClick={() => copyText('hls', fullHlsUrl)}
              className="gw-btn-secondary shrink-0 p-1.5"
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
                HTTP Unicast MPEG-TS (TiviMate / VLC / Kodi)
              </div>
              <div className="truncate font-mono">{fullTsUrl}</div>
            </div>
            <button
              type="button"
              onClick={() => copyText('ts', fullTsUrl)}
              className="gw-btn-secondary shrink-0 p-1.5"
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
