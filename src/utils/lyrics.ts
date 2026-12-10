export interface LyricLine {
  timeSec: number | null;
  text: string;
}

const META_TAG_NAMES =
  'ti|ar|al|au|lr|length|by|offset|re|ve|tool|id|hash|total|sign|qq|kana|language|la|composer|lyricist|encoding|ver|copyright';

const LRC_LINE_REGEX = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/;
const LRC_META_TAG_REGEX = new RegExp(`^\\[(${META_TAG_NAMES}):(.*)\\]$`, 'i');
const LRC_META_TAG_GLOBAL_REGEX = new RegExp(
  `\\[\\s*(${META_TAG_NAMES}):([^\\[\\]]*?)\\s*\\]`,
  'gi'
);
const LRC_TIMESTAMP_GLOBAL_REGEX = /\[(\d{1,3}:\d{2}(?:[.:,]\d{1,3})?)\]/g;

function parseTimestampInnerToMs(inner: string): number | null {
  const match = inner.match(/^(\d{1,3}):(\d{2})(?:[.:,](\d{1,3}))?$/);
  if (!match) return null;
  const minutes = Number.parseInt(match[1], 10);
  const seconds = Number.parseInt(match[2], 10);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds >= 60) {
    return null;
  }
  const fracRaw = match[3] || '0';
  const fracMs = Number.parseInt(fracRaw.padEnd(3, '0').slice(0, 3), 10);
  return (minutes * 60 + seconds) * 1000 + fracMs;
}

function canonicalizeTimestampToken(inner: string): string | null {
  const match = inner.match(/^(\d{1,3}):(\d{2})(?:([.:,])(\d{1,3}))?$/);
  if (!match) return null;
  const seconds = Number.parseInt(match[2], 10);
  if (seconds >= 60) return null;
  if (!match[4]) return `[${match[1]}:${match[2]}]`;
  const sep = match[3] === ':' ? ':' : '.';
  return `[${match[1]}:${match[2]}${sep}${match[4]}]`;
}

/**
 * Automatically detects and repairs duplicate or malformed LRC tags in the background
 * (e.g. double brackets `[[00:12.34]]`, repeated timestamps `[00:12.34][00:12.34]`,
 * inline/trailing timestamp duplicates `[00:12.34]Text [00:12.34]`, concatenated lines,
 * Enhanced-LRC inline `<00:12.34>` tags, duplicate lines, and embedded `[ti:...]`/`[ar:...]`
 * metadata tags) so tags never leak into displayed lyric lines.
 */
