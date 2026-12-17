import React, { useEffect, useMemo, useState } from 'react';
import { X, Antenna, Search, CheckCircle2, AlertTriangle, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import type { HdhrScanResult, TranscodeProfile } from '../types';

interface Props {
  onImported: () => Promise<void>;
  onClose: () => void;
}

export const HdhrImportModal: React.FC<Props> = ({ onImported, onClose }) => {
  const [host, setHost] = useState('');
  const [group, setGroup] = useState('OTA (HDHomeRun)');
  const [profileMode, setProfileMode] = useState<'auto' | TranscodeProfile>('auto');
  const [hideDrm, setHideDrm] = useState(true);
  const [hideDuplicates, setHideDuplicates] = useState(true);
  const [hdOnly, setHdOnly] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [scanResult, setScanResult] = useState<HdhrScanResult | null>(null);
  const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const visibleChannels = useMemo(() => {
    if (!scanResult) return [];
    return scanResult.channels.filter((ch) => {
      if (hideDrm && ch.drm) return false;
      if (hideDuplicates && ch.alreadyImported) return false;
      if (hdOnly && !ch.hd) return false;
      return true;
    });
  }, [scanResult, hideDrm, hideDuplicates, hdOnly]);

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim()) {
      setError('Enter your HDHomeRun IP address or hostname (e.g. 192.168.1.50).');
      return;
    }
    setScanning(true);
    setError(null);
    setScanResult(null);
    try {
      const res = await api.scanHdhr(host.trim());
      setScanResult(res);
      const defaults = new Set(
        res.channels
          .filter((c) => !c.drm && !c.alreadyImported)
          .map((c) => c.url)
      );
      setSelectedUrls(defaults);
      if (res.totalCount === 0) {
        setError('Connected to HDHomeRun, but no channels were returned. Run a channel scan on the tuner first.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan HDHomeRun device.');
    } finally {
      setScanning(false);
    }
  };

  const toggleChannel = (url: string) => {
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  };

  const handleSelectAllVisible = (checked: boolean) => {
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      for (const ch of visibleChannels) {
        if (ch.drm) continue;
        if (checked) next.add(ch.url);
        else next.delete(ch.url);
      }
      return next;
    });
  };

  const selectedVisibleCount = visibleChannels.filter((c) => selectedUrls.has(c.url)).length;

  const handleImport = async () => {
    if (!scanResult) return;
    const chosen = visibleChannels.filter((c) => selectedUrls.has(c.url));
    if (chosen.length === 0) {
      setError('Select at least one OTA channel to import.');
      return;
    }

    setImporting(true);
    setError(null);
    try {
      await api.importHdhr({
        deviceName: `${scanResult.device.friendlyName} (${scanResult.device.modelNumber})`,
        skipDuplicates: hideDuplicates,
        channels: chosen.map((ch) => ({
          number: ch.suggestedNumber,
          name: `${ch.guideName} (${ch.guideNumber})`,
          group: group.trim() || 'OTA (HDHomeRun)',
          tvgId: ch.guideNumber,
          guideNumber: ch.guideNumber,
          sourceUrl: ch.url,
          profile: profileMode === 'auto' ? ch.recommendedProfile : profileMode,
          deinterlace:
            profileMode === 'remux' ? false : ch.recommendedDeinterlace,
          preserveCaptions: true,
          extractWebVttCaptions: true,
          preserveAudioDescription: true,
        })),
      });
      await onImported();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import HDHomeRun channels.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hdhr-modal-title"
    >
      <div className="gw-card max-h-[90vh] w-full max-w-4xl overflow-y-auto shadow-2xl">
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <Antenna className="h-4 w-4" style={{ color: 'var(--accent-text)' }} aria-hidden="true" />
            <h3 id="hdhr-modal-title" className="text-sm font-semibold">
              Import HDHomeRun OTA / Cable Tuner Channels
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 transition hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Close HDHomeRun import dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          <p style={{ color: 'var(--text-secondary)' }}>
            Discover over-the-air channels directly from a LAN SiliconDust HDHomeRun tuner. Channels are
            normalized to H.264/AAC with <strong>CEA-608/708 + Live WebVTT</strong> captions and{' '}
            <strong>Audio Description (AD/SAP)</strong> preserved so Jellyfin &amp; Smart TVs Direct Play without
            stripping captions — and 1-to-many fan-out protects your physical tuners.
          </p>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border px-3 py-2.5"
              style={{
                backgroundColor: 'var(--danger-bg)',
                borderColor: 'var(--danger-border)',
                color: 'var(--danger-text)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Tuner scan form */}
          <form onSubmit={handleScan} className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label htmlFor="hdhr-host" className="mb-1 block font-medium">
                HDHomeRun IP Address or Hostname
              </label>
              <input
                id="hdhr-host"
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="e.g. 192.168.1.50 or http://hdhomerun.local"
                className="gw-input w-full px-3 py-2 font-mono text-xs"
                required
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="hdhr-group" className="mb-1 block font-medium">
                Channel Group
              </label>
              <input
                id="hdhr-group"
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="OTA (HDHomeRun)"
                className="gw-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div className="flex items-end sm:col-span-3">
              <button
                type="submit"
                disabled={scanning}
                className="gw-btn-primary inline-flex w-full items-center justify-center gap-1.5 px-3 py-2 text-xs"
              >
                <Search className="h-3.5 w-3.5" />
                {scanning ? 'Scanning...' : 'Scan Tuner'}
              </button>
            </div>
          </form>

          {scanResult && (
            <>
              {/* Device summary */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3"
                style={{
                  backgroundColor: 'var(--ok-bg)',
                  borderColor: 'var(--ok-border)',
                  color: 'var(--ok-text)',
                }}
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <div>
                    <div className="font-semibold">
                      {scanResult.device.friendlyName} · {scanResult.device.modelNumber}
                      {scanResult.device.tunerCount ? ` (${scanResult.device.tunerCount} tuners)` : ''}
                    </div>
                    <div className="text-[11px] opacity-90">
                      Found {scanResult.totalCount} channels
                      {scanResult.duplicateCount > 0 ? ` · ${scanResult.duplicateCount} already imported` : ''}
                      {scanResult.drmCount > 0 ? ` · ${scanResult.drmCount} DRM-protected` : ''}
                      {scanResult.device.firmwareVersion ? ` · FW ${scanResult.device.firmwareVersion}` : ''}
                    </div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  ADA CC + WebVTT + AD Enabled
                </span>
              </div>

              {/* Filter & profile options */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3.5 py-2.5"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
              >
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={hideDuplicates}
                      onChange={(e) => setHideDuplicates(e.target.checked)}
                    />
                    Hide already imported
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={hideDrm}
                      onChange={(e) => setHideDrm(e.target.checked)}
                    />
                    Hide DRM channels
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={hdOnly}
                      onChange={(e) => setHdOnly(e.target.checked)}
                    />
                    HD only
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="hdhr-profile" style={{ color: 'var(--text-secondary)' }}>
                    Profile:
                  </label>
                  <select
                    id="hdhr-profile"
                    value={profileMode}
                    onChange={(e) => setProfileMode(e.target.value as 'auto' | TranscodeProfile)}
                    className="gw-input px-2 py-1 text-xs"
                  >
                    <option value="auto">Auto (H.264/AAC for MPEG-2 OTA)</option>
                    <option value="transcode-h264">Force H.264 + AAC (ADA Safe)</option>
                    <option value="transcode-720p">Force 720p @ 3.5 Mbps</option>
                    <option value="remux">Remux / Copy (Original Codec)</option>
                  </select>
                </div>
              </div>

              {/* Lineup table */}
              <div
                className="max-h-72 overflow-y-auto rounded-md border"
                style={{ borderColor: 'var(--border)' }}
              >
                <table className="w-full text-left text-xs">
                  <thead
                    className="sticky top-0 border-b"
                    style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
                  >
                    <tr>
                      <th className="w-9 px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label="Select all visible HDHomeRun channels"
                          checked={
                            visibleChannels.length > 0 &&
                            visibleChannels.every((c) => c.drm || selectedUrls.has(c.url))
                          }
                          onChange={(e) => handleSelectAllVisible(e.target.checked)}
                        />
                      </th>
                      <th className="px-2 py-2 font-medium">OTA #</th>
                      <th className="px-2 py-2 font-medium">Gateway #</th>
                      <th className="px-2 py-2 font-medium">Station Name</th>
                      <th className="px-2 py-2 font-medium">Codecs</th>
                      <th className="px-2 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {visibleChannels.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center" style={{ color: 'var(--text-muted)' }}>
                          No channels match the current filters.
                        </td>
                      </tr>
                    ) : (
                      visibleChannels.map((ch) => {
                        const checked = selectedUrls.has(ch.url);
                        return (
                          <tr key={ch.url} className="hover:opacity-95">
                            <td className="px-3 py-2">
                              <input
                                type="checkbox"
                                disabled={ch.drm}
                                checked={checked}
                                onChange={() => toggleChannel(ch.url)}
                                aria-label={`Select ${ch.guideName} ${ch.guideNumber}`}
                              />
                            </td>
                            <td className="px-2 py-2 font-mono">{ch.guideNumber}</td>
                            <td className="px-2 py-2 font-mono" style={{ color: 'var(--text-muted)' }}>
                              {ch.suggestedNumber}
                            </td>
                            <td className="px-2 py-2 font-medium">
                              {ch.guideName}
                              {ch.hd && (
                                <span
                                  className="ml-1.5 rounded px-1 py-0.5 text-[10px] font-semibold"
                                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                                >
                                  HD
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-2 font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {ch.videoCodec}/{ch.audioCodec}
                            </td>
                            <td className="px-2 py-2">
                              {ch.drm ? (
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)' }}
                                >
                                  DRM Locked
                                </span>
                              ) : ch.alreadyImported ? (
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px]"
                                  style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                                >
                                  Already Imported
                                </span>
                              ) : (
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                                  style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
                                >
                                  Ready ({ch.recommendedProfile})
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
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
              disabled={importing || selectedVisibleCount === 0}
              onClick={handleImport}
              className="gw-btn-primary px-4 py-2 text-xs"
            >
              {importing ? 'Importing...' : `Import ${selectedVisibleCount} OTA Channel${selectedVisibleCount === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
