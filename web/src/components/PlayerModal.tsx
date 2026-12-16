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
          setError(`Playback error: ${data.details}. If the source is MPEG-2 or AC-3, switch this channel to H.264/AAC Transcode.`);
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-4xl overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-400">
              CH {channel.number}
            </span>
            <h3 className="text-base font-semibold text-white">{channel.name}</h3>
            <span className="flex items-center gap-1.5 text-xs text-slate-400">
              <Radio className="h-3.5 w-3.5 text-emerald-400" />
              {status}
            </span>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-video bg-black">
          <video
            ref={videoRef}
            controls
            autoPlay
            playsInline
            className="h-full w-full"
          />
          {error && (
            <div className="absolute inset-x-4 bottom-4 flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-950/90 p-3 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="grid gap-2 border-t border-slate-800 bg-slate-950/60 p-4 text-xs sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-400">HLS Stream URL (Apple TV / Roku / Web)</div>
              <div className="truncate font-mono text-slate-200">{fullHlsUrl}</div>
            </div>
            <button
              onClick={() => copyText('hls', fullHlsUrl)}
              className="shrink-0 rounded bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
            >
              {copied === 'hls' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-400">Unicast MPEG-TS URL (TiviMate / VLC)</div>
              <div className="truncate font-mono text-slate-200">{fullTsUrl}</div>
            </div>
            <button
              onClick={() => copyText('ts', fullTsUrl)}
              className="shrink-0 rounded bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
            >
              {copied === 'ts' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
