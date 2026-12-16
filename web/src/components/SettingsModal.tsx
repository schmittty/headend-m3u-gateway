import React, { useState } from 'react';
import { X, Settings as SettingsIcon } from 'lucide-react';
import type { GatewaySettings } from '../types';

interface Props {
  settings: GatewaySettings;
  onSave: (patch: Partial<GatewaySettings>) => Promise<void>;
  onClose: () => void;
}

export const SettingsModal: React.FC<Props> = ({ settings, onSave, onClose }) => {
  const [form, setForm] = useState<GatewaySettings>({ ...settings });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <SettingsIcon className="h-4 w-4 text-sky-400" />
            <h3 className="text-base font-semibold text-white">Gateway Settings</h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Server / Headend Name</label>
            <input
              type="text"
              value={form.serverName}
              onChange={(e) => setForm({ ...form, serverName: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Public Base URL (optional override for M3U links)
            </label>
            <input
              type="text"
              value={form.publicBaseUrl}
              onChange={(e) => setForm({ ...form, publicBaseUrl: e.target.value })}
              placeholder="e.g. http://10.0.1.50:8888 (leave blank to auto-detect)"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Multicast NIC IP Address (<code>localaddr</code> — for dual-NIC servers)
            </label>
            <input
              type="text"
              value={form.multicastInterface}
              onChange={(e) => setForm({ ...form, multicastInterface: e.target.value })}
              placeholder="e.g. 10.10.20.5 (blank = OS default route)"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-sky-500 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              If this server has a dedicated NIC on the IP headend VLAN, enter its IP here so FFmpeg joins IGMP multicast on that interface.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Idle Timeout (sec)</label>
              <input
                type="number"
                min={10}
                value={form.idleTimeoutSeconds}
                onChange={(e) => setForm({ ...form, idleTimeoutSeconds: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">HLS Segment (sec)</label>
              <input
                type="number"
                min={1}
                max={10}
                value={form.hlsSegmentDuration}
                onChange={(e) => setForm({ ...form, hlsSegmentDuration: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">HLS Window (# segs)</label>
              <input
                type="number"
                min={3}
                max={20}
                value={form.hlsListSize}
                onChange={(e) => setForm({ ...form, hlsListSize: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
