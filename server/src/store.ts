import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { BrandingInfo, Channel, GatewaySettings, ImportChannelInput, StoreData } from './types.js';

const DEFAULT_SETTINGS: GatewaySettings = {
  serverName: 'Headend M3U Gateway',
  serverSubtitle: 'On-premise IP headend to HLS & HTTP-TS distribution.',
  loginNotice: 'Authorized staff only. Sign-ins are recorded.',
  footerText: 'Headend M3U Gateway',
  publicBaseUrl: '',
  multicastInterface: '',
  idleTimeoutSeconds: 60,
  hlsSegmentDuration: 2,
  hlsListSize: 6,
  startupTimeoutSeconds: 12,
  ffmpegPath: process.env.FFMPEG_PATH || 'ffmpeg',
  ffprobePath: process.env.FFPROBE_PATH || 'ffprobe',
  iptvCorsEnabled: true,
  iptvCorsOrigins: '*',
  iptvCorsAllowPrivateNetwork: true,
  apiCorsOrigins: '',
  portalEnabled: true,
  portalTitle: '',
  portalAccentColor: '#0f7f72',
  portalAccessibilityStatement:
    'This streaming portal conforms to WCAG 2.1 Level AA and preserves Closed Captions (CEA-608/708 & WebVTT) and Audio Description (AD/SAP) tracks. For accessibility assistance or caption requests, contact the Broadcast & Media Operations team.',
  vodMediaDir: process.env.VOD_MEDIA_DIR || '',
};

export function slugifyId(name: string, number: number): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = crypto.randomBytes(2).toString('hex');
  return `${number}-${base || 'ch'}-${suffix}`;
}

const ALLOWED_LOGO_TYPES: Record<string, { ext: string; contentType: string }> = {
  'image/png': { ext: 'png', contentType: 'image/png' },
  'image/jpeg': { ext: 'jpg', contentType: 'image/jpeg' },
  'image/webp': { ext: 'webp', contentType: 'image/webp' },
  'image/gif': { ext: 'gif', contentType: 'image/gif' },
  'image/svg+xml': { ext: 'svg', contentType: 'image/svg+xml' },
};

const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB

