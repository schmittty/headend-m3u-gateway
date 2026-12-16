import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Tv,
  Plus,
  Upload,
  Settings,
  Copy,
  Check,
  Play,
  Square,
  Pencil,
  Trash2,
  Activity,
  Radio,
  Users,
  Search,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Cpu,
} from 'lucide-react';
import { api } from './api';
import { copyTextToClipboard } from './clipboard';
import type { Channel, ChannelRuntimeStatus, GatewaySettings, HealthInfo, ProbeResult } from './types';
import { PlayerModal } from './components/PlayerModal';
import { ChannelModal } from './components/ChannelModal';
import { ImportModal } from './components/ImportModal';
import { SettingsModal } from './components/SettingsModal';

function profileLabel(profile: Channel['profile']): string {
  if (profile === 'remux') return 'Remux (Copy)';
  if (profile === 'transcode-720p') return 'H.264 720p';
  return 'H.264 / AAC';
}

export default function App() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [settings, setSettings] = useState<GatewaySettings | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [statuses, setStatuses] = useState<Record<string, ChannelRuntimeStatus>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [playlistGroup, setPlaylistGroup] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [previewChannel, setPreviewChannel] = useState<Channel | null>(null);
  const [editingChannel, setEditingChannel] = useState<Channel | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const [probingId, setProbingId] = useState<string | null>(null);
  const [probeBanner, setProbeBanner] = useState<{ channel: Channel; result: ProbeResult } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [h, chData, s] = await Promise.all([api.getHealth(), api.getChannels(), api.getSettings()]);
      setHealth(h);
      setChannels(chData.channels);
      setStatuses(chData.statuses);
      setSettings(s);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach gateway backend');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Poll live status every 4 seconds
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const [h, st] = await Promise.all([api.getHealth(), api.getStatuses()]);
        setHealth(h);
        setStatuses(st);
      } catch {
        // ignore transient poll errors
      }
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const baseUrl = settings?.publicBaseUrl || health?.baseUrl || window.location.origin;

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const ch of channels) {
      if (ch.group) set.add(ch.group);
    }
    return Array.from(set).sort();
  }, [channels]);

  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return channels.filter((ch) => {
      if (selectedGroup !== 'ALL' && ch.group !== selectedGroup) return false;
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        String(ch.number).includes(q) ||
        ch.group.toLowerCase().includes(q) ||
        ch.sourceUrl.toLowerCase().includes(q)
      );
    });
  }, [channels, search, selectedGroup]);

  const suggestedNumber = useMemo(() => {
    if (channels.length === 0) return 1;
    return Math.max(...channels.map((c) => c.number)) + 1;
  }, [channels]);

  const groupQuery = playlistGroup ? `&group=${encodeURIComponent(playlistGroup)}` : '';
  const hlsM3uUrl = `${baseUrl}/playlist.m3u?format=hls${groupQuery}`;
  const tsM3uUrl = `${baseUrl}/playlist.m3u?format=ts${groupQuery}`;
  const epgUrl = `${baseUrl}/epg.xml`;
  const hdhrUrl = `${baseUrl}/hdhr`;

  const copyToClipboard = async (key: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  const handleSaveChannel = async (data: Partial<Channel>) => {
    if (editingChannel) {
      await api.updateChannel(editingChannel.id, data);
    } else {
      await api.createChannel(data);
    }
    await loadAll();
  };

  const handleDeleteChannel = async (ch: Channel) => {
    if (!window.confirm(`Delete channel ${ch.number} (${ch.name})?`)) return;
    await api.deleteChannel(ch.id);
    await loadAll();
  };

  const handleProbe = async (ch: Channel) => {
    setProbingId(ch.id);
    setProbeBanner(null);
    try {
      const result = await api.probeChannel(ch.id);
      setProbeBanner({ channel: ch, result });
    } finally {
      setProbingId(null);
    }
  };

  const handleApplyRecommendedProfile = async () => {
    if (!probeBanner) return;
    await api.updateChannel(probeBanner.channel.id, {
      profile: probeBanner.result.recommendedProfile,
      deinterlace: probeBanner.result.isInterlaced && probeBanner.result.recommendedProfile !== 'remux',
    });
    setProbeBanner(null);
    await loadAll();
  };

  const handleAddTestPattern = async () => {
    await api.addTestPattern();
    await loadAll();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
              <Tv className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">
                {settings?.serverName || 'Headend M3U Gateway'}
              </h1>
              <p className="text-xs text-slate-400">
                On-Premise IP Headend → HLS &amp; Unicast MPEG-TS M3U Distribution
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {health && (
              <div className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
                <span className="flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      health.toolchain.ffmpeg ? 'bg-emerald-400' : 'bg-rose-500'
                    }`}
                  />
                  <span className="text-slate-300">
                    FFmpeg {health.toolchain.ffmpeg ? 'Ready' : 'Missing'}
                  </span>
                </span>
                <span className="text-slate-700">|</span>
                <span className="flex items-center gap-1 text-slate-300">
                  <Radio className="h-3.5 w-3.5 text-sky-400" />
                  {health.activeStreams} live
                </span>
                <span className="text-slate-700">|</span>
                <span className="flex items-center gap-1 text-slate-300">
                  <Users className="h-3.5 w-3.5 text-emerald-400" />
                  {health.totalViewers} viewers
                </span>
              </div>
            )}

            <button
              onClick={() => setShowSettingsModal(true)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {error && (
          <div className="flex items-center gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/60 px-4 py-3 text-sm text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {health && !health.toolchain.ffmpeg && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-950/50 px-4 py-3 text-sm text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <strong>FFmpeg not detected on server PATH.</strong> Install FFmpeg or deploy via{' '}
              <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-xs">docker compose up -d</code>{' '}
              (which bundles FFmpeg automatically).
            </div>
          </div>
        )}

        {/* M3U Playlist & Device Distribution Card */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">TV &amp; Media Player M3U Endpoints</h2>
              <p className="text-xs text-slate-400">
                Paste these URLs into any standard M3U player on Apple TV, Roku, Android TV, Smart TVs, VLC, or Plex/Jellyfin.
              </p>
            </div>
            {groups.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400">Filter playlist by group:</span>
                <select
                  value={playlistGroup}
                  onChange={(e) => setPlaylistGroup(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white focus:border-sky-500 focus:outline-none"
                >
                  <option value="">All Groups</option>
                  {groups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <UrlCopyCard
              title="HLS M3U Playlist (Recommended)"
              subtitle="Apple TV (UHF, IPTVX, VLC) · Roku · Smart TVs · Wi-Fi"
              url={hlsM3uUrl}
              copied={copiedKey === 'hls'}
              onCopy={() => copyToClipboard('hls', hlsM3uUrl)}
              accent="sky"
            />
            <UrlCopyCard
              title="HTTP Unicast MPEG-TS M3U Playlist"
              subtitle="Android TV (TiviMate, Televizo) · VLC · Kodi (lowest latency)"
              url={tsM3uUrl}
              copied={copiedKey === 'ts'}
              onCopy={() => copyToClipboard('ts', tsM3uUrl)}
              accent="emerald"
            />
            <UrlCopyCard
              title="XMLTV Channel Guide (EPG)"
              subtitle="Optional guide URL for M3U players"
              url={epgUrl}
              copied={copiedKey === 'epg'}
              onCopy={() => copyToClipboard('epg', epgUrl)}
              accent="slate"
            />
            <UrlCopyCard
              title="HDHomeRun Emulation Tuner URL"
              subtitle="Plex Live TV · Jellyfin · Emby · Channels DVR"
              url={hdhrUrl}
              copied={copiedKey === 'hdhr'}
              onCopy={() => copyToClipboard('hdhr', hdhrUrl)}
              accent="slate"
            />
          </div>
        </section>

        {/* Probe Result Banner */}
        {probeBanner && (
          <div className="rounded-xl border border-sky-500/40 bg-sky-950/40 p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-semibold text-white">
                  {probeBanner.result.reachable ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-amber-400" />
                  )}
                  FFprobe Result — CH {probeBanner.channel.number} {probeBanner.channel.name}
                </div>
                {probeBanner.result.reachable && (
                  <div className="flex flex-wrap gap-3 font-mono text-xs text-slate-300">
                    <span>Video: {probeBanner.result.videoCodec || 'n/a'}</span>
                    <span>Audio: {probeBanner.result.audioCodec || 'n/a'}</span>
                    {probeBanner.result.width && (
                      <span>
                        Resolution: {probeBanner.result.width}x{probeBanner.result.height}
                        {probeBanner.result.isInterlaced ? ' (interlaced)' : 'p'}
                      </span>
                    )}
                    {probeBanner.result.bitrateKbps && <span>Bitrate: {probeBanner.result.bitrateKbps} kbps</span>}
                  </div>
                )}
                <p className="text-xs text-sky-200">{probeBanner.result.recommendationReason}</p>
                {probeBanner.result.rawError && (
                  <p className="font-mono text-[11px] text-amber-300">{probeBanner.result.rawError}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {probeBanner.result.reachable &&
                  probeBanner.result.recommendedProfile !== probeBanner.channel.profile && (
                    <button
                      onClick={handleApplyRecommendedProfile}
                      className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
                    >
                      Apply {profileLabel(probeBanner.result.recommendedProfile)}
                    </button>
                  )}
                <button
                  onClick={() => setProbeBanner(null)}
                  className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Channel Controls & Table */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/70">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search channels or multicast IP..."
                  className="w-64 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <select
                value={selectedGroup}
                onChange={(e) => setSelectedGroup(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200 focus:border-sky-500 focus:outline-none"
              >
                <option value="ALL">All Groups ({channels.length})</option>
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleAddTestPattern}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                title="Add a synthetic 720p SMPTE color bars channel to test TVs before headend hardware is installed"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                Add Test Pattern
              </button>
              <button
                onClick={() => setShowImportModal(true)}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5 text-sky-400" />
                Bulk Import M3U/CSV
              </button>
              <button
                onClick={() => {
                  setEditingChannel(null);
                  setShowAddModal(true);
                }}
                className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
              >
                <Plus className="h-4 w-4" />
                Add Channel
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">Loading channels...</div>
          ) : filteredChannels.length === 0 ? (
            <div className="p-12 text-center">
              <Tv className="mx-auto mb-3 h-10 w-10 text-slate-600" />
              <h3 className="text-sm font-semibold text-white">No channels configured yet</h3>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
                Add your IP headend multicast streams (e.g. Blonder Tongue, Exterity, Contemporary Research),
                bulk-import an existing M3U/CSV list, or click <strong>Add Test Pattern</strong> to test your TVs immediately.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Channel</th>
                    <th className="px-4 py-3">Headend Input</th>
                    <th className="px-4 py-3">Profile</th>
                    <th className="px-4 py-3">Status &amp; Telemetry</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredChannels.map((ch) => {
                    const st = statuses[ch.id];
                    const isLive = st?.hlsState === 'live' || st?.tsState === 'live';
                    const isStarting = st?.hlsState === 'starting' || st?.tsState === 'starting';
                    const isError = st?.hlsState === 'error' || st?.tsState === 'error';

                    return (
                      <tr key={ch.id} className={`hover:bg-slate-800/35 ${!ch.enabled ? 'opacity-50' : ''}`}>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-300">
                          {ch.number}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            {ch.logoUrl ? (
                              <img
                                src={ch.logoUrl}
                                alt=""
                                className="h-7 w-7 rounded bg-slate-800 object-contain p-0.5"
                              />
                            ) : (
                              <div className="flex h-7 w-7 items-center justify-center rounded bg-slate-800 text-[10px] font-bold text-slate-400">
                                {ch.number}
                              </div>
                            )}
                            <div>
                              <div className="font-medium text-white">
                                {ch.name}
                                {ch.alwaysOn && (
                                  <span className="ml-2 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                                    24/7
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-400">{ch.group}</div>
                            </div>
                          </div>
                        </td>
                        <td className="max-w-xs px-4 py-3">
                          <div className="truncate font-mono text-xs text-slate-300" title={ch.sourceUrl}>
                            {ch.sourceUrl}
                          </div>
                          {ch.notes && <div className="truncate text-[11px] text-slate-500">{ch.notes}</div>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${
                              ch.profile === 'remux'
                                ? 'bg-slate-800 text-slate-300'
                                : 'bg-indigo-500/15 text-indigo-300'
                            }`}
                          >
                            <Cpu className="h-3 w-3" />
                            {profileLabel(ch.profile)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                isLive
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : isStarting
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : isError
                                      ? 'bg-rose-500/15 text-rose-400'
                                      : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  isLive
                                    ? 'bg-emerald-400'
                                    : isStarting
                                      ? 'animate-pulse bg-amber-400'
                                      : isError
                                        ? 'bg-rose-400'
                                        : 'bg-slate-500'
                                }`}
                              />
                              {isLive ? 'LIVE' : isStarting ? 'STARTING' : isError ? 'ERROR' : 'STANDBY'}
                            </span>
                            {st && st.totalViewers > 0 && (
                              <span className="text-slate-300">{st.totalViewers} watching</span>
                            )}
                          </div>
                          {st && (st.bitrateKbps || st.fps) && (
                            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                              {st.bitrateKbps ? `${st.bitrateKbps} kbps` : ''}
                              {st.bitrateKbps && st.fps ? ' · ' : ''}
                              {st.fps ? `${st.fps} fps` : ''}
                            </div>
                          )}
                          {isError && st?.lastError && (
                            <div className="mt-0.5 max-w-[220px] truncate text-[11px] text-rose-300" title={st.lastError}>
                              {st.lastError}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => setPreviewChannel(ch)}
                              className="rounded-lg bg-emerald-600/20 p-1.5 text-emerald-400 hover:bg-emerald-600/30"
                              title="Preview live HLS in browser"
                            >
                              <Play className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleProbe(ch)}
                              disabled={probingId === ch.id}
                              className="rounded-lg bg-slate-800 p-1.5 text-sky-400 hover:bg-slate-700 disabled:opacity-40"
                              title="Probe source codecs with FFprobe"
                            >
                              <Activity className={`h-4 w-4 ${probingId === ch.id ? 'animate-spin' : ''}`} />
                            </button>
                            {isLive || isStarting ? (
                              <button
                                onClick={async () => {
                                  await api.stopChannel(ch.id);
                                  await loadAll();
                                }}
                                className="rounded-lg bg-slate-800 p-1.5 text-amber-400 hover:bg-slate-700"
                                title="Stop FFmpeg worker"
                              >
                                <Square className="h-4 w-4" />
                              </button>
                            ) : null}
                            <button
                              onClick={() => {
                                setEditingChannel(ch);
                                setShowAddModal(true);
                              }}
                              className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                              title="Edit channel"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteChannel(ch)}
                              className="rounded-lg bg-slate-800 p-1.5 text-rose-400 hover:bg-rose-950"
                              title="Delete channel"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {previewChannel && (
        <PlayerModal
          channel={previewChannel}
          baseUrl={baseUrl}
          onClose={() => setPreviewChannel(null)}
        />
      )}

      {showAddModal && (
        <ChannelModal
          initial={editingChannel}
          suggestedNumber={suggestedNumber}
          onSave={handleSaveChannel}
          onClose={() => {
            setShowAddModal(false);
            setEditingChannel(null);
          }}
        />
      )}

      {showImportModal && (
        <ImportModal
          onImported={loadAll}
          onClose={() => setShowImportModal(false)}
        />
      )}

      {showSettingsModal && settings && (
        <SettingsModal
          settings={settings}
          onSave={async (patch) => {
            await api.updateSettings(patch);
            await loadAll();
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}
    </div>
  );
}

interface UrlCopyCardProps {
  title: string;
  subtitle: string;
  url: string;
  copied: boolean;
  onCopy: () => void;
  accent: 'sky' | 'emerald' | 'slate';
}

const UrlCopyCard: React.FC<UrlCopyCardProps> = ({ title, subtitle, url, copied, onCopy, accent }) => {
  const borderClass =
    accent === 'sky'
      ? 'border-sky-500/30'
      : accent === 'emerald'
        ? 'border-emerald-500/30'
        : 'border-slate-800';

  return (
    <div className={`flex items-center justify-between gap-3 rounded-lg border ${borderClass} bg-slate-950/70 p-3`}>
      <div className="min-w-0">
        <div className="text-xs font-semibold text-white">{title}</div>
        <div className="text-[11px] text-slate-400">{subtitle}</div>
        <div className="mt-1 truncate font-mono text-xs text-sky-300" title={url}>
          {url}
        </div>
      </div>
      <button
        onClick={onCopy}
        className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-emerald-400" />
            Copied
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" />
            Copy
          </>
        )}
      </button>
    </div>
  );
};
