import React, { useMemo, useState } from 'react';
import { Copy, Check, Tv } from 'lucide-react';
import { copyTextToClipboard } from '../clipboard';
import type { Channel } from '../types';

interface Props {
  baseUrl: string;
  channels: Channel[];
}

export const PlaylistsView: React.FC<Props> = ({ baseUrl, channels }) => {
  const [playlistGroup, setPlaylistGroup] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const ch of channels) {
      if (ch.group) set.add(ch.group);
    }
    return Array.from(set).sort();
  }, [channels]);

  const groupQuery = playlistGroup ? `&group=${encodeURIComponent(playlistGroup)}` : '';
  const endpoints = [
    {
      key: 'portal',
      label: 'Branded Viewer Portal (/watch — Zero Login)',
      note: 'WCAG 2.1 AA Live TV & On-Demand portal for employee browsers, conference rooms & signage',
      url: `${baseUrl}/watch`,
    },
    {
      key: 'hls',
      label: 'M3U Playlist — HLS (Recommended)',
      note: 'Apple TV, Roku, Smart TVs, iOS, web browsers (WebVTT + CEA-608 CC & AD)',
      url: `${baseUrl}/playlist.m3u?format=hls${groupQuery}`,
    },
    {
      key: 'ts',
      label: 'M3U Playlist — HTTP Unicast MPEG-TS',
      note: 'TiviMate, VLC, Kodi, Android TV, Fire TV (lowest latency, all audio/subtitle PIDs)',
      url: `${baseUrl}/playlist.m3u?format=ts${groupQuery}`,
    },
    {
      key: 'epg',
      label: 'XMLTV EPG Guide URL',
      note: 'Channel numbers, names, and logos for IPTV apps & Jellyfin',
      url: `${baseUrl}/epg.xml`,
    },
    {
      key: 'hdhr',
      label: 'HDHomeRun Tuner URL',
      note: 'Plex, Jellyfin, Emby, Channels DVR live tuner emulation',
      url: `${baseUrl}/hdhr`,
    },
  ];

  const handleCopy = async (key: string, value: string) => {
    if (await copyTextToClipboard(value)) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Playlists &amp; EPG</h1>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Open LAN playback endpoints for Smart TVs, Apple TV, Roku, Android TV, and DVR tuners.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="playlist-group-filter" className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Group filter
          </label>
          <select
            id="playlist-group-filter"
            value={playlistGroup}
            onChange={(e) => setPlaylistGroup(e.target.value)}
            className="gw-input px-2.5 py-1.5 text-xs"
          >
            <option value="">All groups</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-3.5 md:grid-cols-2">
        {endpoints.map((ep) => (
          <div key={ep.key} className="gw-card p-4">
            <div className="text-xs font-semibold">{ep.label}</div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {ep.note}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={ep.url}
                className="gw-input min-w-0 flex-1 px-2.5 py-1.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => handleCopy(ep.key, ep.url)}
                className="gw-btn-secondary inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs"
              >
                {copiedKey === ep.key ? (
                  <>
                    <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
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
          </div>
        ))}
      </div>

      <div className="gw-card p-5">
        <div className="flex items-center gap-2">
          <Tv className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
          <h2 className="text-sm font-semibold">Recommended Client Apps</h2>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead
              className="border-b"
              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
            >
              <tr>
                <th className="py-2 pr-4 font-medium">Platform</th>
                <th className="py-2 pr-4 font-medium">Apps</th>
                <th className="py-2 font-medium">Recommended Format</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              <tr>
                <td className="py-2.5 pr-4 font-medium">Apple TV / iOS</td>
                <td className="py-2.5 pr-4" style={{ color: 'var(--text-secondary)' }}>UHF, IPTVX, VLC, Channels</td>
                <td className="py-2.5 font-mono text-[11px]">HLS (?format=hls)</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium">Roku</td>
                <td className="py-2.5 pr-4" style={{ color: 'var(--text-secondary)' }}>IPTV Smarters, M3U Playlist Player</td>
                <td className="py-2.5 font-mono text-[11px]">HLS (?format=hls)</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium">Android TV / Fire TV</td>
                <td className="py-2.5 pr-4" style={{ color: 'var(--text-secondary)' }}>TiviMate, Televizo, Kodi, VLC</td>
                <td className="py-2.5 font-mono text-[11px]">HTTP-TS (?format=ts) or HLS</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-medium">Plex / Jellyfin / Emby</td>
                <td className="py-2.5 pr-4" style={{ color: 'var(--text-secondary)' }}>Built-in Live TV Tuner</td>
                <td className="py-2.5 font-mono text-[11px]">HDHomeRun (/hdhr)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