export class ConfigStore {
  private readonly dataDir: string;
  private readonly filePath: string;
  private data: StoreData;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, 'channels.json');
    this.data = this.load();
  }

  private normalizeChannel(raw: Partial<Channel>): Channel {
    const now = new Date().toISOString();
    const adIdx =
      raw.audioDescriptionTrackIndex !== undefined &&
      raw.audioDescriptionTrackIndex !== null &&
      Number.isFinite(Number(raw.audioDescriptionTrackIndex))
        ? Math.max(0, Math.floor(Number(raw.audioDescriptionTrackIndex)))
        : null;

    return {
      id: raw.id || slugifyId(raw.name || 'ch', raw.number || 1),
      number: Number.isFinite(Number(raw.number)) ? Math.floor(Number(raw.number)) : 1,
      name: (raw.name || 'Channel').trim(),
      group: (raw.group || 'General').trim(),
      logoUrl: (raw.logoUrl || '').trim(),
      tvgId: (raw.tvgId || '').trim(),
      sourceUrl: (raw.sourceUrl || '').trim(),
      sourceType: raw.sourceType || 'auto',
      profile: raw.profile || 'remux',
      deinterlace: Boolean(raw.deinterlace),
      alwaysOn: Boolean(raw.alwaysOn),
      enabled: raw.enabled ?? true,
      preserveCaptions: raw.preserveCaptions ?? true,
      extractWebVttCaptions: raw.extractWebVttCaptions ?? true,
      preserveAudioDescription: raw.preserveAudioDescription ?? true,
      audioDescriptionTrackIndex: adIdx,
      captionLanguage: (raw.captionLanguage || 'en').trim().toLowerCase().slice(0, 8) || 'en',
      notes: (raw.notes || '').trim(),
      createdAt: raw.createdAt || now,
      updatedAt: raw.updatedAt || now,
    };
  }

  private load(): StoreData {
    if (!fs.existsSync(this.filePath)) {
      const initial: StoreData = {
        version: 1,
        settings: { ...DEFAULT_SETTINGS },
        channels: [],
      };
      this.saveAtomic(initial);
      return initial;
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      return {
        version: parsed.version ?? 1,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
        channels: Array.isArray(parsed.channels) ? parsed.channels.map((c) => this.normalizeChannel(c)) : [],
      };
    } catch (err) {
      console.error('Failed to parse channels.json, starting with defaults:', err);
      return {
        version: 1,
        settings: { ...DEFAULT_SETTINGS },
        channels: [],
      };
    }
  }

  private saveAtomic(data: StoreData): void {
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.filePath);
  }

  private persist(): void {
    this.saveAtomic(this.data);
  }

  getCustomLogoFile(): { filePath: string; contentType: string; mtimeMs: number } | null {
    for (const info of Object.values(ALLOWED_LOGO_TYPES)) {
      const candidate = path.join(this.dataDir, `custom-logo.${info.ext}`);
      if (fs.existsSync(candidate)) {
        try {
          const stat = fs.statSync(candidate);
          return { filePath: candidate, contentType: info.contentType, mtimeMs: Math.floor(stat.mtimeMs) };
        } catch {
          // ignore race
        }
      }
    }
    return null;
  }

  saveCustomLogo(dataUrl: string): BrandingInfo {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
    if (!match) {
      throw new Error('Invalid image format. Upload a PNG, JPEG, WebP, GIF, or SVG image.');
    }
    const mime = match[1].toLowerCase();
    const spec = ALLOWED_LOGO_TYPES[mime];
    if (!spec) {
      throw new Error(`Unsupported image type "${mime}". Allowed: PNG, JPEG, WebP, GIF, SVG.`);
    }

    const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (buf.length === 0) {
      throw new Error('Uploaded image file is empty.');
    }
    if (buf.length > MAX_LOGO_BYTES) {
      throw new Error('Logo image must be 2 MB or smaller.');
    }

    // Basic safety check for SVG uploads (reject inline <script> tags)
    if (mime === 'image/svg+xml') {
      const text = buf.toString('utf-8');
      if (/<script\b/i.test(text) || /\bon\w+\s*=/i.test(text)) {
        throw new Error('SVG files containing scripts or event handlers are not allowed.');
      }
    }

    this.deleteCustomLogo();
    const target = path.join(this.dataDir, `custom-logo.${spec.ext}`);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, target);
    return this.getBranding();
  }

  deleteCustomLogo(): BrandingInfo {
    for (const info of Object.values(ALLOWED_LOGO_TYPES)) {
      const candidate = path.join(this.dataDir, `custom-logo.${info.ext}`);
      if (fs.existsSync(candidate)) {
        try {
          fs.unlinkSync(candidate);
        } catch {
          // ignore
        }
      }
    }
    return this.getBranding();
  }

  getSettings(): GatewaySettings {
    return { ...this.data.settings };
  }

  getBranding(): BrandingInfo {
    const s = this.data.settings;
    const logo = this.getCustomLogoFile();
    return {
      serverName: s.serverName || DEFAULT_SETTINGS.serverName,
      serverSubtitle: s.serverSubtitle ?? DEFAULT_SETTINGS.serverSubtitle,
      loginNotice: s.loginNotice ?? DEFAULT_SETTINGS.loginNotice,
      footerText: s.footerText ?? DEFAULT_SETTINGS.footerText,
      logoUrl: logo ? `/branding/logo?v=${logo.mtimeMs}` : '',
      portalEnabled: s.portalEnabled ?? true,
      portalTitle: s.portalTitle || s.serverName || DEFAULT_SETTINGS.serverName,
      portalAccentColor: s.portalAccentColor || DEFAULT_SETTINGS.portalAccentColor,
      portalAccessibilityStatement:
        s.portalAccessibilityStatement || DEFAULT_SETTINGS.portalAccessibilityStatement,
    };
  }

  updateSettings(patch: Partial<GatewaySettings>): GatewaySettings {
    const next: GatewaySettings = {
      ...this.data.settings,
      ...patch,
    };
    next.idleTimeoutSeconds = Math.max(10, Number(next.idleTimeoutSeconds) || 60);
    next.hlsSegmentDuration = Math.max(1, Math.min(10, Number(next.hlsSegmentDuration) || 2));
    next.hlsListSize = Math.max(3, Math.min(20, Number(next.hlsListSize) || 6));
    next.startupTimeoutSeconds = Math.max(3, Math.min(30, Number(next.startupTimeoutSeconds) || 12));
    next.publicBaseUrl = (next.publicBaseUrl || '').trim().replace(/\/+$/, '');
    next.multicastInterface = (next.multicastInterface || '').trim();
    next.serverName = (next.serverName || DEFAULT_SETTINGS.serverName).trim();
    next.serverSubtitle = (next.serverSubtitle ?? '').trim();
    next.loginNotice = (next.loginNotice ?? '').trim();
    next.footerText = (next.footerText ?? '').trim();
    next.ffmpegPath = (next.ffmpegPath || 'ffmpeg').trim();
    next.ffprobePath = (next.ffprobePath || 'ffprobe').trim();
    next.iptvCorsEnabled = patch.iptvCorsEnabled !== undefined ? Boolean(patch.iptvCorsEnabled) : next.iptvCorsEnabled;
    next.iptvCorsOrigins = (next.iptvCorsOrigins ?? '*').trim() || '*';
    next.iptvCorsAllowPrivateNetwork =
      patch.iptvCorsAllowPrivateNetwork !== undefined
        ? Boolean(patch.iptvCorsAllowPrivateNetwork)
        : next.iptvCorsAllowPrivateNetwork;
    next.apiCorsOrigins = (next.apiCorsOrigins ?? '').trim();
    next.portalEnabled = patch.portalEnabled !== undefined ? Boolean(patch.portalEnabled) : (next.portalEnabled ?? true);
    next.portalTitle = (next.portalTitle ?? '').trim();
    const rawAccent = (next.portalAccentColor || DEFAULT_SETTINGS.portalAccentColor).trim();
    next.portalAccentColor = /^#[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent : DEFAULT_SETTINGS.portalAccentColor;
    next.portalAccessibilityStatement = (next.portalAccessibilityStatement ?? '').trim();
    next.vodMediaDir = (next.vodMediaDir ?? '').trim();
    this.data.settings = next;
    this.persist();
    return this.getSettings();
  }

  listChannels(): Channel[] {
    return [...this.data.channels].sort((a, b) => a.number - b.number || a.name.localeCompare(b.name));
  }

  getChannel(id: string): Channel | undefined {
    return this.data.channels.find((ch) => ch.id === id);
  }

  nextChannelNumber(): number {
    if (this.data.channels.length === 0) return 1;
    return Math.max(...this.data.channels.map((c) => c.number)) + 1;
  }

  createChannel(input: ImportChannelInput): Channel {
    const now = new Date().toISOString();
    const number = input.number && Number.isFinite(input.number) ? Math.floor(input.number) : this.nextChannelNumber();
    const name = input.name.trim();
    const adIdx =
      input.audioDescriptionTrackIndex !== undefined &&
      input.audioDescriptionTrackIndex !== null &&
      Number.isFinite(Number(input.audioDescriptionTrackIndex))
        ? Math.max(0, Math.floor(Number(input.audioDescriptionTrackIndex)))
        : null;
    const channel: Channel = {
      id: slugifyId(name, number),
      number,
      name,
      group: (input.group || 'General').trim(),
      logoUrl: (input.logoUrl || '').trim(),
      tvgId: (input.tvgId || '').trim(),
      sourceUrl: input.sourceUrl.trim(),
      sourceType: input.sourceType || 'auto',
      profile: input.profile || 'remux',
      deinterlace: Boolean(input.deinterlace),
      alwaysOn: Boolean(input.alwaysOn),
      enabled: input.enabled ?? true,
      preserveCaptions: input.preserveCaptions ?? true,
      extractWebVttCaptions: input.extractWebVttCaptions ?? true,
      preserveAudioDescription: input.preserveAudioDescription ?? true,
      audioDescriptionTrackIndex: adIdx,
      captionLanguage: (input.captionLanguage || 'en').trim().toLowerCase().slice(0, 8) || 'en',
      notes: (input.notes || '').trim(),
      createdAt: now,
      updatedAt: now,
    };
    this.data.channels.push(channel);
    this.persist();
    return channel;
  }

  updateChannel(id: string, patch: Partial<ImportChannelInput>): Channel | undefined {
    const idx = this.data.channels.findIndex((c) => c.id === id);
    if (idx === -1) return undefined;
    const existing = this.data.channels[idx];
    const nextAdIdx =
      patch.audioDescriptionTrackIndex === undefined
        ? existing.audioDescriptionTrackIndex
        : patch.audioDescriptionTrackIndex === null || String(patch.audioDescriptionTrackIndex).trim() === ''
          ? null
          : Number.isFinite(Number(patch.audioDescriptionTrackIndex))
            ? Math.max(0, Math.floor(Number(patch.audioDescriptionTrackIndex)))
            : existing.audioDescriptionTrackIndex;
    const updated: Channel = {
      ...existing,
      number: patch.number !== undefined ? Math.floor(Number(patch.number)) : existing.number,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      group: patch.group !== undefined ? patch.group.trim() : existing.group,
      logoUrl: patch.logoUrl !== undefined ? patch.logoUrl.trim() : existing.logoUrl,
      tvgId: patch.tvgId !== undefined ? patch.tvgId.trim() : existing.tvgId,
      sourceUrl: patch.sourceUrl !== undefined ? patch.sourceUrl.trim() : existing.sourceUrl,
      sourceType: patch.sourceType !== undefined ? patch.sourceType : existing.sourceType,
      profile: patch.profile !== undefined ? patch.profile : existing.profile,
      deinterlace: patch.deinterlace !== undefined ? Boolean(patch.deinterlace) : existing.deinterlace,
      alwaysOn: patch.alwaysOn !== undefined ? Boolean(patch.alwaysOn) : existing.alwaysOn,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : existing.enabled,
      preserveCaptions:
        patch.preserveCaptions !== undefined ? Boolean(patch.preserveCaptions) : existing.preserveCaptions,
      extractWebVttCaptions:
        patch.extractWebVttCaptions !== undefined
          ? Boolean(patch.extractWebVttCaptions)
          : existing.extractWebVttCaptions,
      preserveAudioDescription:
        patch.preserveAudioDescription !== undefined
          ? Boolean(patch.preserveAudioDescription)
          : existing.preserveAudioDescription,
      audioDescriptionTrackIndex: nextAdIdx,
      captionLanguage:
        patch.captionLanguage !== undefined
          ? patch.captionLanguage.trim().toLowerCase().slice(0, 8) || 'en'
          : existing.captionLanguage,
      notes: patch.notes !== undefined ? patch.notes.trim() : existing.notes,
      updatedAt: new Date().toISOString(),
    };
    this.data.channels[idx] = updated;
    this.persist();
    return updated;
  }

  deleteChannel(id: string): boolean {
    const before = this.data.channels.length;
    this.data.channels = this.data.channels.filter((c) => c.id !== id);
    if (this.data.channels.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  bulkCreate(inputs: ImportChannelInput[]): Channel[] {
    const created: Channel[] = [];
    let nextNum = this.nextChannelNumber();
    const now = new Date().toISOString();

    for (const input of inputs) {
      if (!input.name?.trim() || !input.sourceUrl?.trim()) continue;
      const number = input.number && Number.isFinite(input.number) ? Math.floor(input.number) : nextNum++;
      const name = input.name.trim();
      const ch: Channel = {
        id: slugifyId(name, number),
        number,
        name,
        group: (input.group || 'General').trim(),
        logoUrl: (input.logoUrl || '').trim(),
        tvgId: (input.tvgId || '').trim(),
        sourceUrl: input.sourceUrl.trim(),
        sourceType: input.sourceType || 'auto',
        profile: input.profile || 'remux',
        deinterlace: Boolean(input.deinterlace),
        alwaysOn: Boolean(input.alwaysOn),
        enabled: input.enabled ?? true,
        preserveCaptions: input.preserveCaptions ?? true,
        extractWebVttCaptions: input.extractWebVttCaptions ?? true,
        preserveAudioDescription: input.preserveAudioDescription ?? true,
        audioDescriptionTrackIndex: null,
        captionLanguage: (input.captionLanguage || 'en').trim().toLowerCase().slice(0, 8) || 'en',
        notes: (input.notes || '').trim(),
        createdAt: now,
        updatedAt: now,
      };
      this.data.channels.push(ch);
      created.push(ch);
    }

    if (created.length > 0) {
      this.persist();
    }
    return created;
  }
}
