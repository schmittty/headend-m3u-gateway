import type { ImportChannelInput, TranscodeProfile } from './types.js';

function parseExtInfAttributes(line: string): {
  tvgId: string;
  tvgName: string;
  tvgLogo: string;
  tvgChno?: number;
  groupTitle: string;
  displayName: string;
} {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(line)) !== null) {
    attrs[match[1].toLowerCase()] = match[2];
  }

  const commaIdx = line.lastIndexOf(',');
  const displayName = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';
  const chnoRaw = attrs['tvg-chno'] || attrs['channel-id'];
  const chno = chnoRaw && /^\d+$/.test(chnoRaw) ? parseInt(chnoRaw, 10) : undefined;

  return {
    tvgId: attrs['tvg-id'] || '',
    tvgName: attrs['tvg-name'] || '',
    tvgLogo: attrs['tvg-logo'] || '',
    tvgChno: chno,
    groupTitle: attrs['group-title'] || 'General',
    displayName: displayName || attrs['tvg-name'] || 'Untitled Channel',
  };
}

/**
 * Parses an M3U/M3U8 playlist (e.g., exported from Blonder Tongue, Exterity, or Contemporary Research)
 * into ImportChannelInput entries.
 */
export function parseM3uImport(text: string): ImportChannelInput[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const results: ImportChannelInput[] = [];
  let pendingMeta: ReturnType<typeof parseExtInfAttributes> | null = null;

  for (const line of lines) {
    if (line.startsWith('#EXTM3U')) {
      continue;
    }
    if (line.startsWith('#EXTINF:')) {
      pendingMeta = parseExtInfAttributes(line);
      continue;
    }
    if (line.startsWith('#')) {
      continue;
    }

    // Stream URL line
    if (/^(udp|rtp|rtsp|http|https|srt|testsrc):\/\//i.test(line)) {
      const meta = pendingMeta;
      results.push({
        number: meta?.tvgChno,
        name: meta?.displayName || `Channel ${results.length + 1}`,
        group: meta?.groupTitle || 'General',
        logoUrl: meta?.tvgLogo || '',
        tvgId: meta?.tvgId || '',
        sourceUrl: line,
        sourceType: 'auto',
        profile: 'remux',
        enabled: true,
      });
      pendingMeta = null;
    }
  }

  return results;
}

/**
 * Parses a CSV list of channels.
 * Supported columns (header optional):
 *   number, name, group, sourceUrl, profile, logoUrl, tvgId
 */
export function parseCsvImport(text: string): ImportChannelInput[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const results: ImportChannelInput[] = [];
  const validProfiles = new Set<TranscodeProfile>(['remux', 'transcode-h264', 'transcode-720p']);

  for (let i = 0; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (i === 0 && /source/i.test(cols.join(','))) {
      // Skip header row
      continue;
    }
    if (cols.length < 2) continue;

    // Support either (number,name,group,sourceUrl,...) or (name,sourceUrl)
    if (cols.length === 2) {
      results.push({
        name: cols[0],
        sourceUrl: cols[1],
        group: 'General',
        profile: 'remux',
      });
      continue;
    }

    const num = /^\d+$/.test(cols[0]) ? parseInt(cols[0], 10) : undefined;
    const name = cols[1] || `Channel ${results.length + 1}`;
    const group = cols[2] || 'General';
    const sourceUrl = cols[3] || '';
    const profileRaw = (cols[4] || 'remux').toLowerCase() as TranscodeProfile;
    const profile: TranscodeProfile = validProfiles.has(profileRaw) ? profileRaw : 'remux';
    const logoUrl = cols[5] || '';
    const tvgId = cols[6] || '';

    if (!sourceUrl) continue;
    results.push({
      number: num,
      name,
      group,
      sourceUrl,
      profile,
      logoUrl,
      tvgId,
    });
  }

  return results;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseBulkImport(text: string): ImportChannelInput[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.includes('#EXTM3U') || trimmed.includes('#EXTINF:')) {
    return parseM3uImport(trimmed);
  }
  return parseCsvImport(trimmed);
}
