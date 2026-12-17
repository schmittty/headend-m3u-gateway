import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ConfigStore } from './store.js';
import type {
  VodAdaStatus,
  VodAssetAudit,
  VodAudioInfo,
  VodAuditSummary,
  VodSubtitleInfo,
} from './types.js';

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.mov', '.m4v', '.ts', '.webm']);
const SUBTITLE_EXTS = new Set(['.vtt', '.srt']);

interface FfprobeVodStream {
  index?: number;
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  channels?: number;
  closed_captions?: number;
  tags?: Record<string, string>;
  disposition?: Record<string, number>;
}

interface CachedProbe {
  sig: string;
  durationSeconds: number | null;
  videoCodec: string | null;
  width: number | null;
  height: number | null;
  hasClosedCaptions: boolean;
  embeddedSubtitles: VodSubtitleInfo[];
  audioTracks: VodAudioInfo[];
}

function encodeAssetId(relPath: string): string {
  return Buffer.from(relPath, 'utf-8').toString('base64url');
}

function decodeAssetId(id: string): string | null {
  try {
    const decoded = Buffer.from(id, 'base64url').toString('utf-8');
    if (!decoded || decoded.includes('\0')) return null;
    return decoded;
  } catch {
    return null;
  }
}

function cleanTitle(fileName: string): string {
  const stem = fileName.replace(/\.[^.]+$/, '');
  return stem.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim() || fileName;
}

function parseSidecarMetadata(videoStem: string, subFileName: string): VodSubtitleInfo {
  const ext = path.extname(subFileName).toLowerCase();
  const format = ext === '.vtt' ? 'vtt' : 'srt';
  const remainder = subFileName.slice(videoStem.length, subFileName.length - ext.length);
  const tokens = remainder
    .split('.')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const isSdh = tokens.some((t) => ['sdh', 'cc', 'hi', 'ada', 'captions'].includes(t));
  const langToken = tokens.find((t) => /^[a-z]{2,3}$/.test(t) && !['sdh', 'cc', 'hi', 'ada', 'sub'].includes(t));
  const language = langToken || 'en';
  const label = `${language.toUpperCase()}${isSdh ? ' (SDH / CC)' : ' Captions'} [${format.toUpperCase()}]`;

  return {
    fileName: subFileName,
    language,
    label,
    format,
    isSdh,
    source: 'sidecar',
  };
}

/**
 * Converts SubRip (.srt) text into RFC-compliant WebVTT format.
 */
export function convertSrtToWebVtt(srtText: string): string {
  const cleaned = srtText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (/^WEBVTT/i.test(cleaned)) {
    return cleaned + '\n';
  }
  const blocks = cleaned.split(/\n{2,}/);
  const out: string[] = ['WEBVTT', ''];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    if (lines.length === 0) continue;
    let startIdx = 0;
    // Strip optional numeric SRT cue index
    if (/^\d+$/.test(lines[0].trim()) && lines.length >= 2 && lines[1].includes('-->')) {
      startIdx = 1;
    }
    const timingLine = lines[startIdx];
    if (!timingLine || !timingLine.includes('-->')) continue;
    const vttTiming = timingLine.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    const cueText = lines.slice(startIdx + 1).join('\n').trim();
    if (!cueText) continue;
    out.push(vttTiming);
    out.push(cueText);
    out.push('');
  }

  return out.join('\n').trimEnd() + '\n';
}

export class VodAdaManager {
  private readonly store: ConfigStore;
  private readonly probeCache = new Map<string, CachedProbe>();
  private lastSummary: VodAuditSummary | null = null;

  constructor(store: ConfigStore) {
    this.store = store;
  }

  getConfiguredDir(): string {
    return (this.store.getSettings().vodMediaDir || process.env.VOD_MEDIA_DIR || '').trim();
  }

  getLastSummary(): VodAuditSummary | null {
    return this.lastSummary;
  }

  private resolveSafePath(relativePath: string): { root: string; fullPath: string; relPosix: string } {
    const rootDir = this.getConfiguredDir();
    if (!rootDir) {
      throw new Error('VOD Media Directory is not configured in System settings.');
    }
    const resolvedRoot = path.resolve(rootDir);
    const fullPath = path.resolve(resolvedRoot, relativePath);
    if (fullPath !== resolvedRoot && !fullPath.startsWith(resolvedRoot + path.sep)) {
      throw new Error('Invalid VOD asset path.');
    }
    const relPosix = path.relative(resolvedRoot, fullPath).split(path.sep).join('/');
    return { root: resolvedRoot, fullPath, relPosix };
  }

