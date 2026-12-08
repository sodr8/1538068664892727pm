export interface LyricLine {
  timeSec: number | null;
  text: string;
}

const LRC_LINE_REGEX = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/;

export function parseLyrics(rawLyrics: string): { isSynced: boolean; lines: LyricLine[] } {
  const trimmed = rawLyrics.trim();
  if (!trimmed) {
    return { isSynced: false, lines: [] };
  }

  const rawLines = trimmed.split(/\r?\n/);
  const parsed: LyricLine[] = [];
  let syncedCount = 0;

  for (const line of rawLines) {
    const cleanLine = line.trim();
    if (!cleanLine) continue;

    const match = cleanLine.match(LRC_LINE_REGEX);
    if (match) {
      const minutes = Number.parseInt(match[1], 10);
      const seconds = Number.parseInt(match[2], 10);
      const fracRaw = match[3] || '0';
      const frac = Number.parseInt(fracRaw.padEnd(3, '0').slice(0, 3), 10) / 1000;
      const text = match[4].trim();
      if (text.length > 0) {
        parsed.push({
          timeSec: minutes * 60 + seconds + frac,
          text,
        });
        syncedCount += 1;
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
