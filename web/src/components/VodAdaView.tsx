import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  FileWarning,
  Subtitles,
  Upload,
  Sparkles,
  Copy,
  Check,
  FolderOpen,
  Volume2,
} from 'lucide-react';
import { api } from '../api';
import { copyTextToClipboard } from '../clipboard';
import type { UserRole, VodAdaStatus, VodAssetAudit, VodAuditSummary } from '../types';

interface Props {
  role: UserRole;
  onNavigateSystem: () => void;
}

function formatDuration(sec: number | null): string {
  if (!sec || sec <= 0) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export const VodAdaView: React.FC<Props> = ({ role, onNavigateSystem }) => {
  const [audit, setAudit] = useState<VodAuditSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | VodAdaStatus>('all');
  const [libraryFilter, setLibraryFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Caption upload target
  const [uploadTarget, setUploadTarget] = useState<VodAssetAudit | null>(null);
  const [uploadLang, setUploadLang] = useState('en');
  const [uploadSdh, setUploadSdh] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canManage = role === 'admin' || role === 'operator';

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getVodAudit();
      setAudit(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan VOD media directory');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAudit();
  }, [loadAudit]);

  const libraries = useMemo(() => {
    if (!audit) return [];
    const set = new Set<string>();
    for (const a of audit.assets) set.add(a.library);
    return Array.from(set).sort();
  }, [audit]);

  const filteredAssets = useMemo(() => {
    if (!audit) return [];
    const q = search.trim().toLowerCase();
    return audit.assets.filter((a) => {
      if (statusFilter !== 'all' && a.adaStatus !== statusFilter) return false;
      if (libraryFilter !== 'ALL' && a.library !== libraryFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.fileName.toLowerCase().includes(q) ||
        a.library.toLowerCase().includes(q)
      );
    });
  }, [audit, statusFilter, libraryFilter, search]);

  const handleExtract = async (asset: VodAssetAudit) => {
    setBusyId(asset.id);
    setError(null);
    setMessage(null);
    try {
      const res = await api.extractVodCaptions(asset.id, 'en');
      setMessage(`Extracted ${res.outputFileName} (${res.method}) — now ADA compliant for Jellyfin & /watch.`);
      await loadAudit();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract WebVTT captions');
    } finally {
      setBusyId(null);
    }
  };

  const handleTriggerUpload = (asset: VodAssetAudit) => {
    setUploadTarget(asset);
    setTimeout(() => fileInputRef.current?.click(), 0);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !uploadTarget) return;

    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      setBusyId(uploadTarget.id);
      setError(null);
      setMessage(null);
      try {
        const res = await api.uploadVodCaptions({
          assetId: uploadTarget.id,
          content: reader.result,
          language: uploadLang,
          isSdh: uploadSdh,
        });
        setMessage(`Saved ${res.outputFileName} next to ${uploadTarget.fileName} (WebVTT ready for Jellyfin & /watch).`);
        await loadAudit();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save caption file');
      } finally {
        setBusyId(null);
        setUploadTarget(null);
      }
    };
    reader.onerror = () => setError('Unable to read selected caption file.');
    reader.readAsText(file);
  };

  const intakeCmd = './scripts/vod-ada-intake.sh /mnt/incoming/Meetings ./vod-media/Meetings --strict';

  const handleCopyCmd = async () => {
    if (await copyTextToClipboard(intakeCmd)) {
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1600);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">VOD &amp; ADA Compliance</h1>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Audit recorded meetings, trainings, and media-group videos for Jellyfin-ready WebVTT SDH captions and Audio Description tracks.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAudit}
          disabled={loading}
          className="gw-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Scanning...' : 'Rescan VOD Library'}
        </button>
      </div>

      {/* Hidden file input for .vtt / .srt caption uploads */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".vtt,.srt,text/vtt,text/plain"
        onChange={handleFileChange}
        className="hidden"
      />

      {message && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--ok-bg)',
            borderColor: 'var(--ok-border)',
            color: 'var(--ok-text)',
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--danger-bg)',
            borderColor: 'var(--danger-border)',
            color: 'var(--danger-text)',
          }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Summary Cards */}
      {audit && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="gw-card p-4">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              VOD ADA Coverage
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums" style={{ color: 'var(--accent-text)' }}>
              {audit.adaCoveragePercent}%
            </div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {audit.compliantCount} of {audit.totalAssets} ready
            </div>
          </div>

          <div className="gw-card p-4">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              ADA Compliant (WebVTT/SRT)
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{audit.compliantCount}</div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ok-text)' }}>
              Sidecar captions verified
            </div>
          </div>

          <div className="gw-card p-4">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Extractable Captions
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{audit.extractableCount}</div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--warn-text)' }}>
              1-click extract to .vtt
            </div>
          </div>

          <div className="gw-card p-4">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Missing Captions
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{audit.missingCaptionsCount}</div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--danger-text)' }}>
              Requires .vtt/.srt upload
            </div>
          </div>

          <div className="gw-card p-4">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Audio Description (AD)
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{audit.withAudioDescriptionCount}</div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Multi-track AD detected
            </div>
          </div>
        </div>
      )}

      {/* Unconfigured or missing directory callout */}
      {audit && !audit.dirExists && (
        <div
          className="gw-card flex flex-wrap items-center justify-between gap-4 p-5 text-xs"
          style={{ borderColor: 'var(--warn-border)' }}
        >
          <div className="flex items-start gap-3">
            <FolderOpen className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--warn-text)' }} />
            <div>
              <div className="font-semibold">
                {audit.configuredDir
                  ? `VOD Media Directory not found: ${audit.configuredDir}`
                  : 'VOD Media Directory is not configured yet'}
              </div>
              <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>
                Set the shared VOD directory (for example <code>/app/vod-media</code> mounted to{' '}
                <code>./vod-media</code> with folders like <code>Meetings/</code>, <code>Trainings/</code>, and{' '}
                <code>MediaGroup/</code>) in System settings so both Jellyfin and this ADA auditor inspect the same library.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onNavigateSystem}
            className="gw-btn-primary px-3.5 py-2 text-xs"
          >
            Configure VOD Directory
          </button>
        </div>
      )}

      {/* Asset Table */}
      {audit && audit.dirExists && (
        <div className="gw-card overflow-hidden">
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 text-xs"
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search meetings, trainings, filenames..."
                className="gw-input w-64 px-3 py-1.5 text-xs"
              />

              <select
                aria-label="Filter by VOD library folder"
                value={libraryFilter}
                onChange={(e) => setLibraryFilter(e.target.value)}
                className="gw-input px-2.5 py-1.5 text-xs"
              >
                <option value="ALL">All folders ({audit.totalAssets})</option>
                {libraries.map((lib) => (
                  <option key={lib} value={lib}>
                    {lib}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by ADA status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | VodAdaStatus)}
                className="gw-input px-2.5 py-1.5 text-xs"
              >
                <option value="all">All ADA statuses</option>
                <option value="compliant">ADA Compliant</option>
                <option value="extractable">Extractable Embedded CC</option>
                <option value="missing_captions">Missing Captions</option>
              </select>
            </div>

            {canManage && (
              <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <label htmlFor="vod-upload-lang">Upload lang:</label>
                <input
                  id="vod-upload-lang"
                  type="text"
                  value={uploadLang}
                  onChange={(e) => setUploadLang(e.target.value)}
                  className="gw-input w-14 px-2 py-1 font-mono text-[11px]"
                />
                <label className="inline-flex cursor-pointer items-center gap-1">
                  <input
                    type="checkbox"
                    checked={uploadSdh}
                    onChange={(e) => setUploadSdh(e.target.checked)}
                  />
                  SDH tag
                </label>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead
                className="border-b"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
              >
                <tr>
                  <th className="px-4 py-2.5 font-medium">Video Asset</th>
                  <th className="px-3 py-2.5 font-medium">Folder</th>
                  <th className="px-3 py-2.5 font-medium">Media Info</th>
                  <th className="px-3 py-2.5 font-medium">ADA Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Remediation</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {filteredAssets.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                      {audit.totalAssets === 0
                        ? `No video files found in ${audit.configuredDir}. Drop .mp4/.mkv recordings into subfolders like Meetings/ or Trainings/ and rescan.`
                        : 'No VOD assets match your current search/filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredAssets.map((asset) => {
                    const isBusy = busyId === asset.id;
                    return (
                      <tr key={asset.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{asset.title}</div>
                          <div className="mt-0.5 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {asset.relativePath}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {asset.subtitles.map((s, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                                style={{
                                  backgroundColor:
                                    s.source === 'sidecar' ? 'var(--ok-bg)' : 'var(--bg-subtle)',
                                  color:
                                    s.source === 'sidecar' ? 'var(--ok-text)' : 'var(--text-secondary)',
                                }}
                              >
                                <Subtitles className="h-3 w-3" />
                                {s.label}
                              </span>
                            ))}
                            {asset.hasAudioDescription && (
                              <span
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
                                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                              >
                                <Volume2 className="h-3 w-3" />
                                Audio Description
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-secondary)' }}>
                          {asset.library}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          <div>
                            {asset.videoCodec || '?'}
                            {asset.width ? ` ${asset.width}×${asset.height}` : ''}
                          </div>
                          <div style={{ color: 'var(--text-muted)' }}>
                            {formatDuration(asset.durationSeconds)} · {formatSize(asset.sizeBytes)}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          {asset.adaStatus === 'compliant' && (
                            <span
                              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              ADA Ready
                            </span>
                          )}
                          {asset.adaStatus === 'extractable' && (
                            <span
                              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }}
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              Extractable CC
                            </span>
                          )}
                          {asset.adaStatus === 'missing_captions' && (
                            <span
                              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)' }}
                            >
                              <FileWarning className="h-3.5 w-3.5" />
                              Missing CC
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {canManage ? (
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {(asset.hasEmbeddedSubtitles || asset.hasClosedCaptions) && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleExtract(asset)}
                                  className="gw-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
                                >
                                  <Sparkles className="h-3 w-3" style={{ color: 'var(--accent-text)' }} />
                                  {isBusy ? 'Working...' : 'Extract WebVTT'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleTriggerUpload(asset)}
                                className="gw-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
                              >
                                <Upload className="h-3 w-3" />
                                Upload .vtt / .srt
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Read-only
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
        </div>
      )}

      {/* Automated CLI Intake Pipeline Reference */}
      <div className="gw-card space-y-2.5 p-5 text-xs">
        <h2 className="text-sm font-semibold">Automated Batch VOD ADA Intake Script (Cron / Watch Folder)</h2>
        <p style={{ color: 'var(--text-secondary)' }}>
          Use the bundled <code>scripts/vod-ada-intake.sh</code> script to normalize recorded meetings and trainings
          to Direct-Play H.264/AAC MP4 (with <code>-a53cc 1</code> and all Audio Description tracks intact),
          extract CEA-608/708 or embedded subtitles to <code>.en.sdh.vtt</code>, and flag non-compliant files before
          Jellyfin publishes them:
        </p>
        <div className="flex items-center gap-2">
          <code
            className="min-w-0 flex-1 overflow-x-auto rounded border px-3 py-2 font-mono text-[11px]"
            style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border)' }}
          >
            {intakeCmd}
          </code>
          <button
            type="button"
            onClick={handleCopyCmd}
            className="gw-btn-secondary inline-flex shrink-0 items-center gap-1 px-2.5 py-2 text-xs"
          >
            {copiedCmd ? <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} /> : <Copy className="h-3.5 w-3.5" />}
            {copiedCmd ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
    </div>
  );
};
