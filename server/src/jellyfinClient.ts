import type {
  BrandingInfo,
  JellyfinLibraryInfo,
  JellyfinTestResult,
  PortalVodAudioTrack,
  PortalVodCaptionTrack,
  PortalVodItem,
  PortalVodLibrary,
} from './types.js';

interface RawJellyfinSystemInfo {
  ServerName?: string;
  Version?: string;
  Id?: string;
}

interface RawJellyfinUser {
  Id?: string;
  Name?: string;
  Policy?: { IsAdministrator?: boolean; IsDisabled?: boolean };
}

interface RawJellyfinView {
  Id?: string;
  Name?: string;
  CollectionType?: string;
  ChildCount?: number;
}

interface RawJellyfinMediaStream {
  Index?: number;
  Type?: string;
  Codec?: string;
  Language?: string;
  DisplayTitle?: string;
  Title?: string;
  IsDefault?: boolean;
  IsHearingImpaired?: boolean;
  IsExternal?: boolean;
  DeliveryUrl?: string;
}

interface RawJellyfinMediaSource {
  Id?: string;
  MediaStreams?: RawJellyfinMediaStream[];
}

interface RawJellyfinItem {
  Id?: string;
  Name?: string;
  Overview?: string;
  PremiereDate?: string;
  DateCreated?: string;
  RunTimeTicks?: number;
  ParentId?: string;
  ImageTags?: Record<string, string>;
  MediaSources?: RawJellyfinMediaSource[];
}

export function normalizeJellyfinUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch {
    throw new Error('Invalid Jellyfin server URL (expected http://host:8096 or https://...).');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Jellyfin URL must use http:// or https://.');
  }
  return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
}

