export interface LyricLine {
  timeSec: number | null;
  text: string;
}

const LRC_LINE_REGEX = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/;
const LRC_META_TAG_REGEX = /^\[(ti|ar|al|au|lr|length|by|offset|re|ve|tool):(.*)\]$/i;

export function normalizeLyricsText(rawLyrics: string): string {
  return rawLyrics.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

export function extractLrcMetadata(rawLyrics: string): {
  title?: string;
  artist?: string;
  album?: string;
} {
  const normalized = normalizeLyricsText(rawLyrics);
  const meta: { title?: string; artist?: string; album?: string } = {};
  for (const rawLine of normalized.split('\n')) {
    const match = rawLine.trim().match(LRC_META_TAG_REGEX);
    if (!match) continue;
    const tag = match[1].toLowerCase();
    const val = match[2].trim();
    if (!val) continue;
    if (tag === 'ti' && !meta.title) meta.title = val;
    else if (tag === 'ar' && !meta.artist) meta.artist = val;
    else if (tag === 'al' && !meta.album) meta.album = val;
  }
  return meta;
}

export function parseLyrics(rawLyrics: string): { isSynced: boolean; lines: LyricLine[] } {
  const trimmed = normalizeLyricsText(rawLyrics).trim();
  if (!trimmed) {
    return { isSynced: false, lines: [] };
  }

  const rawLines = trimmed.split('\n');
  const parsed: LyricLine[] = [];
  let syncedCount = 0;

  for (const line of rawLines) {
    const cleanLine = line.trim();
    if (!cleanLine) continue;
    if (LRC_META_TAG_REGEX.test(cleanLine)) continue;

    // Support multi-timestamp LRC lines like [00:12.00][00:45.00]Chorus text
    let rest = cleanLine;
    const timestamps: number[] = [];
    while (true) {
      const match = rest.match(LRC_LINE_REGEX);
      if (!match) break;
      const minutes = Number.parseInt(match[1], 10);
      const seconds = Number.parseInt(match[2], 10);
      const fracRaw = match[3] || '0';
      const frac = Number.parseInt(fracRaw.padEnd(3, '0').slice(0, 3), 10) / 1000;
      timestamps.push(minutes * 60 + seconds + frac);
      rest = match[4].trim();
    }

    if (timestamps.length > 0) {
      if (rest.length > 0) {
        for (const timeSec of timestamps) {
          parsed.push({ timeSec, text: rest });
          syncedCount += 1;
        }
      }
    } else {
      parsed.push({
        timeSec: null,
        text: cleanLine,
      });
    }
  }

  const isSynced = syncedCount > 0;
  if (isSynced) {
    parsed.sort((a, b) => {
      if (a.timeSec === null && b.timeSec === null) return 0;
      if (a.timeSec === null) return 1;
      if (b.timeSec === null) return -1;
      return a.timeSec - b.timeSec;
    });
  }

  return { isSynced, lines: parsed };
}

export function getActiveLyricIndex(lines: LyricLine[], currentTimeSec: number): number {
  if (lines.length === 0) return -1;
  let activeIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].timeSec;
    if (t !== null && currentTimeSec >= t - 0.15) {
      activeIdx = i;
    }
  }
  return activeIdx;
}
