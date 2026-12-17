import React, { useMemo, useState } from 'react';
import {
  Plus,
  Upload,
  Antenna,
  Sparkles,
  Search,
  Play,
  Square,
  Activity,
  Pencil,
  Trash2,
  Copy,
  Check,
  Tv,
  Cpu,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { copyTextToClipboard } from '../clipboard';
import type { Channel, ChannelRuntimeStatus, ProbeResult, UserRole } from '../types';

interface Props {
  role: UserRole;
  baseUrl: string;
  channels: Channel[];
  statuses: Record<string, ChannelRuntimeStatus>;
  probingId: string | null;
  probeBanner: { channel: Channel; result: ProbeResult } | null;
  onDismissProbe: () => void;
  onApplyRecommendedProfile: () => Promise<void>;
  onAddChannel: () => void;
  onImportChannels: () => void;
  onImportHdhr: () => void;
  onAddTestPattern: () => Promise<void>;
  onPreviewChannel: (ch: Channel) => void;
  onEditChannel: (ch: Channel) => void;
  onDeleteChannel: (ch: Channel) => Promise<void>;
  onStartChannel: (ch: Channel) => Promise<void>;
  onStopChannel: (ch: Channel) => Promise<void>;
  onProbeChannel: (ch: Channel) => Promise<void>;
}

function profileLabel(profile: Channel['profile']): string {
  if (profile === 'remux') return 'Remux (Copy)';
  if (profile === 'transcode-720p') return 'H.264 720p';
  return 'H.264 / AAC';
}

export const ChannelsView: React.FC<Props> = ({
  role,
  baseUrl,
  channels,
  statuses,
  probingId,
  probeBanner,
  onDismissProbe,
  onApplyRecommendedProfile,
  onAddChannel,
  onImportChannels,
  onImportHdhr,
  onAddTestPattern,
  onPreviewChannel,
  onEditChannel,
  onDeleteChannel,
  onStartChannel,
  onStopChannel,
  onProbeChannel,
}) => {
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('ALL');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const canManage = role === 'admin' || role === 'operator';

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

  const handleCopy = async (key: string, text: string) => {
    if (await copyTextToClipboard(text)) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Channels</h1>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Manage Comcast Q2IP headend streams, HDHomeRun OTA tuners, transcoding profiles, and live HLS / MPEG-TS workers.
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onAddTestPattern}
              className="gw-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
              Add test pattern
            </button>
            <button
              type="button"
              onClick={onImportHdhr}
              className="gw-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
            >
              <Antenna className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
              Import HDHomeRun OTA
            </button>
            <button
              type="button"
              onClick={onImportChannels}
              className="gw-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
            >
              <Upload className="h-3.5 w-3.5" />
              Import M3U / CSV
            </button>
            <button
              type="button"
              onClick={onAddChannel}
              className="gw-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Add channel
            </button>
          </div>
        )}
      </div>

      {/* Probe result banner */}
      {probeBanner && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border p-4 text-xs"
          style={{
            backgroundColor: probeBanner.result.reachable ? 'var(--ok-bg)' : 'var(--warn-bg)',
            borderColor: probeBanner.result.reachable ? 'var(--ok-border)' : 'var(--warn-border)',
            color: probeBanner.result.reachable ? 'var(--ok-text)' : 'var(--warn-text)',
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {probeBanner.result.reachable ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <div className="font-semibold">
                  FFprobe — CH {probeBanner.channel.number} ({probeBanner.channel.name})
                </div>
                {probeBanner.result.reachable ? (
                  <div className="mt-1 space-y-0.5">
                    <div>
                      Video: <strong>{probeBanner.result.videoCodec || 'none'}</strong>
                      {probeBanner.result.width ? ` (${probeBanner.result.width}×${probeBanner.result.height})` : ''}
                      {probeBanner.result.isInterlaced ? ' · Interlaced' : ' · Progressive'} | Audio:{' '}
                      <strong>{probeBanner.result.audioCodec || 'none'}</strong>
                      {probeBanner.result.bitrateKbps ? ` | ${probeBanner.result.bitrateKbps} kbps` : ''}
                    </div>
                    <div>
                      ADA Accessibility: <strong>{probeBanner.result.adaSummary}</strong>
                    </div>
                    {probeBanner.result.audioTracks && probeBanner.result.audioTracks.length > 0 && (
                      <div className="opacity-90">
                        Audio Tracks:{' '}
                        {probeBanner.result.audioTracks
                          .map(
                            (t) =>
                              `#${t.audioIndex + 1} ${t.language.toUpperCase()} (${t.codec}${
                                t.isAudioDescription ? ', Audio Description' : ''
                              })`
                          )
                          .join(' · ')}
                      </div>
                    )}
                    <div>
                      Recommendation: <strong>{profileLabel(probeBanner.result.recommendedProfile)}</strong> —{' '}
                      {probeBanner.result.recommendationReason}
                    </div>
                  </div>
                ) : (
                  <div className="mt-1">{probeBanner.result.rawError || 'Source stream unreachable.'}</div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {canManage &&
                probeBanner.result.reachable &&
                probeBanner.result.recommendedProfile !== probeBanner.channel.profile && (
                  <button
                    type="button"
                    onClick={onApplyRecommendedProfile}
                    className="gw-btn-primary px-3 py-1.5 text-xs"
                  >
                    Apply {profileLabel(probeBanner.result.recommendedProfile)}
                  </button>
                )}
              <button
                type="button"
                onClick={onDismissProbe}
                className="gw-btn-secondary px-2.5 py-1.5 text-xs"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search & Group filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search channels, numbers, or URLs..."
            className="gw-input w-full py-2 pl-9 pr-3 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {['ALL', ...groups].map((g) => {
            const active = selectedGroup === g;
            return (
              <button
                key={g}
                type="button"
                onClick={() => setSelectedGroup(g)}
                className="rounded-md border px-2.5 py-1 text-xs font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  borderColor: active ? 'var(--accent-border)' : 'var(--border)',
                  color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                }}
              >
                {g === 'ALL' ? `All (${channels.length})` : g}
              </button>
            );
          })}
        </div>
      </div>

      {/* Channels Table */}
      <div className="gw-card overflow-hidden">
        {filteredChannels.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Tv className="mx-auto h-9 w-9 opacity-40" />
            <h3 className="mt-3 text-sm font-semibold">
              {channels.length === 0 ? 'No channels configured yet' : 'No matching channels'}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs" style={{ color: 'var(--text-secondary)' }}>
              {channels.length === 0
                ? 'Add a headend multicast/unicast stream, bulk import an M3U/CSV lineup, or add the built-in SMPTE test pattern.'
                : 'Try adjusting your search query or group filter.'}
            </p>
            {channels.length === 0 && canManage && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={onAddTestPattern} className="gw-btn-secondary px-3.5 py-2 text-xs">
                  Add test pattern
                </button>
                <button type="button" onClick={onAddChannel} className="gw-btn-primary px-3.5 py-2 text-xs">
                  Add channel
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead
                className="border-b text-[11px] uppercase tracking-wider"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                <tr>
                  <th className="px-4 py-3 font-medium">Ch</th>
                  <th className="px-4 py-3 font-medium">Channel &amp; Source</th>
                  <th className="px-4 py-3 font-medium">Profile</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Viewers</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {filteredChannels.map((ch) => {
                  const st = statuses[ch.id];
                  const isLive = st?.hlsState === 'live' || st?.tsState === 'live';
                  const isStarting = st?.hlsState === 'starting' || st?.tsState === 'starting';
                  const isError = st?.hlsState === 'error' || st?.tsState === 'error';
                  const hlsUrl = `${baseUrl}/streams/${encodeURIComponent(ch.id)}/index.m3u8`;

                  const badgeStyle = isError
                    ? { backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)' }
                    : isLive
                      ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                      : isStarting
                        ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }
                        : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' };

                  return (
                    <tr
                      key={ch.id}
                      className="transition-colors"
                      style={{ opacity: ch.enabled ? 1 : 0.55 }}
                    >
                      <td className="px-4 py-3 font-mono font-semibold tabular-nums">{ch.number}</td>
                      <td className="max-w-sm px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{ch.name}</span>
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                          >
                            {ch.group || 'General'}
                          </span>
                          {ch.alwaysOn && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                            >
                              24/7
                            </span>
                          )}
                          {ch.preserveCaptions && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
                              title="Closed Captions (CEA-608/708) passthrough enabled"
                            >
                              CC
                            </span>
                          )}
                          {ch.preserveAudioDescription && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                              title="Audio Description / Multi-Audio passthrough enabled"
                            >
                              AD
                            </span>
                          )}
                        </div>
                        <div
                          className="mt-0.5 truncate font-mono text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                          title={ch.sourceUrl}
                        >
                          {ch.sourceUrl}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                          <Cpu className="h-3.5 w-3.5 opacity-70" />
                          {profileLabel(ch.profile)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
                          style={badgeStyle}
                          title={st?.lastError || undefined}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: isError
                                ? 'var(--status-err)'
                                : isLive
                                  ? 'var(--status-live)'
                                  : isStarting
                                    ? 'var(--status-warn)'
                                    : 'var(--status-idle)',
                            }}
                          />
                          {isError ? 'Error' : isLive ? 'Live' : isStarting ? 'Starting' : 'Standby'}
                        </span>
                        {isLive && st?.bitrateKbps ? (
                          <div className="mt-0.5 font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {(st.bitrateKbps / 1000).toFixed(1)} Mbps{st.fps ? ` · ${st.fps} fps` : ''}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {st?.totalViewers ?? 0}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onPreviewChannel(ch)}
                            title="Preview in browser"
                            className="gw-btn-secondary px-2 py-1 text-[11px]"
                          >
                            Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(`hls-${ch.id}`, hlsUrl)}
                            title="Copy HLS URL"
                            className="gw-btn-secondary p-1.5"
                          >
                            {copiedKey === `hls-${ch.id}` ? (
                              <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                          {canManage && (
                            <>
                              {isLive || isStarting ? (
                                <button
                                  type="button"
                                  onClick={() => onStopChannel(ch)}
                                  title="Stop stream worker"
                                  className="gw-btn-secondary p-1.5"
                                >
                                  <Square className="h-3.5 w-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onStartChannel(ch)}
                                  title="Start stream worker"
                                  className="gw-btn-secondary p-1.5"
                                >
                                  <Play className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onProbeChannel(ch)}
                                disabled={probingId === ch.id}
                                title="Analyze with FFprobe"
                                className="gw-btn-secondary p-1.5"
                              >
                                <Activity className={`h-3.5 w-3.5 ${probingId === ch.id ? 'animate-pulse' : ''}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditChannel(ch)}
                                title="Edit channel"
                                className="gw-btn-secondary p-1.5"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteChannel(ch)}
                                title="Delete channel"
                                className="gw-btn-danger p-1.5"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
