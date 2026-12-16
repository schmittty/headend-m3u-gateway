import React, { useCallback, useEffect, useState } from 'react';
import { Search, RefreshCw } from 'lucide-react';
import { api } from '../api';
import type { ActivityEntry } from '../types';

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export const ActivityLogView: React.FC = () => {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [level, setLevel] = useState('');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getActivity({
        level: level || undefined,
        category: category || undefined,
        search: search.trim() || undefined,
        limit: 200,
      });
      setEntries(res.entries);
    } finally {
      setLoading(false);
    }
  }, [level, category, search]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Activity log</h1>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Sign-ins, channel edits, stream worker events, and system warnings.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="gw-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by user, action, or detail..."
            className="gw-input w-full py-2 pl-9 pr-3 text-xs"
          />
        </div>

        <select
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className="gw-input px-3 py-2 text-xs"
        >
          <option value="">All levels</option>
          <option value="info">Info</option>
          <option value="warning">Warning</option>
          <option value="error">Error</option>
        </select>

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="gw-input px-3 py-2 text-xs"
        >
          <option value="">All categories</option>
          <option value="auth">Auth</option>
          <option value="channel">Channels</option>
          <option value="stream">Streams</option>
          <option value="user">Users</option>
          <option value="system">System</option>
        </select>
      </div>

      <div className="gw-card overflow-hidden">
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
                <th className="px-4 py-3 font-medium">Time</th>
                <th className="px-4 py-3 font-medium">Level</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Action &amp; Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center" style={{ color: 'var(--text-muted)' }}>
                    No matching activity entries.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {formatTimestamp(entry.timestamp)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                        style={
                          entry.level === 'error'
                            ? { backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)' }
                            : entry.level === 'warning'
                              ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }
                              : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }
                        }
                      >
                        {entry.level}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 capitalize" style={{ color: 'var(--text-secondary)' }}>
                      {entry.category}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{entry.actor}</td>
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{entry.action}</span>
                      {entry.detail && (
                        <span style={{ color: 'var(--text-secondary)' }}> — {entry.detail}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