  resolveAssetById(assetId: string): { fullPath: string; relPosix: string; dir: string; fileName: string; stem: string } | null {
    const rel = decodeAssetId(assetId);
    if (!rel) return null;
    try {
      const { fullPath, relPosix } = this.resolveSafePath(rel);
      if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) return null;
      const ext = path.extname(fullPath).toLowerCase();
      if (!VIDEO_EXTS.has(ext)) return null;
      const fileName = path.basename(fullPath);
      return {
        fullPath,
        relPosix,
        dir: path.dirname(fullPath),
        fileName,
        stem: fileName.slice(0, fileName.length - ext.length),
      };
    } catch {
      return null;
    }
  }

  resolveSidecarPath(assetId: string, sidecarFileName: string): { fullPath: string; format: 'vtt' | 'srt' } | null {
    const asset = this.resolveAssetById(assetId);
    if (!asset) return null;
    if (sidecarFileName.includes('/') || sidecarFileName.includes('\\') || sidecarFileName.includes('..')) {
      return null;
    }
    const ext = path.extname(sidecarFileName).toLowerCase();
    if (!SUBTITLE_EXTS.has(ext)) return null;
    const fullPath = path.join(asset.dir, sidecarFileName);
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) return null;
    return { fullPath, format: ext === '.vtt' ? 'vtt' : 'srt' };
  }

  private async probeFile(fullPath: string, stat: fs.Stats): Promise<CachedProbe> {
    const sig = `${Math.floor(stat.mtimeMs)}:${stat.size}`;
    const cached = this.probeCache.get(fullPath);
    if (cached && cached.sig === sig) {
      return cached;
    }

    const ffprobePath = this.store.getSettings().ffprobePath || 'ffprobe';
    const result = await new Promise<CachedProbe>((resolve) => {
      execFile(
        ffprobePath,
        ['-v', 'quiet', '-print_format', 'json', '-show_streams', '-show_format', fullPath],
        { timeout: 8000, maxBuffer: 2 * 1024 * 1024 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve({
              sig,
              durationSeconds: null,
              videoCodec: null,
              width: null,
              height: null,
              hasClosedCaptions: false,
              embeddedSubtitles: [],
              audioTracks: [],
            });
            return;
          }
          try {
            const parsed = JSON.parse(stdout) as {
              streams?: FfprobeVodStream[];
              format?: { duration?: string };
            };
            const streams = parsed.streams || [];
            const video = streams.find((s) => s.codec_type === 'video');
            const audioStreams = streams.filter((s) => s.codec_type === 'audio');
            const subStreams = streams.filter((s) => s.codec_type === 'subtitle');

            const durRaw = parsed.format?.duration ? parseFloat(parsed.format.duration) : NaN;
            const durationSeconds = Number.isFinite(durRaw) ? Math.round(durRaw) : null;

            const audioTracks: VodAudioInfo[] = audioStreams.map((s, idx) => {
              const title = (s.tags?.title || s.tags?.handler_name || '').trim();
              const isAd =
                s.disposition?.visual_impaired === 1 ||
                s.disposition?.descriptions === 1 ||
                /\b(ad|adp|dvs|audio\s*desc|descrip|visual|narra)\b/i.test(title);
              return {
                audioIndex: idx,
                codec: s.codec_name || 'unknown',
                channels: s.channels || 2,
                language: (s.tags?.language || 'en').toLowerCase().slice(0, 3),
                title: title || (isAd ? 'Audio Description (AD)' : idx === 0 ? 'Main Audio' : `Audio ${idx + 1}`),
                isAudioDescription: isAd,
              };
            });

            const embeddedSubtitles: VodSubtitleInfo[] = subStreams.map((s, idx) => {
              const lang = (s.tags?.language || 'en').toLowerCase().slice(0, 3);
              const title = (s.tags?.title || '').trim();
              const isSdh =
                s.disposition?.hearing_impaired === 1 || /\b(sdh|cc|hi|captions)\b/i.test(title);
              return {
                language: lang,
                label: title || `${lang.toUpperCase()} Embedded (${s.codec_name || 'sub'})`,
                format: s.codec_name || 'sub',
                isSdh,
                source: 'embedded',
                streamIndex: idx,
              };
            });

            resolve({
              sig,
              durationSeconds,
              videoCodec: video?.codec_name || null,
              width: video?.width || null,
              height: video?.height || null,
              hasClosedCaptions: Boolean(video?.closed_captions === 1),
              embeddedSubtitles,
              audioTracks,
            });
          } catch {
            resolve({
              sig,
              durationSeconds: null,
              videoCodec: null,
              width: null,
              height: null,
              hasClosedCaptions: false,
              embeddedSubtitles: [],
              audioTracks: [],
            });
          }
        }
      );
    });

    this.probeCache.set(fullPath, result);
    return result;
  }

  private walkVideoFiles(rootDir: string, currentDir: string, depth: number, out: string[]): void {
    if (depth > 5 || out.length >= 500) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        this.walkVideoFiles(rootDir, full, depth + 1, out);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (VIDEO_EXTS.has(ext)) {
          out.push(full);
        }
      }
    }
  }

  async scanLibrary(): Promise<VodAuditSummary> {
    const configuredDir = this.getConfiguredDir();
    const scannedAt = new Date().toISOString();

    if (!configuredDir || !fs.existsSync(configuredDir) || !fs.statSync(configuredDir).isDirectory()) {
      const empty: VodAuditSummary = {
        configuredDir,
        dirExists: false,
        scannedAt,
        totalAssets: 0,
        compliantCount: 0,
        extractableCount: 0,
        missingCaptionsCount: 0,
        withAudioDescriptionCount: 0,
        adaCoveragePercent: 100,
        assets: [],
      };
      this.lastSummary = empty;
      return empty;
    }

    const resolvedRoot = path.resolve(configuredDir);
    const videoFiles: string[] = [];
    this.walkVideoFiles(resolvedRoot, resolvedRoot, 0, videoFiles);
    videoFiles.sort((a, b) => a.localeCompare(b));

    const assets: VodAssetAudit[] = [];

    for (const fullPath of videoFiles) {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }

      const relPosix = path.relative(resolvedRoot, fullPath).split(path.sep).join('/');
      const parts = relPosix.split('/');
      const library = parts.length > 1 ? parts[0] : 'General Library';
      const fileName = path.basename(fullPath);
      const ext = path.extname(fileName);
      const stem = fileName.slice(0, fileName.length - ext.length);
      const dir = path.dirname(fullPath);

      // Find matching sidecar .vtt / .srt files in the same directory
      const sidecars: VodSubtitleInfo[] = [];
      try {
        const siblings = fs.readdirSync(dir);
        for (const sib of siblings) {
          const sibExt = path.extname(sib).toLowerCase();
          if (!SUBTITLE_EXTS.has(sibExt)) continue;
          if (sib === `${stem}${sibExt}` || sib.startsWith(`${stem}.`)) {
            sidecars.push(parseSidecarMetadata(stem, sib));
          }
        }
      } catch {
        // ignore
      }

      const probed = await this.probeFile(fullPath, stat);
      const allSubs: VodSubtitleInfo[] = [...sidecars, ...probed.embeddedSubtitles];
      if (probed.hasClosedCaptions) {
        allSubs.push({
          language: 'en',
          label: 'CEA-608/708 Broadcast Closed Captions (In-band)',
          format: 'eia_608',
          isSdh: true,
          source: 'cea608',
        });
      }

      const hasExternalCaptions = sidecars.length > 0;
      const hasEmbeddedSubtitles = probed.embeddedSubtitles.length > 0;
      const hasClosedCaptions = probed.hasClosedCaptions;
      const hasAudioDescription = probed.audioTracks.some((a) => a.isAudioDescription);

      let adaStatus: VodAdaStatus;
      let adaNotes: string;
      if (hasExternalCaptions) {
        adaStatus = 'compliant';
        adaNotes = hasAudioDescription
          ? 'Ready for Jellyfin & /watch: WebVTT/SRT sidecar captions + Audio Description track present.'
          : 'Ready for Jellyfin & /watch: WebVTT/SRT sidecar captions present.';
      } else if (hasEmbeddedSubtitles || hasClosedCaptions) {
        adaStatus = 'extractable';
        adaNotes =
          'Embedded captions detected. Click "Extract WebVTT" to generate a Jellyfin-compatible .en.sdh.vtt sidecar for all TV clients.';
      } else {
        adaStatus = 'missing_captions';
        adaNotes =
          'ADA Action Required: No captions found. Upload a .vtt or .srt file before publishing to Jellyfin or /watch.';
      }

      assets.push({
        id: encodeAssetId(relPosix),
        relativePath: relPosix,
        library,
        title: cleanTitle(fileName),
        fileName,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        durationSeconds: probed.durationSeconds,
        videoCodec: probed.videoCodec,
        width: probed.width,
        height: probed.height,
        hasExternalCaptions,
        hasEmbeddedSubtitles,
        hasClosedCaptions,
        hasAudioDescription,
        subtitles: allSubs,
        audioTracks: probed.audioTracks,
        adaStatus,
        adaNotes,
      });
    }

    const totalAssets = assets.length;
    const compliantCount = assets.filter((a) => a.adaStatus === 'compliant').length;
    const extractableCount = assets.filter((a) => a.adaStatus === 'extractable').length;
    const missingCaptionsCount = assets.filter((a) => a.adaStatus === 'missing_captions').length;
    const withAudioDescriptionCount = assets.filter((a) => a.hasAudioDescription).length;
    const adaCoveragePercent =
      totalAssets > 0 ? Math.round((compliantCount / totalAssets) * 1000) / 10 : 100;

    const summary: VodAuditSummary = {
      configuredDir: resolvedRoot,
      dirExists: true,
      scannedAt,
      totalAssets,
      compliantCount,
      extractableCount,
      missingCaptionsCount,
      withAudioDescriptionCount,
      adaCoveragePercent,
      assets,
    };

    this.lastSummary = summary;
    return summary;
  }

  /**
   * Extracts embedded subtitle stream or CEA-608/708 broadcast closed captions
   * into a Jellyfin-standard `<stem>.<lang>.sdh.vtt` sidecar file.
   */
  async extractCaptionsToWebVtt(
    assetId: string,
    language = 'en'
  ): Promise<{ outputFileName: string; method: 'embedded-subtitle' | 'cea608-subcc'; bytes: number }> {
    const asset = this.resolveAssetById(assetId);
    if (!asset) {
      throw new Error('VOD asset not found.');
    }

    const lang = language.trim().toLowerCase().replace(/[^a-z]/g, '').slice(0, 3) || 'en';
    const outputFileName = `${asset.stem}.${lang}.sdh.vtt`;
    const outputPath = path.join(asset.dir, outputFileName);
    const tmpPath = `${outputPath}.tmp`;
    const ffmpegPath = this.store.getSettings().ffmpegPath || 'ffmpeg';

    const stat = fs.statSync(asset.fullPath);
    const probed = await this.probeFile(asset.fullPath, stat);

    // Try embedded subtitle stream first (mov_text, subrip, webvtt, ass, etc.)
    if (probed.embeddedSubtitles.length > 0) {
      const ok = await new Promise<boolean>((resolve) => {
        execFile(
          ffmpegPath,
          ['-y', '-hide_banner', '-loglevel', 'error', '-i', asset.fullPath, '-map', '0:s:0', '-c:s', 'webvtt', '-f', 'webvtt', tmpPath],
          { timeout: 60000 },
          (err) => resolve(!err && fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 16)
        );
      });

      if (ok) {
        fs.renameSync(tmpPath, outputPath);
        return { outputFileName, method: 'embedded-subtitle', bytes: fs.statSync(outputPath).size };
      }
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }

    // Fallback: extract in-band broadcast CEA-608/708 via lavfi movie=...[out0+subcc]
    const escaped = asset.fullPath.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/:/g, '\\:');
    const ccOk = await new Promise<boolean>((resolve) => {
      execFile(
        ffmpegPath,
        [
          '-y',
          '-hide_banner',
          '-loglevel', 'error',
          '-f', 'lavfi',
          '-i', `movie='${escaped}'[out0+subcc]`,
          '-map', '0:s:0',
          '-c:s', 'webvtt',
          '-f', 'webvtt',
          tmpPath,
        ],
        { timeout: 120000 },
        (err) => resolve(!err && fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 16)
      );
    });

    if (ccOk) {
      fs.renameSync(tmpPath, outputPath);
      return { outputFileName, method: 'cea608-subcc', bytes: fs.statSync(outputPath).size };
    }

    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    throw new Error(
      'No extractable embedded subtitle track or CEA-608 closed captions produced WebVTT cues. Upload a .vtt or .srt caption file instead.'
    );
  }

  /**
   * Saves an uploaded .vtt or .srt caption file next to the VOD asset as Jellyfin-compatible WebVTT.
   */
  saveUploadedCaptions(
    assetId: string,
    rawContent: string,
    language = 'en',
    isSdh = true
  ): { outputFileName: string; bytes: number } {
    const asset = this.resolveAssetById(assetId);
    if (!asset) {
      throw new Error('VOD asset not found.');
    }

    if (!rawContent || !rawContent.trim()) {
      throw new Error('Caption file is empty.');
    }
    if (Buffer.byteLength(rawContent, 'utf-8') > 5 * 1024 * 1024) {
      throw new Error('Caption file must be 5 MB or smaller.');
    }

    const vttText = convertSrtToWebVtt(rawContent);
    if (!vttText.includes('-->')) {
      throw new Error('Caption file does not contain valid WebVTT or SRT cue timestamps (expected "-->").');
    }

    const lang = language.trim().toLowerCase().replace(/[^a-z]/g, '').slice(0, 3) || 'en';
    const outputFileName = `${asset.stem}.${lang}${isSdh ? '.sdh' : ''}.vtt`;
    const outputPath = path.join(asset.dir, outputFileName);
    const tmpPath = `${outputPath}.tmp`;
    fs.writeFileSync(tmpPath, vttText, 'utf-8');
    fs.renameSync(tmpPath, outputPath);

    return {
      outputFileName,
      bytes: Buffer.byteLength(vttText, 'utf-8'),
    };
  }
}