async function jfFetchJson<T>(
  serverUrl: string,
  apiKey: string,
  endpointPath: string,
  timeoutMs = 7000
): Promise<T> {
  const base = normalizeJellyfinUrl(serverUrl);
  const url = `${base}${endpointPath}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'X-Emby-Token': apiKey,
        Authorization: `MediaBrowser Token="${apiKey}"`,
      },
    });
    if (!res.ok) {
      throw new Error(`Jellyfin returned HTTP ${res.status} for ${endpointPath}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timed out connecting to Jellyfin at ${base}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveJellyfinUserId(
  serverUrl: string,
  apiKey: string,
  configuredUserId?: string
): Promise<string> {
  if (configuredUserId && configuredUserId.trim()) {
    return configuredUserId.trim();
  }
  const users = await jfFetchJson<RawJellyfinUser[]>(serverUrl, apiKey, '/Users');
  if (!Array.isArray(users) || users.length === 0) {
    throw new Error('No Jellyfin users found. Create at least one Jellyfin user.');
  }
  const active = users.filter((u) => u.Id && !u.Policy?.IsDisabled);
  const admin = active.find((u) => u.Policy?.IsAdministrator);
  const chosen = admin || active[0] || users[0];
  if (!chosen?.Id) {
    throw new Error('Unable to resolve a Jellyfin User ID.');
  }
  return chosen.Id;
}

export async function testJellyfinConnection(
  serverUrl: string,
  apiKey: string,
  configuredUserId?: string
): Promise<JellyfinTestResult> {
  const started = Date.now();
  try {
    const base = normalizeJellyfinUrl(serverUrl);
    if (!base) {
      return { ok: false, latencyMs: 0, error: 'Jellyfin Server URL is required.' };
    }
    if (!apiKey.trim()) {
      return { ok: false, latencyMs: 0, error: 'Jellyfin API Key is required (Dashboard → API Keys).' };
    }

    const info = await jfFetchJson<RawJellyfinSystemInfo>(base, apiKey, '/System/Info');
    const userId = await resolveJellyfinUserId(base, apiKey, configuredUserId);
    const viewsRes = await jfFetchJson<{ Items?: RawJellyfinView[] }>(
      base,
      apiKey,
      `/Users/${encodeURIComponent(userId)}/Views`
    );

    const libraries: JellyfinLibraryInfo[] = (viewsRes.Items || [])
      .filter((v) => v.Id && v.Name && (v.CollectionType || '').toLowerCase() !== 'livetv')
      .map((v) => ({
        id: v.Id!,
        name: v.Name!,
        collectionType: v.CollectionType || 'mixed',
        itemCount: typeof v.ChildCount === 'number' ? v.ChildCount : undefined,
      }));

    return {
      ok: true,
      latencyMs: Date.now() - started,
      serverName: info.ServerName || 'Jellyfin',
      version: info.Version || '',
      resolvedUserId: userId,
      libraries,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Unable to connect to Jellyfin.',
    };
  }
}

export async function listJellyfinVodLibraries(
  serverUrl: string,
  apiKey: string,
  configuredUserId?: string,
  includedLibraries: string[] = []
): Promise<{ userId: string; libraries: PortalVodLibrary[] }> {
  const userId = await resolveJellyfinUserId(serverUrl, apiKey, configuredUserId);
  const viewsRes = await jfFetchJson<{ Items?: RawJellyfinView[] }>(
    serverUrl,
    apiKey,
    `/Users/${encodeURIComponent(userId)}/Views`
  );

  const allowSet = new Set(includedLibraries.map((s) => s.trim().toLowerCase()).filter(Boolean));
  const libraries: PortalVodLibrary[] = (viewsRes.Items || [])
    .filter((v) => v.Id && v.Name && (v.CollectionType || '').toLowerCase() !== 'livetv')
    .filter((v) => {
      if (allowSet.size === 0) return true;
      return allowSet.has(v.Id!.toLowerCase()) || allowSet.has(v.Name!.toLowerCase());
    })
    .map((v) => ({
      id: v.Id!,
      name: v.Name!,
      source: 'jellyfin' as const,
      collectionType: v.CollectionType || 'movies',
      itemCount: typeof v.ChildCount === 'number' ? v.ChildCount : undefined,
    }));

  return { userId, libraries };
}

export async function listJellyfinVodItems(
  serverUrl: string,
  apiKey: string,
  userId: string,
  libraryMap: Map<string, string>,
  options: { libraryId?: string; search?: string; limit?: number }
): Promise<PortalVodItem[]> {
  const params = new URLSearchParams({
    Recursive: 'true',
    IncludeItemTypes: 'Movie,Video,Episode',
    Fields: 'Overview,MediaSources,DateCreated,PremiereDate,ParentId',
    SortBy: 'DateCreated,SortName',
    SortOrder: 'Descending',
    Limit: String(Math.min(100, Math.max(1, options.limit || 60))),
  });
  if (options.libraryId) {
    params.set('ParentId', options.libraryId);
  }
  if (options.search && options.search.trim()) {
    params.set('SearchTerm', options.search.trim());
  }

  const res = await jfFetchJson<{ Items?: RawJellyfinItem[] }>(
    serverUrl,
    apiKey,
    `/Users/${encodeURIComponent(userId)}/Items?${params.toString()}`
  );

  const items: PortalVodItem[] = [];
  for (const raw of res.Items || []) {
    if (!raw.Id || !raw.Name) continue;
    const ms = raw.MediaSources?.[0];
    const mediaSourceId = ms?.Id || raw.Id;
    const streams = ms?.MediaStreams || [];

    const captions: PortalVodCaptionTrack[] = streams
      .filter((s) => s.Type === 'Subtitle' && typeof s.Index === 'number')
      .map((s) => {
        const lang = (s.Language || 'en').toLowerCase().slice(0, 3);
        const title = s.DisplayTitle || s.Title || `${lang.toUpperCase()} Captions`;
        const isSdh = Boolean(s.IsHearingImpaired) || /\b(sdh|cc|hi|captions)\b/i.test(title);
        return {
          label: isSdh && !/\b(sdh|cc)\b/i.test(title) ? `${title} (SDH)` : title,
          language: lang,
          url: `/api/portal/vod/jellyfin/subtitles/${encodeURIComponent(raw.Id!)}/${encodeURIComponent(mediaSourceId)}/${s.Index}.vtt`,
          isSdh,
        };
      });

    const audioTracks: PortalVodAudioTrack[] = streams
      .filter((s) => s.Type === 'Audio' && typeof s.Index === 'number')
      .map((s, idx) => {
        const lang = (s.Language || 'en').toLowerCase().slice(0, 3);
        const label = s.DisplayTitle || s.Title || `${lang.toUpperCase()} Audio ${idx + 1}`;
        const isAd = /\b(ad|adp|dvs|audio\s*desc|descrip|visual|narra)\b/i.test(label);
        return {
          index: s.Index!,
          label,
          language: lang,
          isAudioDescription: isAd,
        };
      });

    const durationSeconds =
      typeof raw.RunTimeTicks === 'number' && raw.RunTimeTicks > 0
        ? Math.round(raw.RunTimeTicks / 10_000_000)
        : null;

    const libId = options.libraryId || raw.ParentId || 'jellyfin';
    const libName = libraryMap.get(libId) || 'On-Demand Library';

    items.push({
      id: `jf:${raw.Id}`,
      source: 'jellyfin',
      libraryId: libId,
      libraryName: libName,
      title: raw.Name,
      overview: (raw.Overview || '').trim(),
      date: raw.PremiereDate || raw.DateCreated || null,
      durationSeconds,
      thumbnailUrl: raw.ImageTags?.Primary
        ? `/api/portal/vod/jellyfin/image/${encodeURIComponent(raw.Id)}`
        : null,
      streamUrl: `/api/portal/vod/jellyfin/stream/${encodeURIComponent(raw.Id)}`,
      streamType: 'mp4',
      captions,
      audioTracks,
      hasCaptions: captions.length > 0,
      hasAudioDescription: audioTracks.some((a) => a.isAudioDescription),
    });
  }

  return items;
}

/**
 * Generates ready-to-paste Jellyfin Dashboard -> General -> Custom CSS
 * that applies the organization's logo, brand accent color, and WCAG 2.1 AA
 * focus rings across Jellyfin Web, LG webOS, Samsung Tizen 6+, and Desktop.
 */
export function buildJellyfinBrandingCss(branding: BrandingInfo, baseUrl: string): string {
  const accent = branding.portalAccentColor || '#0f7f72';
  const title = (branding.portalTitle || branding.serverName || 'Media Portal').replace(/"/g, "'");
  const logoFullUrl = branding.logoUrl
    ? `${baseUrl.replace(/\/+$/, '')}${branding.logoUrl}`
    : '';

  const logoRules = logoFullUrl
    ? `
/* Replace Jellyfin header & login wordmark with organization logo */
.pageTitleWithDefaultLogo,
.adminDrawerLogo img,
.imgLogoIcon {
  background-image: url("${logoFullUrl}") !important;
  background-size: contain !important;
  background-repeat: no-repeat !important;
  background-position: left center !important;
  min-width: 140px;
}
.adminDrawerLogo img,
.imgLogoIcon {
  object-fit: contain !important;
  content: url("${logoFullUrl}") !important;
}
`
    : `
/* Organization title accent when no custom image logo is uploaded */
.pageTitleWithDefaultLogo::after {
  content: "${title}";
  font-weight: 700;
  color: #edf5f7;
  margin-left: 0.5rem;
}
`;

  return `/* =====================================================================
 * ${title} — Branded Jellyfin Theme & WCAG 2.1 AA Accessibility CSS
 * Paste into: Jellyfin Dashboard -> General -> Custom CSS
 * Applies to: Web Browsers, LG webOS, Samsung Tizen 6+, Desktop
 * ===================================================================== */

:root {
  --pbc-accent: ${accent};
  --pbc-bg: #061217;
  --pbc-surface: #0c1d24;
  --pbc-border: #19313b;
  --pbc-focus: #eab308;
}

body,
.backgroundContainer,
.mainDrawer {
  background-color: var(--pbc-bg) !important;
}

.skinHeader.semiTransparent,
.skinHeader-withBackground {
  background-color: rgba(9, 24, 30, 0.94) !important;
  border-bottom: 1px solid var(--pbc-border);
}

/* Primary buttons, indicators, and playback progress bar */
.button-submit,
.emby-button.raised.button-submit,
.mdl-slider-background-lower,
.itemProgressBarForeground,
.playedIndicator,
.countIndicator {
  background-color: var(--pbc-accent) !important;
  color: #ffffff !important;
}

.emby-tab-button.emby-tab-button-active,
.emby-tab-button:hover,
.navMenuOption-selected {
  color: var(--pbc-accent) !important;
}

.navMenuOption-selected {
  background-color: rgba(255, 255, 255, 0.06) !important;
  border-left: 3px solid var(--pbc-accent);
}

/* WCAG 2.1 AA high-visibility keyboard & D-pad TV remote focus rings */
button:focus-visible,
a:focus-visible,
.cardBox:focus-visible,
.emby-button:focus-visible,
.listItem:focus-visible,
.navMenuOption:focus-visible {
  outline: 3px solid var(--pbc-focus) !important;
  outline-offset: 2px !important;
}

/* High-contrast Closed Captions readability for Live TV & VOD */
video::cue {
  background-color: rgba(0, 0, 0, 0.85) !important;
  color: #ffffff !important;
  font-size: 1.15em !important;
  line-height: 1.35 !important;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95) !important;
}
${logoRules}`;
}
