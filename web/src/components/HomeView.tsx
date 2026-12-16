import React from 'react';
import type {
  ActivityEntry,
  Channel,
  ChannelRuntimeStatus,
  HealthInfo,
  TelemetrySnapshot,
} from '../types';
import { BarChartCard, LineChartCard } from './MetricCharts';

interface Props {
  health: HealthInfo | null;
  telemetry: TelemetrySnapshot | null;
  channels: Channel[];
  statuses: Record<string, ChannelRuntimeStatus>;
  activities: ActivityEntry[];
  onNavigate: (tab: 'channels' | 'activity' | 'system') => void;
  onPreviewChannel: (ch: Channel) => void;
}

function formatDataSize(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const HomeView: React.FC<Props> = ({
  health,
  telemetry,
  channels,
  statuses,
  activities,
  onNavigate,
  onPreviewChannel,
}) => {
  const watchingNow = telemetry?.current.watchingNow ?? health?.totalViewers ?? 0;
  const activeChannels = telemetry?.current.activeChannels ?? health?.activeStreams ?? 0;
  const totalChannels = telemetry?.current.totalChannels ?? channels.length;
  const bandwidthMbps = telemetry?.current.bandwidthMbps ?? 0;
  const viewerHoursToday = telemetry?.current.viewerHoursToday ?? 0;
  const peakViewersToday = telemetry?.current.peakViewersToday ?? watchingNow;
  const dataSentTodayMb = telemetry?.current.dataSentTodayMb ?? 0;

  const warnings = health?.warnings ?? [];
  const warningLogs = activities.filter((a) => a.level === 'warning' || a.level === 'error').slice(0, 6);
  const recentLogs = activities.slice(0, 6);

  // Show live/errored channels first, then enabled channels (up to 6)
  const prioritizedChannels = [...channels]
    .sort((a, b) => {
      const sa = statuses[a.id];
      const sb = statuses[b.id];
      const score = (st?: ChannelRuntimeStatus) => {
        if (!st) return 0;
        if (st.hlsState === 'live' || st.tsState === 'live') return 3;
        if (st.hlsState === 'error' || st.tsState === 'error') return 2;
        if (st.hlsState === 'starting' || st.tsState === 'starting') return 1;
        return 0;
      };
      return score(sb) - score(sa) || a.number - b.number;
    })
    .slice(0, 6);

  const viewers24hData = (telemetry?.hourly24h ?? []).map((p) => ({
    key: p.hourKey,
    label: p.label,
    value: p.avgViewers,
    secondary: `peak ${p.peakViewers}`,
  }));

  const bandwidth24hData = (telemetry?.hourly24h ?? []).map((p) => ({
    key: p.hourKey,
    label: p.label,
    value: p.peakBandwidthMbps,
    secondary: `avg ${p.avgBandwidthMbps} Mbps`,
  }));

  const viewerHours30dData = (telemetry?.daily30d ?? []).map((p) => ({
    key: p.dateKey,
    label: p.label,
    value: p.viewerHours,
  }));

  return (
    <div className="space-y-5">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Home</h1>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Who is watching, how much the server is sending, and anything that needs a look.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('channels')}
          className="gw-btn-secondary px-3.5 py-2 text-xs"
        >
          All channels
        </button>
      </div>

      {/* 4 KPI cards */}
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="gw-card p-4">
          <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Watching now
          </div>
          <div className="mt-1.5 text-3xl font-bold tracking-tight tabular-nums">{watchingNow}</div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {activeChannels} of {totalChannels} {totalChannels === 1 ? 'channel' : 'channels'} on air
          </div>
        </div>

        <div className="gw-card p-4">
          <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Bandwidth now
          </div>
          <div className="mt-1.5 text-3xl font-bold tracking-tight tabular-nums">
            {bandwidthMbps === 0 ? '0' : bandwidthMbps.toFixed(1)} Mbps
          </div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            estimated
          </div>
        </div>

        <div className="gw-card p-4">
          <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Viewer-hours today
          </div>
          <div className="mt-1.5 text-3xl font-bold tracking-tight tabular-nums">
            {viewerHoursToday.toFixed(1)}
          </div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {watchingNow} watching, peak {peakViewersToday}
          </div>
        </div>

        <div className="gw-card p-4">
          <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Data sent today
          </div>
          <div className="mt-1.5 text-3xl font-bold tracking-tight tabular-nums">
            {formatDataSize(dataSentTodayMb)}
          </div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            estimated
          </div>
        </div>
      </div>

      {/* Needs attention + Channels right now */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="gw-card p-5">
          <h2 className="text-sm font-semibold">Needs attention</h2>
          {warnings.length === 0 ? (
            <p className="mt-3 text-xs font-medium" style={{ color: 'var(--accent-text)' }}>
              Nothing needs attention right now.
            </p>
          ) : (
            <ul className="mt-3 space-y-2.5">
              {warnings.map((w) => (
                <li
                  key={w.id}
                  className="rounded-md border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: w.level === 'error' ? 'var(--danger-bg)' : 'var(--warn-bg)',
                    borderColor: w.level === 'error' ? 'var(--danger-border)' : 'var(--warn-border)',
                    color: w.level === 'error' ? 'var(--danger-text)' : 'var(--warn-text)',
                  }}
                >
                  <div className="font-semibold">{w.title}</div>
                  <div className="mt-0.5 opacity-90">{w.detail}</div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="gw-card p-5">
          <h2 className="text-sm font-semibold">Channels right now</h2>
          {prioritizedChannels.length === 0 ? (
            <div className="mt-3 flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
              <span>No channels configured yet.</span>
              <button
                type="button"
                onClick={() => onNavigate('channels')}
                className="gw-link font-medium"
              >
                Add a channel
              </button>
            </div>
          ) : (
            <div className="mt-3 divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {prioritizedChannels.map((ch) => {
                const st = statuses[ch.id];
                const isLive = st?.hlsState === 'live' || st?.tsState === 'live';
                const isErr = st?.hlsState === 'error' || st?.tsState === 'error';
                const isStarting = st?.hlsState === 'starting' || st?.tsState === 'starting';
                const dotColor = isErr
                  ? 'var(--status-err)'
                  : isLive
                    ? 'var(--status-live)'
                    : isStarting
                      ? 'var(--status-warn)'
                      : 'var(--status-idle)';
                const mbps =
                  isLive && st?.bitrateKbps ? `${(st.bitrateKbps / 1000).toFixed(1)} Mbps` : '0 Mbps';

                return (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs first:pt-0 last:pb-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: dotColor }}
                      />
                      <button
                        type="button"
                        onClick={() => onPreviewChannel(ch)}
                        className="gw-link truncate text-left font-medium"
                      >
                        {ch.name}
                      </button>
                      <span className="shrink-0 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        #{ch.number}
                      </span>
                    </div>
                    <div className="shrink-0 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {isErr
                        ? 'Error'
                        : isLive
                          ? `${st.totalViewers} watching, ${mbps}`
                          : isStarting
                            ? 'Starting...'
                            : ch.enabled
                              ? 'Standby'
                              : 'Disabled'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Viewers last 24 hours */}
      <LineChartCard
        title="Viewers, last 24 hours"
        subtitle="Average people watching each hour across all channels. Hover any point for the busiest minute."
        data={viewers24hData}
        valueColumnLabel="Avg viewers"
        secondaryColumnLabel="Peak"
      />

      {/* Bandwidth 24h + Viewer-hours 30d */}
      <div className="grid gap-4 lg:grid-cols-2">
        <LineChartCard
          title="Estimated bandwidth, last 24 hours"
          subtitle="Busiest sample each hour, in megabits per second, from active viewers and channel bitrates."
          unit="Mbps"
          data={bandwidth24hData}
          valueColumnLabel="Peak Mbps"
          secondaryColumnLabel="Average"
        />
        <BarChartCard
          title="Viewer-hours per day, last 30 days"
          subtitle="One viewer-hour is one viewer watching a channel for an hour."
          unit="hrs"
          data={viewerHours30dData}
          valueColumnLabel="Viewer-hours"
        />
      </div>

      {/* Recent log */}
      <div className="gw-card p-5">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold">Recent log</h2>
          <button
            type="button"
            onClick={() => onNavigate('activity')}
            className="gw-link text-xs font-medium"
          >
            Full activity log
          </button>
        </div>

        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Server warnings and errors
            </h3>
            {warningLogs.length === 0 ? (
              <p className="mt-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                No recent warnings or errors.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-2 text-xs">
                {warningLogs.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-2 leading-relaxed">
                    <span className="shrink-0 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {formatShortTime(entry.timestamp)}
                    </span>
                    <span
                      className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                      style={{
                        backgroundColor: entry.level === 'error' ? 'var(--danger-bg)' : 'var(--warn-bg)',
                        color: entry.level === 'error' ? 'var(--danger-text)' : 'var(--warn-text)',
                      }}
                    >
                      {entry.level}
                    </span>
                    <span className="min-w-0 truncate" title={`${entry.action}: ${entry.detail}`}>
                      {entry.action} — {entry.detail}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Latest activity
            </h3>
            {recentLogs.length === 0 ? (
              <p className="mt-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                No activity recorded yet.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-2 text-xs">
                {recentLogs.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-2 leading-relaxed">
                    <span className="shrink-0 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {formatShortTime(entry.timestamp)}
                    </span>
                    <span className="min-w-0 truncate" title={`${entry.actor}: ${entry.action} — ${entry.detail}`}>
                      <strong className="font-medium">{entry.actor}</strong> {entry.action.toLowerCase()}
                      {entry.detail ? ` · ${entry.detail}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
