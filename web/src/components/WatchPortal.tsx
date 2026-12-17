import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Radio,
  Film,
  Subtitles,
  Volume2,
  Search,
  Tv,
  Accessibility,
  Keyboard,
  Sun,
  Moon,
  Contrast,
  AlertTriangle,
  ExternalLink,
  Copy,
  Check,
  X,
  Download,
  SlidersHorizontal,
} from 'lucide-react';
import { portalApi } from '../api';
import { copyTextToClipboard } from '../clipboard';
import { BrandMark } from './BrandMark';
import type {
  PortalChannel,
  PortalConfigResponse,
  PortalVodItem,
  PortalVodLibrary,
} from '../types';

type PortalMode = 'live' | 'vod';
type PortalTheme = 'dark' | 'light' | 'high-contrast';

interface AudioTrackOption {
  id: number;
  name: string;
  lang: string;
  isAd: boolean;
}

interface CaptionTrackOption {
  key: string;
  index: number;
  label: string;
  source: 'hls' | 'native';
}

interface CaptionStylePrefs {
  fontSize: '100%' | '125%' | '150%' | '200%';
  textColor: '#ffffff' | '#fde047';
  bgOpacity: '0.85' | '1' | '0.4';
}

const CAPTION_PREFS_KEY = 'headend_portal_caption_prefs';
const PORTAL_THEME_KEY = 'headend_portal_theme';

function loadCaptionPrefs(): CaptionStylePrefs {
  try {
    const raw = localStorage.getItem(CAPTION_PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<CaptionStylePrefs>;
      return {
        fontSize: p.fontSize && ['100%', '125%', '150%', '200%'].includes(p.fontSize) ? p.fontSize : '125%',
        textColor: p.textColor === '#fde047' ? '#fde047' : '#ffffff',
        bgOpacity: p.bgOpacity && ['0.85', '1', '0.4'].includes(p.bgOpacity) ? p.bgOpacity : '0.85',
      };
    }
  } catch {
    // ignore
  }
  return { fontSize: '125%', textColor: '#ffffff', bgOpacity: '0.85' };
}

function loadPortalTheme(): PortalTheme {
  try {
    const stored = localStorage.getItem(PORTAL_THEME_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'high-contrast') return stored;
  } catch {
    // ignore
  }
  return 'dark';
}