export function detectAndRepairLrcIssues(rawLyrics: string): {
  text: string;
  fixedCount: number;
} {
  const base = rawLyrics.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!base.includes('[') && !base.includes('<')) {
    return { text: base, fixedCount: 0 };
  }

  let fixedCount = 0;
  const seenMetaKeys = new Set<string>();
  const seenLineKeys = new Set<string>();
  const seenEmptyTimestampMs = new Set<number>();
  const outputLines: string[] = [];

  const emitSyncedLine = (
    tags: Array<{ token: string; ms: number }>,
    text: string
  ) => {
    const cleanText = text.replace(/\s{2,}/g, ' ').trim();
    if (tags.length === 0) {
      if (cleanText.length > 0) {
        outputLines.push(cleanText);
      }
      return;
    }

    if (cleanText.length === 0) {
      const uniqueEmptyTags: string[] = [];
      for (const tag of tags) {
        if (seenEmptyTimestampMs.has(tag.ms)) {
          fixedCount += 1;
          continue;
        }
        seenEmptyTimestampMs.add(tag.ms);
        uniqueEmptyTags.push(tag.token);
      }
      if (uniqueEmptyTags.length > 0) {
        outputLines.push(uniqueEmptyTags.join(''));
      }
      return;
    }

    const keptTokens: string[] = [];
    for (const tag of tags) {
      const dedupeKey = `${tag.ms}::${cleanText}`;
      if (seenLineKeys.has(dedupeKey)) {
        fixedCount += 1;
        continue;
      }
      seenLineKeys.add(dedupeKey);
      keptTokens.push(tag.token);
    }

    if (keptTokens.length > 0) {
      outputLines.push(`${keptTokens.join('')}${cleanText}`);
    }
  };

  for (const rawLine of base.split('\n')) {
    if (rawLine.trim() === '') {
      outputLines.push('');
      continue;
    }

    if (!rawLine.includes('[') && !rawLine.includes('<')) {
      outputLines.push(rawLine);
      continue;
    }

    let line = rawLine;

    // 1. Repair unclosed timestamp tags directly preceding another `[` (e.g. `[00:12.34[00:12.34]`)
    line = line.replace(
      /\[+\s*(\d{1,3}:\d{2}(?:[.:,]\d{1,3})?)\s*(?=\[)/g,
      (full, inner: string) => {
        const canonical = canonicalizeTimestampToken(inner);
        if (!canonical) return full;
        fixedCount += 1;
        return canonical;
      }
    );

    // 2. Repair double/nested brackets, inner whitespace, and comma decimals on timestamps
    line = line.replace(
      /\[+\s*(\d{1,3}:\d{2}(?:[.:,]\d{1,3})?)\s*\]+/g,
      (full, inner: string) => {
        const canonical = canonicalizeTimestampToken(inner);
        if (!canonical) return full;
        if (canonical !== full) {
          fixedCount += 1;
        }
        return canonical;
      }
    );

    // 3. Repair double/nested brackets on metadata tags (`[[ti:Title]]` -> `[ti:Title]`)
    line = line.replace(
      new RegExp(`\\[+\\s*((?:${META_TAG_NAMES}):[^\\[\\]]*?)\\s*\\]+`, 'gi'),
      (full, inner: string) => {
        const clean = `[${inner.trim()}]`;
        if (clean !== full) {
          fixedCount += 1;
        }
        return clean;
      }
    );

    // 4. Strip Enhanced-LRC inline `<mm:ss.xx>` karaoke tags cleanly
    if (/<\s*\d{1,3}:[0-5]\d(?:[.:,]\d{1,3})?\s*>/.test(line)) {
      const beforeAngle = line;
      line = line
        .replace(/(^|\])\s*<\s*\d{1,3}:[0-5]\d(?:[.:,]\d{1,3})?\s*>\s*/g, '$1')
        .replace(/ +<\s*\d{1,3}:[0-5]\d(?:[.:,]\d{1,3})?\s*> +/g, ' ')
        .replace(/<\s*\d{1,3}:[0-5]\d(?:[.:,]\d{1,3})?\s*>/g, '');
      if (line !== beforeAngle) {
        fixedCount += 1;
      }
    }

    // 5. Extract & deduplicate metadata tags (also separates `[ti:...][ar:...]` and `[00:00.00][ti:...]`)
    let extractedMetaCount = 0;
    const metaTagsToEmit: string[] = [];
    const withoutMeta = line.replace(
      LRC_META_TAG_GLOBAL_REGEX,
      (_full, rawTag: string, rawVal: string) => {
        extractedMetaCount += 1;
        const cleanTag = rawTag.toLowerCase();
        const cleanVal = rawVal.trim();
        const key = `${cleanTag}::${cleanVal}`;
        if (seenMetaKeys.has(key)) {
          fixedCount += 1;
        } else {
          seenMetaKeys.add(key);
          metaTagsToEmit.push(`[${cleanTag}:${cleanVal}]`);
        }
        return ' ';
      }
    );

    if (extractedMetaCount > 0) {
      const remainingTextWithoutStamps = withoutMeta
        .replace(LRC_TIMESTAMP_GLOBAL_REGEX, '')
        .trim();
      const hasMoreThanSingleMeta =
        extractedMetaCount > 1 || withoutMeta.trim().length > 0;
      if (hasMoreThanSingleMeta) {
        fixedCount += 1;
      }
      for (const metaLine of metaTagsToEmit) {
        outputLines.push(metaLine);
      }
      if (!remainingTextWithoutStamps) {
        // Drop orphaned timestamp(s) on metadata-only lines (e.g. `[00:00.00][ti:Title]`)
        continue;
      }
      line = withoutMeta;
    }

    // 6. Parse leading timestamp tags and resolve any inline/trailing duplicate timestamps
    let working = line.trim();
    const leadingTags: Array<{ token: string; ms: number }> = [];
    const leadingMsSet = new Set<number>();

    while (true) {
      const m = working.match(LRC_LINE_REGEX);
      if (!m) break;
      const inner = working.slice(1, working.indexOf(']'));
      const canonical = canonicalizeTimestampToken(inner);
      const ms = parseTimestampInnerToMs(inner);
      if (!canonical || ms === null) break;

      if (leadingMsSet.has(ms)) {
        fixedCount += 1;
      } else {
        leadingMsSet.add(ms);
        leadingTags.push({ token: canonical, ms });
      }

      const afterBracket = working.slice(working.indexOf(']') + 1);
      if (afterBracket.length > 0 && afterBracket[0] === ' ' && m[4].trim().startsWith('[')) {
        fixedCount += 1;
      }
      working = m[4].trim();
    }

    // Fast check if no extra timestamp tags remain inside `working`
    LRC_TIMESTAMP_GLOBAL_REGEX.lastIndex = 0;
    const hasInlineTimestamp = LRC_TIMESTAMP_GLOBAL_REGEX.test(working);

    if (!hasInlineTimestamp) {
      if (leadingTags.length === 0) {
        outputLines.push(line);
      } else {
        emitSyncedLine(leadingTags, working);
      }
      continue;
    }

    // Split `working` around any inline/trailing timestamp tags
    LRC_TIMESTAMP_GLOBAL_REGEX.lastIndex = 0;
    let currentTags = [...leadingTags];
    let currentText = '';
    let cursor = 0;
    let match: RegExpExecArray | null;

    while ((match = LRC_TIMESTAMP_GLOBAL_REGEX.exec(working)) !== null) {
      const segBefore = working.slice(cursor, match.index);
      const inner = match[1];
      const canonical = canonicalizeTimestampToken(inner);
      const ms = parseTimestampInnerToMs(inner);

      if (!canonical || ms === null) {
        currentText += segBefore + match[0];
        cursor = match.index + match[0].length;
        continue;
      }

      currentText += segBefore;
      fixedCount += 1;

      const restAfter = working.slice(match.index + match[0].length);
      if (!restAfter.trim()) {
        // Trailing stray/duplicate timestamp tag at end of line -> drop it
        cursor = working.length;
        break;
      }

      if (currentTags.some((t) => t.ms === ms)) {
        // Inline duplicate of an active timestamp on this line
        const trimmedCurrent = currentText.trim();
        const trimmedNext = restAfter.trim();
        if (
          trimmedCurrent &&
          trimmedCurrent.toLowerCase() === trimmedNext.toLowerCase()
        ) {
          // Exact duplicated phrase after duplicate tag (`[00:12.34]Foo [00:12.34]Foo`)
          cursor = working.length;
          break;
        }
        // Otherwise just strip the redundant duplicate tag and continue text seamlessly
        if (currentText && !currentText.endsWith(' ') && !restAfter.startsWith(' ')) {
          currentText += ' ';
        }
        cursor = match.index + match[0].length;
        continue;
      }

      // Distinct timestamp mid-line followed by new text -> split into a separate synced line
      if (currentText.trim().length > 0 || currentTags.length > 0) {
        emitSyncedLine(currentTags, currentText);
      }
      currentTags = [{ token: canonical, ms }];
      currentText = '';
      cursor = match.index + match[0].length;
    }

    if (cursor < working.length) {
      currentText += working.slice(cursor);
    }

    emitSyncedLine(currentTags, currentText);
  }

  return {
    text: outputLines.join('\n'),
    fixedCount,
  };
}

export function repairLrcDuplicateTags(rawLyrics: string): string {
  return detectAndRepairLrcIssues(rawLyrics).text;
}

export function normalizeLyricsText(rawLyrics: string): string {
  return repairLrcDuplicateTags(rawLyrics);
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
