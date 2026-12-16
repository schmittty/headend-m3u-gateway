import React, { useState } from 'react';
import { X, Upload } from 'lucide-react';
import { api } from '../api';
import type { Channel } from '../types';

interface Props {
  onImported: () => Promise<void>;
  onClose: () => void;
}

const SAMPLE_PLACEHOLDER = `# Paste an M3U playlist from Blonder Tongue / Exterity / Contemporary Research:
#EXTM3U
#EXTINF:-1 tvg-chno="2" group-title="Local",CBS 2 HD
udp://@239.10.1.2:5000
#EXTINF:-1 tvg-chno="101" group-title="News",CNN HD
udp://@239.10.1.101:5000

# Or paste CSV (number,name,group,sourceUrl,profile):
# 102,ESPN HD,Sports,udp://@239.10.1.102:5000,remux`;

export const ImportModal: React.FC<Props> = ({ onImported, onClose }) => {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<Partial<Channel>[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePreview = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.previewImport(text);
      setPreview(res.channels);
      if (res.count === 0) {
        setError('No valid M3U or CSV channels found. Check formatting.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.commitImport(text);
      await onImported();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-sky-400" />
            <h3 className="text-base font-semibold text-white">Bulk Import Channels (M3U or CSV)</h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-sm text-rose-200">
              {error}
            </div>
          )}

          <textarea
            rows={10}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPreview(null);
            }}
            placeholder={SAMPLE_PLACEHOLDER}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
          />

          {preview && preview.length > 0 && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="mb-2 text-xs font-semibold text-emerald-400">
                Ready to import {preview.length} channel{preview.length === 1 ? '' : 's'}:
              </div>
              <div className="max-h-48 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-1 pr-3">#</th>
                      <th className="py-1 pr-3">Name</th>
                      <th className="py-1 pr-3">Group</th>
                      <th className="py-1">Source URL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {preview.map((ch, idx) => (
                      <tr key={idx}>
                        <td className="py-1 pr-3 font-mono text-slate-400">{ch.number ?? 'auto'}</td>
                        <td className="py-1 pr-3 font-medium text-white">{ch.name}</td>
                        <td className="py-1 pr-3">{ch.group || 'General'}</td>
                        <td className="py-1 font-mono text-slate-400">{ch.sourceUrl}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2.5 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !text.trim()}
              onClick={handlePreview}
              className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-sm font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-40"
            >
              Parse & Preview
            </button>
            <button
              type="button"
              disabled={busy || !text.trim()}
              onClick={handleImport}
              className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
            >
              {busy ? 'Importing...' : 'Import Channels'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