function formatDuration(sec: number | null): string {
  if (!sec || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const WatchPortal: React.FC = () => {
  const [config, setConfig] = useState<PortalConfigResponse | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [mode, setMode] = useState<PortalMode>('live');
  const [theme, setTheme] = useState<PortalTheme>(loadPortalTheme);
  const [captionPrefs, setCaptionPrefs] = useState<CaptionStylePrefs>(loadCaptionPrefs);
  const [showCaptionSettings, setShowCaptionSettings] = useState(false);

  // Modals
  const [showTvGuideModal, setShowTvGuideModal] = useState(false);
  const [showAdaModal, setShowAdaModal] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Live TV state
  const [channels, setChannels] = useState<PortalChannel[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<PortalChannel | null>(null);
  const [channelGroup, setChannelGroup] = useState('ALL');
  const [channelSearch, setChannelSearch] = useState('');

  // VOD state
  const [vodLibraries, setVodLibraries] = useState<PortalVodLibrary[]>([]);
  const [selectedLibraryId, setSelectedLibraryId] = useState('');
  const [vodSearch, setVodSearch] = useState('');
  const [vodItems, setVodItems] = useState<PortalVodItem[]>([]);
  const [vodLoading, setVodLoading] = useState(false);
  const [vodWarnings, setVodWarnings] = useState<string[]>([]);
  const [selectedVod, setSelectedVod] = useState<PortalVodItem | null>(null);

  // Player state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [playerStatus, setPlayerStatus] = useState<string>('Select a channel or on-demand video to begin');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [audioTracks, setAudioTracks] = useState<AudioTrackOption[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<number>(0);
  const [captionTracks, setCaptionTracks] = useState<CaptionTrackOption[]>([]);
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(false);
  const [selectedCaptionKey, setSelectedCaptionKey] = useState<string>('off');
  const [srAnnouncement, setSrAnnouncement] = useState<string>('');

  const announce = useCallback((msg: string) => {
    setSrAnnouncement(msg);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PORTAL_THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(CAPTION_PREFS_KEY, JSON.stringify(captionPrefs));
    } catch {
      // ignore
    }
  }, [captionPrefs]);

  // Initial load
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [cfg, liveRes] = await Promise.all([
          portalApi.getConfig(),
          portalApi.getLiveChannels(),
        ]);
        if (!active) return;
        setConfig(cfg);
        setChannels(liveRes.channels);
        if (liveRes.channels.length > 0) {
          setSelectedChannel(liveRes.channels[0]);
        }
        document.title = `${cfg.branding.portalTitle || cfg.branding.serverName} — Watch Live & On-Demand`;
      } catch (err) {
        if (!active) return;
        setConfigError(err instanceof Error ? err.message : 'Unable to load viewer portal.');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Poll live channel status gently every 12s while in Live TV mode
  useEffect(() => {
    if (!config || mode !== 'live') return;
    const timer = setInterval(async () => {
      try {
        const liveRes = await portalApi.getLiveChannels();
        setChannels(liveRes.channels);
      } catch {
        // ignore transient refresh failure
      }
    }, 12000);
    return () => clearInterval(timer);
  }, [config, mode]);

  // Load VOD libraries when switching to VOD tab or when VOD is available
  useEffect(() => {
    if (!config?.vodAvailable || mode !== 'vod') return;
    let active = true;
    (async () => {
      setVodLoading(true);
      try {
        const [libRes, itemsRes] = await Promise.all([
          portalApi.getVodLibraries(),
          portalApi.getVodItems({
            libraryId: selectedLibraryId || undefined,
            search: vodSearch.trim() || undefined,
          }),
        ]);
        if (!active) return;
        setVodLibraries(libRes.libraries);
        setVodItems(itemsRes.items);
        setVodWarnings([...(libRes.warnings || []), ...(itemsRes.warnings || [])]);
      } catch (err) {
        if (!active) return;
        setVodWarnings([err instanceof Error ? err.message : 'Unable to load on-demand library']);
      } finally {
        if (active) setVodLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [config?.vodAvailable, mode, selectedLibraryId, vodSearch]);

  // Attach Live HLS playback when selectedChannel changes in Live mode
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setAudioTracks([]);
    setCaptionTracks([]);
    setSelectedAudioId(0);
    setCaptionsEnabled(false);
    setSelectedCaptionKey('off');
    setPlayerError(null);

    if (mode === 'live') {
      if (!selectedChannel) {
        video.removeAttribute('src');
        video.load();
        setPlayerStatus('No enabled channels available');
        return;
      }

      setPlayerStatus(`Connecting to CH ${selectedChannel.number} ${selectedChannel.name}...`);
      const hlsUrl = selectedChannel.hlsUrl;

      const syncNativeTracks = () => {
        const tracks: CaptionTrackOption[] = [];
        for (let i = 0; i < video.textTracks.length; i += 1) {
          const tt = video.textTracks[i];
          tracks.push({
            key: `native:${i}`,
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

      video.textTracks.addEventListener('addtrack', syncNativeTracks);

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
          setPlayerStatus(`Live · CH ${selectedChannel.number} ${selectedChannel.name}`);
          setPlayerError(null);
          video.play().catch(() => {});
        });

        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_ev, data) => {
          const list: AudioTrackOption[] = (data.audioTracks || []).map((t, idx) => {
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
          const list: CaptionTrackOption[] = (data.subtitleTracks || []).map((t, idx) => ({
            key: `hls:${typeof t.id === 'number' ? t.id : idx}`,
            index: typeof t.id === 'number' ? t.id : idx,
            label: t.name || t.lang || `CC ${idx + 1}`,
            source: 'hls',
          }));
          if (list.length > 0) {
            setCaptionTracks(list);
          } else {
            syncNativeTracks();
          }
        });

        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (data.fatal) {
            setPlayerError(`Stream interrupted (${data.details}). Select another channel or retry.`);
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = hlsUrl;
        video.addEventListener('loadedmetadata', () => {
          setPlayerStatus(`Live · CH ${selectedChannel.number} ${selectedChannel.name}`);
          syncNativeTracks();
          video.play().catch(() => {});
        });
      } else {
        setPlayerError('HLS playback is not supported in this browser.');
      }

      return () => {
        video.textTracks.removeEventListener('addtrack', syncNativeTracks);
        if (hls) {
          hls.destroy();
          hlsRef.current = null;
        }
      };
    }

    // VOD mode playback
    if (!selectedVod) {
      video.removeAttribute('src');
      video.load();
      setPlayerStatus('Select a recorded meeting, training, or video below');
      return;
    }

    setPlayerStatus(`On-Demand · ${selectedVod.title}`);
    video.src = selectedVod.streamUrl;
    video.load();
    video.play().catch(() => {});

    // Populate caption options from VOD WebVTT tracks
    const vodCapOptions: CaptionTrackOption[] = selectedVod.captions.map((c, idx) => ({
      key: `native:${idx}`,
      index: idx,
      label: c.label,
      source: 'native',
    }));
    setCaptionTracks(vodCapOptions);
    if (vodCapOptions.length > 0) {
      // Auto-enable first ADA caption track on VOD when available
      setTimeout(() => {
        if (!videoRef.current) return;
        for (let i = 0; i < videoRef.current.textTracks.length; i += 1) {
          videoRef.current.textTracks[i].mode = i === 0 ? 'showing' : 'hidden';
        }
        setCaptionsEnabled(true);
        setSelectedCaptionKey('native:0');
      }, 200);
    }

    setAudioTracks(
      selectedVod.audioTracks.map((a) => ({
        id: a.index,
        name: a.label,
        lang: a.language,
        isAd: a.isAudioDescription,
      }))
    );

    return () => {
      video.pause();
    };
  }, [mode, selectedChannel, selectedVod]);

  const handleSelectAudio = useCallback(
    (trackId: number) => {
      setSelectedAudioId(trackId);
      if (hlsRef.current) {
        hlsRef.current.audioTrack = trackId;
      }
      const chosen = audioTracks.find((t) => t.id === trackId);
      if (chosen) {
        announce(`Audio track switched to ${chosen.name}${chosen.isAd ? ' (Audio Description)' : ''}`);
      }
    },
    [audioTracks, announce]
  );

  const handleSelectCaption = useCallback(
    (value: string) => {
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
        announce('Closed captions turned off');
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
          video.textTracks[i].mode = i === idx ? 'showing' : 'hidden';
        }
      }
      const found = captionTracks.find((c) => c.key === value);
      announce(`Closed captions enabled: ${found?.label || 'On'}`);
    },
    [captionTracks, announce]
  );

  const handleToggleCaptions = useCallback(() => {
    if (captionsEnabled) {
      handleSelectCaption('off');
    } else if (captionTracks.length > 0) {
      handleSelectCaption(captionTracks[0].key);
    } else if (videoRef.current && videoRef.current.textTracks.length > 0) {
      handleSelectCaption('native:0');
    }
  }, [captionsEnabled, captionTracks, handleSelectCaption]);

  const handleToggleAudioDescription = useCallback(() => {
    if (audioTracks.length < 2) return;
    const adTrack = audioTracks.find((t) => t.isAd);
    const mainTrack = audioTracks.find((t) => !t.isAd) || audioTracks[0];
    if (!adTrack) return;
    if (selectedAudioId === adTrack.id) {
      handleSelectAudio(mainTrack.id);
    } else {
      handleSelectAudio(adTrack.id);
    }
  }, [audioTracks, selectedAudioId, handleSelectAudio]);

  // Global WCAG keyboard shortcuts (ignored while typing in inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        setShowTvGuideModal(false);
        setShowAdaModal(false);
        setShowShortcutsModal(false);
        setShowCaptionSettings(false);
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal((v) => !v);
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleToggleCaptions();
      } else if (e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleToggleAudioDescription();
      } else if (e.key.toLowerCase() === 'm' && videoRef.current) {
        e.preventDefault();
        videoRef.current.muted = !videoRef.current.muted;
        announce(videoRef.current.muted ? 'Audio muted' : 'Audio unmuted');
      } else if (e.key.toLowerCase() === 'f' && videoRef.current) {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          videoRef.current.requestFullscreen?.().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleCaptions, handleToggleAudioDescription, announce]);

  const channelGroups = useMemo(() => {
    const set = new Set<string>();
    for (const ch of channels) set.add(ch.group || 'General');
    return Array.from(set).sort();
  }, [channels]);

  const filteredChannels = useMemo(() => {
    const q = channelSearch.trim().toLowerCase();
    return channels.filter((ch) => {
      if (channelGroup !== 'ALL' && (ch.group || 'General') !== channelGroup) return false;
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        String(ch.number).includes(q) ||
        (ch.group || '').toLowerCase().includes(q)
      );
    });
  }, [channels, channelGroup, channelSearch]);

  const handleCopy = async (key: string, text: string) => {
    if (await copyTextToClipboard(text)) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  // Theme palette tokens (including WCAG AAA High Contrast mode)
  const accent = config?.branding.portalAccentColor || '#0f7f72';
  const palette: React.CSSProperties =
    theme === 'high-contrast'
      ? ({
          '--bg-app': '#000000',
          '--bg-sidebar': '#000000',
          '--bg-surface': '#0a0a0a',
          '--bg-surface-hover': '#1a1a1a',
          '--bg-input': '#000000',
          '--bg-subtle': '#111111',
          '--border': '#ffffff',
          '--border-subtle': '#808080',
          '--text-primary': '#ffffff',
          '--text-secondary': '#f3f4f6',
          '--text-muted': '#d1d5db',
          '--accent': '#ffd400',
          '--accent-hover': '#facc15',
          '--accent-text': '#ffd400',
          '--accent-soft': 'rgba(255, 212, 0, 0.2)',
          '--accent-border': '#ffd400',
          '--focus-ring': '#ffd400',
          '--ok-bg': '#003314',
          '--ok-border': '#4ade80',
          '--ok-text': '#86efac',
          '--warn-bg': '#332200',
          '--warn-border': '#facc15',
          '--warn-text': '#fde047',
          '--danger-bg': '#3b0000',
          '--danger-border': '#f87171',
          '--danger-text': '#fca5a5',
        } as React.CSSProperties)
      : theme === 'light'
        ? ({
            '--bg-app': '#f3f7f8',
            '--bg-sidebar': '#ffffff',
            '--bg-surface': '#ffffff',
            '--bg-surface-hover': '#f5f9fa',
            '--bg-input': '#ffffff',
            '--bg-subtle': '#edf3f5',
            '--border': '#d5e1e5',
            '--border-subtle': '#e5eef1',
            '--text-primary': '#0b1c23',
            '--text-secondary': '#3b535d',
            '--text-muted': '#58707a',
            '--accent': accent,
            '--accent-hover': accent,
            '--accent-text': accent,
            '--accent-soft': `${accent}1f`,
            '--accent-border': `${accent}55`,
            '--focus-ring': '#d97706',
            '--ok-bg': 'rgba(13, 148, 136, 0.12)',
            '--ok-border': 'rgba(13, 148, 136, 0.35)',
            '--ok-text': '#0f766e',
            '--warn-bg': 'rgba(217, 119, 6, 0.12)',
            '--warn-border': 'rgba(217, 119, 6, 0.35)',
            '--warn-text': '#92400e',
            '--danger-bg': 'rgba(220, 38, 38, 0.1)',
            '--danger-border': 'rgba(220, 38, 38, 0.35)',
            '--danger-text': '#b91c1c',
          } as React.CSSProperties)
        : ({
            '--bg-app': '#061217',
            '--bg-sidebar': '#09181e',
            '--bg-surface': '#0c1d24',
            '--bg-surface-hover': '#10252e',
            '--bg-input': '#08151b',
            '--bg-subtle': '#0e2129',
            '--border': '#19313b',
            '--border-subtle': '#12262f',
            '--text-primary': '#edf5f7',
            '--text-secondary': '#a7bec6',
            '--text-muted': '#7e97a0',
            '--accent': accent,
            '--accent-hover': accent,
            '--accent-text': '#38d3c0',
            '--accent-soft': `${accent}2b`,
            '--accent-border': `${accent}66`,
            '--focus-ring': '#eab308',
            '--ok-bg': 'rgba(35, 181, 164, 0.15)',
            '--ok-border': 'rgba(35, 181, 164, 0.38)',
            '--ok-text': '#5eead4',
            '--warn-bg': 'rgba(245, 158, 11, 0.15)',
            '--warn-border': 'rgba(245, 158, 11, 0.38)',
            '--warn-text': '#fcd34d',
            '--danger-bg': 'rgba(239, 68, 68, 0.14)',
            '--danger-border': 'rgba(248, 113, 113, 0.38)',
            '--danger-text': '#fca5a5',
          } as React.CSSProperties);

  const portalTitle = config?.branding.portalTitle || config?.branding.serverName || 'Media Streaming Portal';
  const hasAdTrack = audioTracks.some((t) => t.isAd);
  const adActive = audioTracks.some((t) => t.isAd && t.id === selectedAudioId);

  if (configError) {
    return (
      <div
        className="flex min-h-screen items-center justify-center p-6"
        style={{ ...palette, backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
      >
        <div className="gw-card max-w-md space-y-3 p-6 text-center text-xs">
          <AlertTriangle className="mx-auto h-7 w-7" style={{ color: 'var(--warn-text)' }} />
          <h1 className="text-base font-bold">Viewer Portal Unavailable</h1>
          <p style={{ color: 'var(--text-secondary)' }}>{configError}</p>
          <a href="/" className="gw-btn-primary inline-block px-4 py-2 text-xs">
            Go to Admin Console
          </a>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{ ...palette, backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
    >
      {/* Dynamic FCC / ADA Caption Styling via ::cue */}
      <style>{`
        video.portal-video::cue {
          font-size: ${captionPrefs.fontSize};
          color: ${captionPrefs.textColor};
          background-color: rgba(0, 0, 0, ${captionPrefs.bgOpacity});
          line-height: 1.35;
          text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
        }
      `}</style>

      {/* Screen-reader live region for ADA track changes */}
      <div className="sr-only" role="status" aria-live="polite">
        {srAnnouncement}
      </div>

      {/* WCAG 2.1 AA Skip Links */}
      <a href="#portal-player" className="skip-link">
        Skip to video player
      </a>
      <a href="#portal-guide" className="skip-link" style={{ top: '3.25rem' }}>
        Skip to channels and on-demand library
      </a>

      {/* Branded Header */}
      <header
        className="sticky top-0 z-30 border-b"
        style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border)' }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <BrandMark size="sm" logoUrl={config?.branding.logoUrl} />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold leading-tight sm:text-base">{portalTitle}</h1>
              <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {config?.branding.serverSubtitle || 'Live Broadcast TV & On-Demand Media · WCAG 2.1 AA'}
              </p>
            </div>
          </div>

          {/* Mode Tabs */}
          <nav aria-label="Media sections" className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMode('live')}
              aria-pressed={mode === 'live'}
              className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition"
              style={
                mode === 'live'
                  ? {
                      backgroundColor: 'var(--accent)',
                      borderColor: 'var(--accent)',
                      color: theme === 'high-contrast' ? '#000000' : '#ffffff',
                    }
                  : {
                      backgroundColor: 'transparent',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)',
                    }
              }
            >
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              Live TV ({channels.length})
            </button>

            <button
              type="button"
              onClick={() => setMode('vod')}
              aria-pressed={mode === 'vod'}
              className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition"
              style={
                mode === 'vod'
                  ? {
                      backgroundColor: 'var(--accent)',
                      borderColor: 'var(--accent)',
                      color: theme === 'high-contrast' ? '#000000' : '#ffffff',
                    }
                  : {
                      backgroundColor: 'transparent',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)',
                    }
              }
            >
              <Film className="h-3.5 w-3.5" aria-hidden="true" />
              On-Demand Library
            </button>
          </nav>

          {/* Utility & Accessibility Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowTvGuideModal(true)}
              className="gw-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
            >
              <Tv className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Smart TVs</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAdaModal(true)}
              className="gw-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
              aria-label="ADA Accessibility statement and controls"
            >
              <Accessibility className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">ADA</span>
            </button>

            <button
              type="button"
              onClick={() => setShowShortcutsModal(true)}
              className="gw-btn-secondary p-1.5 text-xs"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
            >
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <div
              className="inline-flex items-center rounded-md border p-0.5"
              style={{ borderColor: 'var(--border)' }}
              role="group"
              aria-label="Display contrast theme"
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-pressed={theme === 'light'}
                aria-label="Light mode"
                title="Light mode"
                className="rounded p-1"
                style={theme === 'light' ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' } : undefined}
              >
                <Sun className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-pressed={theme === 'dark'}
                aria-label="Dark mode"
                title="Dark mode"
                className="rounded p-1"
                style={theme === 'dark' ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' } : undefined}
              >
                <Moon className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTheme('high-contrast')}
                aria-pressed={theme === 'high-contrast'}
                aria-label="WCAG High Contrast mode"
                title="WCAG High Contrast mode"
                className="rounded p-1"
                style={theme === 'high-contrast' ? { backgroundColor: 'var(--accent)', color: '#000000' } : undefined}
              >
                <Contrast className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-5 px-4 py-5 sm:px-6 lg:grid-cols-12">
        {/* Left/Top: Primary WCAG 2.1 AA Video Stage */}
        <section
          id="portal-player"
          tabIndex={-1}
          aria-label="Video player"
          className="space-y-3 outline-none lg:col-span-8"
        >
          <div className="gw-card overflow-hidden">
            {/* Video container */}
            <div className="relative aspect-video bg-black">
              <video
                ref={videoRef}
                controls
                playsInline
                crossOrigin="anonymous"
                aria-label={
                  mode === 'live' && selectedChannel
                    ? `Live broadcast player: Channel ${selectedChannel.number} ${selectedChannel.name}`
                    : selectedVod
                      ? `On-demand video player: ${selectedVod.title}`
                      : 'Media player'
                }
                className="portal-video h-full w-full"
              >
                {mode === 'vod' &&
                  selectedVod?.captions.map((cap, idx) => (
                    <track
                      key={`${selectedVod.id}-${idx}`}
                      kind="captions"
                      src={cap.url}
                      srcLang={cap.language}
                      label={cap.label}
                      default={idx === 0}
                    />
                  ))}
              </video>

              {playerError && (
                <div
                  role="alert"
                  className="absolute inset-x-4 bottom-4 flex items-start gap-2 rounded-md border p-3 text-xs"
                  style={{
                    backgroundColor: 'var(--warn-bg)',
                    borderColor: 'var(--warn-border)',
                    color: 'var(--warn-text)',
                  }}
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{playerError}</span>
                </div>
              )}
            </div>

            {/* Now Playing & ADA Control Strip */}
            <div
              className="space-y-3 border-t p-4 text-xs"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-surface)' }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {mode === 'live' && selectedChannel ? (
                      <>
                        <span
                          className="rounded px-2 py-0.5 font-mono text-[11px] font-bold"
                          style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
                        >
                          CH {selectedChannel.number}
                        </span>
                        <h2 className="text-base font-bold">{selectedChannel.name}</h2>
                        <span
                          className="rounded px-2 py-0.5 text-[10px] font-semibold"
                          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                        >
                          {selectedChannel.group}
                        </span>
                      </>
                    ) : mode === 'vod' && selectedVod ? (
                      <>
                        <span
                          className="rounded px-2 py-0.5 text-[11px] font-bold"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                        >
                          {selectedVod.libraryName}
                        </span>
                        <h2 className="text-base font-bold">{selectedVod.title}</h2>
                      </>
                    ) : (
                      <h2 className="text-base font-bold">Ready to Watch</h2>
                    )}
                  </div>
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-1 text-[11px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {playerStatus}
                  </div>
                </div>

                {/* Download WebVTT transcript for VOD */}
                {mode === 'vod' && selectedVod && selectedVod.captions.length > 0 && (
                  <a
                    href={selectedVod.captions[0].url}
                    download={`${selectedVod.title}.vtt`}
                    className="gw-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download Captions (.vtt)
                  </a>
                )}
              </div>

              {/* ADA Controls Bar */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleCaptions}
                    aria-pressed={captionsEnabled}
                    className="gw-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
                    style={
                      captionsEnabled
                        ? {
                            backgroundColor: 'var(--accent)',
                            borderColor: 'var(--accent)',
                            color: theme === 'high-contrast' ? '#000000' : '#ffffff',
                          }
                        : undefined
                    }
                  >
                    <Subtitles className="h-3.5 w-3.5" aria-hidden="true" />
                    Captions: {captionsEnabled ? 'ON' : 'OFF'}
                  </button>

                  {captionTracks.length > 0 && (
                    <select
                      aria-label="Select closed caption track"
                      value={selectedCaptionKey}
                      onChange={(e) => handleSelectCaption(e.target.value)}
                      className="gw-input px-2 py-1.5 text-xs"
                    >
                      <option value="off">Captions Off</option>
                      {captionTracks.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowCaptionSettings((v) => !v)}
                    aria-expanded={showCaptionSettings}
                    className="gw-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    Caption Style
                  </button>
                </div>

                {/* Audio & Audio Description Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  {hasAdTrack && (
                    <button
                      type="button"
                      onClick={handleToggleAudioDescription}
                      aria-pressed={adActive}
                      className="gw-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold"
                      style={
                        adActive
                          ? {
                              backgroundColor: 'var(--accent)',
                              borderColor: 'var(--accent)',
                              color: theme === 'high-contrast' ? '#000000' : '#ffffff',
                            }
                          : undefined
                      }
                    >
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Audio Description {adActive ? 'ON' : 'OFF'}
                    </button>
                  )}

                  {audioTracks.length > 1 && (
                    <select
                      aria-label="Select audio or audio description track"
                      value={selectedAudioId}
                      onChange={(e) => handleSelectAudio(Number(e.target.value))}
                      className="gw-input px-2 py-1.5 text-xs"
                    >
                      {audioTracks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                          {t.isAd ? ' [AD]' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {/* Expandable FCC / ADA Caption Appearance Customizer */}
              {showCaptionSettings && (
                <div
                  className="grid gap-3 rounded-md border p-3 sm:grid-cols-3"
                  style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
                >
                  <div>
                    <label htmlFor="cc-font-size" className="mb-1 block text-[11px] font-medium">
                      Caption Text Size
                    </label>
                    <select
                      id="cc-font-size"
                      value={captionPrefs.fontSize}
                      onChange={(e) =>
                        setCaptionPrefs({
                          ...captionPrefs,
                          fontSize: e.target.value as CaptionStylePrefs['fontSize'],
                        })
                      }
                      className="gw-input w-full px-2 py-1.5 text-xs"
                    >
                      <option value="100%">100% (Standard)</option>
                      <option value="125%">125% (Recommended)</option>
                      <option value="150%">150% (Large)</option>
                      <option value="200%">200% (Extra Large)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cc-text-color" className="mb-1 block text-[11px] font-medium">
                      Caption Color
                    </label>
                    <select
                      id="cc-text-color"
                      value={captionPrefs.textColor}
                      onChange={(e) =>
                        setCaptionPrefs({
                          ...captionPrefs,
                          textColor: e.target.value as CaptionStylePrefs['textColor'],
                        })
                      }
                      className="gw-input w-full px-2 py-1.5 text-xs"
                    >
                      <option value="#ffffff">White on Dark</option>
                      <option value="#fde047">High-Visibility Yellow</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cc-bg-opacity" className="mb-1 block text-[11px] font-medium">
                      Caption Window Background
                    </label>
                    <select
                      id="cc-bg-opacity"
                      value={captionPrefs.bgOpacity}
                      onChange={(e) =>
                        setCaptionPrefs({
                          ...captionPrefs,
                          bgOpacity: e.target.value as CaptionStylePrefs['bgOpacity'],
                        })
                      }
                      className="gw-input w-full px-2 py-1.5 text-xs"
                    >
                      <option value="0.85">85% Black (Standard)</option>
                      <option value="1">100% Solid Black (Max Contrast)</option>
                      <option value="0.4">40% Semi-Transparent</option>
                    </select>
                  </div>
                </div>
              )}

              {mode === 'vod' && selectedVod?.overview && (
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {selectedVod.overview}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Right/Bottom: Channel Guide or On-Demand Library */}
        <aside
          id="portal-guide"
          tabIndex={-1}
          aria-label={mode === 'live' ? 'Live TV Channel Guide' : 'On-Demand Media Library'}
          className="outline-none lg:col-span-4"
        >
          {mode === 'live' ? (
            <div className="gw-card flex max-h-[75vh] flex-col overflow-hidden">
              <div className="space-y-2.5 border-b p-3.5" style={{ borderColor: 'var(--border)' }}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Live Channels</h2>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {filteredChannels.length} available
                  </span>
                </div>

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                    style={{ color: 'var(--text-muted)' }}
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={channelSearch}
                    onChange={(e) => setChannelSearch(e.target.value)}
                    placeholder="Filter channels by name or #..."
                    aria-label="Filter live channels"
                    className="gw-input w-full py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>

                {channelGroups.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {['ALL', ...channelGroups].map((g) => {
                      const active = channelGroup === g;
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setChannelGroup(g)}
                          className="rounded border px-2 py-0.5 text-[11px] font-medium"
                          style={
                            active
                              ? {
                                  backgroundColor: 'var(--accent-soft)',
                                  borderColor: 'var(--accent-border)',
                                  color: 'var(--accent-text)',
                                }
                              : { borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                          }
                        >
                          {g === 'ALL' ? 'All' : g}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex-1 divide-y overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>
                {filteredChannels.length === 0 ? (
                  <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    No channels found.
                  </div>
                ) : (
                  filteredChannels.map((ch) => {
                    const isSelected = selectedChannel?.id === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setSelectedChannel(ch);
                          announce(`Selected channel ${ch.number} ${ch.name}`);
                        }}
                        aria-current={isSelected ? 'true' : undefined}
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition"
                        style={{
                          backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                          borderLeft: isSelected ? '3px solid var(--accent)' : '3px solid transparent',
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="w-10 shrink-0 rounded py-0.5 text-center font-mono text-xs font-bold"
                            style={{
                              backgroundColor: isSelected ? 'var(--accent)' : 'var(--bg-subtle)',
                              color: isSelected
                                ? theme === 'high-contrast'
                                  ? '#000000'
                                  : '#ffffff'
                                : 'var(--text-primary)',
                            }}
                          >
                            {ch.number}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold">{ch.name}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              <span>{ch.group}</span>
                              {ch.preserveCaptions && (
                                <span
                                  className="rounded px-1 font-semibold"
                                  style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
                                >
                                  CC
                                </span>
                              )}
                              {ch.preserveAudioDescription && (
                                <span
                                  className="rounded px-1 font-semibold"
                                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                                >
                                  AD
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {ch.state === 'live' && (
                          <span
                            className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
                          >
                            LIVE
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="gw-card flex max-h-[75vh] flex-col overflow-hidden">
              <div className="space-y-2.5 border-b p-3.5" style={{ borderColor: 'var(--border)' }}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Meetings, Trainings &amp; Media</h2>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {vodItems.length} videos
                  </span>
                </div>

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                    style={{ color: 'var(--text-muted)' }}
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={vodSearch}
                    onChange={(e) => setVodSearch(e.target.value)}
                    placeholder="Search meetings, trainings..."
                    aria-label="Search on-demand videos"
                    className="gw-input w-full py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>

                {vodLibraries.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedLibraryId('')}
                      className="rounded border px-2 py-0.5 text-[11px] font-medium"
                      style={
                        selectedLibraryId === ''
                          ? {
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent-border)',
                              color: 'var(--accent-text)',
                            }
                          : { borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                      }
                    >
                      All Libraries
                    </button>
                    {vodLibraries.map((lib) => (
                      <button
                        key={lib.id}
                        type="button"
                        onClick={() => setSelectedLibraryId(lib.id)}
                        className="rounded border px-2 py-0.5 text-[11px] font-medium"
                        style={
                          selectedLibraryId === lib.id
                            ? {
                                backgroundColor: 'var(--accent-soft)',
                                borderColor: 'var(--accent-border)',
                                color: 'var(--accent-text)',
                              }
                            : { borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                        }
                      >
                        {lib.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 divide-y overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>
                {vodWarnings.length > 0 && (
                  <div
                    className="p-3 text-[11px]"
                    style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }}
                  >
                    {vodWarnings[0]}
                  </div>
                )}

                {!config?.vodAvailable ? (
                  <div className="space-y-2 p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                    <Film className="mx-auto h-6 w-6 opacity-60" />
                    <div className="font-semibold">On-Demand Library Not Connected Yet</div>
                    <p style={{ color: 'var(--text-muted)' }}>
                      Administrators can connect Jellyfin or configure the shared VOD Media Directory in{' '}
                      <strong>Admin Console → System</strong> to publish recorded meetings, trainings, and media productions here.
                    </p>
                  </div>
                ) : vodLoading ? (
                  <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    Loading on-demand videos...
                  </div>
                ) : vodItems.length === 0 ? (
                  <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    No on-demand videos match your filter.
                  </div>
                ) : (
                  vodItems.map((item) => {
                    const isSelected = selectedVod?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedVod(item);
                          announce(`Playing on-demand video ${item.title}`);
                        }}
                        aria-current={isSelected ? 'true' : undefined}
                        className="flex w-full items-start gap-3 px-3.5 py-3 text-left transition"
                        style={{
                          backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                          borderLeft: isSelected ? '3px solid var(--accent)' : '3px solid transparent',
                        }}
                      >
                        {item.thumbnailUrl ? (
                          <img
                            src={item.thumbnailUrl}
                            alt=""
                            className="h-12 w-20 shrink-0 rounded object-cover"
                            style={{ backgroundColor: 'var(--bg-subtle)' }}
                          />
                        ) : (
                          <div
                            className="flex h-12 w-20 shrink-0 items-center justify-center rounded"
                            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                          >
                            <Film className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-2 text-xs font-semibold">{item.title}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            <span>{item.libraryName}</span>
                            {item.durationSeconds && <span>· {formatDuration(item.durationSeconds)}</span>}
                            {item.hasCaptions && (
                              <span
                                className="rounded px-1 font-semibold"
                                style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
                              >
                                CC
                              </span>
                            )}
                            {item.hasAudioDescription && (
                              <span
                                className="rounded px-1 font-semibold"
                                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                              >
                                AD
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </aside>
      </main>

      {/* Footer */}
      <footer
        className="border-t px-4 py-3 text-[11px]"
        style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 sm:px-2">
          <span>
            {config?.branding.footerText || portalTitle} · WCAG 2.1 AA Accessible Media Portal
          </span>
          <div className="flex items-center gap-4">
            {config?.jellyfinPublicUrl && (
              <a
                href={config.jellyfinPublicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="gw-link inline-flex items-center gap-1"
              >
                Open Jellyfin TV App <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <a href="/" className="gw-link">
              Admin Console
            </a>
          </div>
        </div>
      </footer>

      {/* Smart TVs & Streaming Devices Modal */}
      {showTvGuideModal && config && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tv-guide-title"
        >
          <div className="gw-card max-h-[88vh] w-full max-w-2xl overflow-y-auto p-5 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border)' }}>
              <h2 id="tv-guide-title" className="text-sm font-semibold">
                Watch on Smart TVs &amp; Streaming Devices
              </h2>
              <button
                type="button"
                onClick={() => setShowTvGuideModal(false)}
                className="rounded p-1"
                aria-label="Close Smart TV setup guide"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              {config.jellyfinPublicUrl && (
                <div className="rounded-md border p-3.5" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}>
                  <div className="font-semibold">Recommended: Official Free Jellyfin App (Live TV + On-Demand)</div>
                  <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>
                    Install the free <strong>Jellyfin</strong> app on LG webOS, Samsung Tizen, Fire TV, Android TV / Google TV, Roku, or Apple TV (Swiftfin), and enter this Server URL:
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={config.jellyfinPublicUrl}
                      className="gw-input min-w-0 flex-1 px-2.5 py-1.5 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy('jf-pub', config.jellyfinPublicUrl)}
                      className="gw-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                    >
                      {copiedKey === 'jf-pub' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === 'jf-pub' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <div className="font-semibold">Direct Live TV IPTV Playlist URLs</div>
                {[
                  { key: 'hls', label: 'HLS Playlist (Apple TV, Roku, Smart TVs — WebVTT + CEA-608 CC & AD)', url: config.endpoints.hlsPlaylistUrl },
                  { key: 'ts', label: 'MPEG-TS Playlist (Fire TV, Android TV, TiviMate, VLC)', url: config.endpoints.tsPlaylistUrl },
                ].map((ep) => (
                  <div key={ep.key} className="rounded-md border p-3" style={{ borderColor: 'var(--border)' }}>
                    <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {ep.label}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input type="text" readOnly value={ep.url} className="gw-input min-w-0 flex-1 px-2 py-1 font-mono text-[11px]" />
                      <button
                        type="button"
                        onClick={() => handleCopy(ep.key, ep.url)}
                        className="gw-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
                      >
                        {copiedKey === ep.key ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedKey === ep.key ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADA Accessibility Statement Modal */}
      {showAdaModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ada-modal-title"
        >
          <div className="gw-card w-full max-w-lg space-y-3 p-5 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border)' }}>
              <h2 id="ada-modal-title" className="text-sm font-semibold">
                ADA &amp; WCAG 2.1 AA Accessibility Statement
              </h2>
              <button
                type="button"
                onClick={() => setShowAdaModal(false)}
                className="rounded p-1"
                aria-label="Close accessibility statement"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {config?.branding.portalAccessibilityStatement}
            </p>
            <ul className="list-disc space-y-1 pl-5" style={{ color: 'var(--text-secondary)' }}>
              <li>Dual-delivery Live TV Captions: ATSC A/53 CEA-608/708 + RFC 8216 HLS WebVTT.</li>
              <li>Audio Description (AD / SAP) track preservation with one-click switching.</li>
              <li>Customizable FCC-compliant caption size, color, and window opacity.</li>
              <li>WCAG AAA High-Contrast display mode and full keyboard navigation.</li>
            </ul>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Modal */}
      {showShortcutsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shortcuts-modal-title"
        >
          <div className="gw-card w-full max-w-sm space-y-3 p-5 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border)' }}>
              <h2 id="shortcuts-modal-title" className="text-sm font-semibold">
                Keyboard Shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="rounded p-1"
                aria-label="Close keyboard shortcuts"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="space-y-2">
              {[
                ['C', 'Toggle Closed Captions (On / Off)'],
                ['A', 'Toggle Audio Description (when available)'],
                ['M', 'Mute / Unmute audio'],
                ['F', 'Toggle Fullscreen player'],
                ['?', 'Show / hide keyboard shortcuts'],
                ['Esc', 'Close open dialog'],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <dt className="rounded border px-2 py-0.5 font-mono font-semibold" style={{ borderColor: 'var(--border)' }}>
                    {k}
                  </dt>
                  <dd style={{ color: 'var(--text-secondary)' }}>{desc}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
};
