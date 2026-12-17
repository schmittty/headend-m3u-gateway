import type {
  Channel,
  HdhrDeviceInfo,
  HdhrLineupChannel,
  HdhrScanResult,
  TranscodeProfile,
} from './types.js';

interface RawHdhrDiscover {
  FriendlyName?: string;
  ModelNumber?: string;
  FirmwareName?: string;
  FirmwareVersion?: string;
  DeviceID?: string;
  TunerCount?: number;
  BaseURL?: string;
  LineupURL?: string;
}

interface RawHdhrLineupEntry {
  GuideNumber?: string;
  GuideName?: string;
  URL?: string;
  HD?: number;
  Favorite?: number;
  DRM?: number;
  VideoCodec?: string;
  AudioCodec?: string;
}

/**
 * Normalizes a user-supplied HDHomeRun host/IP/URL into an HTTP(S) base URL.
 */
export function normalizeHdhrHost(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Enter an HDHomeRun IP address or hostname (e.g. 192.168.1.50).');
  }

  let urlStr = trimmed;
  if (!/^https?:\/\//i.test(urlStr)) {
    urlStr = `http://${urlStr}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error('Invalid HDHomeRun address. Use an IP or URL like http://192.168.1.50.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('HDHomeRun address must use http:// or https://.');
  }

  // Strip trailing /discover.json or /lineup.json if operator pasted a full endpoint
  let pathname = parsed.pathname.replace(/\/+(discover|lineup|lineup_status)\.json$/i, '').replace(/\/+$/, '');
  if (pathname === '/') pathname = '';

  return `${parsed.protocol}//${parsed.host}${pathname}`;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timed out connecting to HDHomeRun at ${url} (${timeoutMs / 1000}s).`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Computes a clean integer channel number from an ATSC GuideNumber (e.g. "5.1" -> 501, "12" -> 12).
 */
function parseSuggestedNumber(guideNumber: string, fallback: number, used: Set<number>): number {
  const clean = guideNumber.trim();
  let candidate: number;
  if (/^\d+\.\d+$/.test(clean)) {
    const [majorStr, minorStr] = clean.split('.');
    const major = parseInt(majorStr, 10);
    const minor = parseInt(minorStr, 10);
    // e.g. 5.1 -> 5 if unused, else 51 / 501
    if (minor === 1 && !used.has(major)) {
      candidate = major;
    } else {
      candidate = major * 100 + minor;
    }
  } else if (/^\d+$/.test(clean)) {
    candidate = parseInt(clean, 10);
  } else {
    candidate = fallback;
  }

  if (!Number.isFinite(candidate) || candidate < 1) {
    candidate = fallback;
  }

  while (used.has(candidate)) {
    candidate += 1;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Recommends H.264/AAC transcode for ATSC MPEG-2 / AC-3 OTA channels so Jellyfin & Apple/Roku
 * Direct Play cleanly without stripping CEA-608/708 closed captions.
 */
function recommendOtaProfile(videoCodec: string, audioCodec: string): {
  profile: TranscodeProfile;
  deinterlace: boolean;
} {
  const v = videoCodec.toLowerCase();
  const a = audioCodec.toLowerCase();

  // ATSC 1.0 OTA is overwhelmingly MPEG2 + AC3 (often 1080i/480i)
  if (!v || v.includes('mpeg2') || v.includes('mpeg-2') || v.includes('hevc') || a.includes('ac3') || a.includes('ac-3') || a.includes('ac4')) {
    return { profile: 'transcode-h264', deinterlace: true };
  }
  if (v.includes('h264') || v.includes('avc')) {
    if (!a || a.includes('aac')) {
      return { profile: 'remux', deinterlace: false };
    }
    return { profile: 'transcode-h264', deinterlace: false };
  }
  return { profile: 'transcode-h264', deinterlace: true };
}

/**
 * Scans an HDHomeRun OTA/Cable tuner device via HTTP (/discover.json & /lineup.json)
 * and prepares ADA-ready channel import candidates.
 */
export async function scanHdhrDevice(
  hostOrUrl: string,
  existingChannels: Channel[]
): Promise<HdhrScanResult> {
  const baseUrl = normalizeHdhrHost(hostOrUrl);

  // Fetch discover.json (optional fallback if device only exposes lineup.json)
  let discover: RawHdhrDiscover = {};
  try {
    discover = await fetchJsonWithTimeout<RawHdhrDiscover>(`${baseUrl}/discover.json`, 5000);
  } catch {
    // Some emulated HDHR proxies only serve lineup.json; continue and validate lineup.json
  }

  const lineupUrl = discover.LineupURL || `${baseUrl}/lineup.json`;
  const rawLineup = await fetchJsonWithTimeout<RawHdhrLineupEntry[]>(lineupUrl, 7000);

  if (!Array.isArray(rawLineup)) {
    throw new Error(`Unexpected response from ${lineupUrl}: expected a JSON array of channels.`);
  }

  const device: HdhrDeviceInfo = {
    host: baseUrl,
    friendlyName: discover.FriendlyName || 'HDHomeRun Tuner',
    modelNumber: discover.ModelNumber || 'HDHR',
    deviceId: discover.DeviceID || '',
    firmwareName: discover.FirmwareName || '',
    firmwareVersion: discover.FirmwareVersion || '',
    tunerCount: Number.isFinite(Number(discover.TunerCount)) ? Number(discover.TunerCount) : null,
    baseUrl: discover.BaseURL || baseUrl,
    lineupUrl,
  };

  const existingUrls = new Set(existingChannels.map((c) => c.sourceUrl.trim().toLowerCase()));
  const usedNumbers = new Set(existingChannels.map((c) => c.number));
  let fallbackNum = existingChannels.length > 0 ? Math.max(...existingChannels.map((c) => c.number)) + 1 : 1;

  const channels: HdhrLineupChannel[] = [];
  let drmCount = 0;
  let duplicateCount = 0;

  for (const entry of rawLineup) {
    const streamUrl = (entry.URL || '').trim();
    const guideNumber = String(entry.GuideNumber || '').trim();
    const guideName = String(entry.GuideName || '').trim() || `OTA ${guideNumber}`;
    if (!streamUrl) continue;

    const drm = Boolean(entry.DRM === 1);
    if (drm) drmCount += 1;

    const alreadyImported = existingUrls.has(streamUrl.toLowerCase());
    if (alreadyImported) duplicateCount += 1;

    const videoCodec = String(entry.VideoCodec || 'MPEG2').trim();
    const audioCodec = String(entry.AudioCodec || 'AC3').trim();
    const { profile, deinterlace } = recommendOtaProfile(videoCodec, audioCodec);
    const suggestedNumber = parseSuggestedNumber(guideNumber, fallbackNum++, usedNumbers);

    channels.push({
      guideNumber,
      guideName,
      url: streamUrl,
      hd: Boolean(entry.HD === 1),
      favorite: Boolean(entry.Favorite === 1),
      drm,
      videoCodec,
      audioCodec,
      suggestedNumber,
      recommendedProfile: profile,
      recommendedDeinterlace: deinterlace,
      alreadyImported,
    });
  }

  return {
    device,
    channels,
    totalCount: channels.length,
    drmCount,
    duplicateCount,
  };
}
