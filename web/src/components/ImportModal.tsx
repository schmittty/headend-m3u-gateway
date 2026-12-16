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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="gw-card max-h-[90vh] w-full max-w-3xl overflow-y-auto shadow-2xl">
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4" style={{ color: 'var(--accent-text)' }} aria-hidden="true" />
            <h3 id="import-modal-title" className="text-sm font-semibold">
              Bulk Import Channels (M3U or CSV)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 transition hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Close bulk import dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {error && (
            <div
              className="rounded-md border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--danger-bg)',
                borderColor: 'var(--danger-border)',
                color: 'var(--danger-text)',
              }}
            >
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
            className="gw-input w-full p-3 font-mono text-xs"
          />

          {preview && preview.length > 0 && (
            <div
              className="rounded-md border p-3"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
            >
              <div className="mb-2 text-xs font-semibold" style={{ color: 'var(--accent-text)' }}>
                Ready to import {preview.length} channel{preview.length === 1 ? '' : 's'}:
              </div>
              <div className="max-h-48 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead
                    className="border-b"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                  >
                    <tr>
                      <th className="py-1 pr-3">#</th>
                      <th className="py-1 pr-3">Name</th>
                      <th className="py-1 pr-3">Group</th>
                      <th className="py-1">Source URL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {preview.map((ch, idx) => (
                      <tr key={idx}>
                        <td className="py-1 pr-3 font-mono" style={{ color: 'var(--text-muted)' }}>
                          {ch.number ?? 'auto'}
                        </td>
                        <td className="py-1 pr-3 font-medium">{ch.name}</td>
                        <td className="py-1 pr-3" style={{ color: 'var(--text-secondary)' }}>
                          {ch.group || 'General'}
                        </td>
                        <td className="py-1 font-mono" style={{ color: 'var(--text-muted)' }}>
                          {ch.sourceUrl}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div
            className="flex justify-end gap-2 border-t pt-4"
            style={{ borderColor: 'var(--border)' }}
          >
            <button type="button" onClick={onClose} className="gw-btn-secondary px-3.5 py-2 text-xs">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !text.trim()}
              onClick={handlePreview}
              className="gw-btn-secondary px-3.5 py-2 text-xs"
            >
              Preview
            </button>
            <button
              type="button"
              disabled={busy || !text.trim()}
              onClick={handleImport}
              className="gw-btn-primary px-4 py-2 text-xs"
            >
              {busy ? 'Importing...' : `Import${preview ? ` (${preview.length})` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
