export interface LyricWord {
  timeSec: number;
  endTimeSec: number | null;
  text: string;
}

export interface LyricLine {
  timeSec: number | null;
  text: string;
  words?: LyricWord[];
  secondaryTexts?: string[];
  isInstrumental?: boolean;
}

const META_TAG_NAMES =
  'ti|ar|al|au|lr|length|by|offset|re|ve|tool|id|hash|total|sign|qq|kana|language|la|x-lang|composer|lyricist|encoding|ver|copyright';

// Supports [mm:ss], [mm:ss.xx], [mm:ss:xx], [mm:ss,xx], and [hh:mm:ss.xx]
const TIMESTAMP_INNER_PATTERN = '(?:\\d{1,2}:)?\\d{1,3}:\\d{2}(?:[.:,]\\d{1,3})?';
const LRC_LINE_REGEX = new RegExp(`^\\[(${TIMESTAMP_INNER_PATTERN})\\]\\s*(.*)$`);
const LRC_META_TAG_REGEX = new RegExp(`^\\[(${META_TAG_NAMES}):(.*)\\]$`, 'i');
const LRC_META_TAG_GLOBAL_REGEX = new RegExp(
  `\\[\\s*(${META_TAG_NAMES}):([^\\[\\]]*?)\\s*\\]`,
  'gi'
);
const LRC_TIMESTAMP_GLOBAL_REGEX = new RegExp(`\\[(${TIMESTAMP_INNER_PATTERN})\\]`, 'g');
const ENHANCED_ANGLE_TAG_REGEX = new RegExp(`<\\s*(${TIMESTAMP_INNER_PATTERN})\\s*>`, 'g');
const ENHANCED_MALFORMED_ANGLE_TAG_REGEX = new RegExp(
  `<+\\s*(${TIMESTAMP_INNER_PATTERN})\\s*>+`,
  'g'
);

const HTML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&#39;': "'",
  '&#x27;': "'",
  '&nbsp;': ' ',
};

function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input
    .replace(/&(amp|lt|gt|quot|apos|nbsp);|&#39;|&#x27;/gi, (match) => {
      return HTML_ENTITY_MAP[match.toLowerCase()] ?? match;
    })
    .replace(/&#(\d{2,5});/g, (full, code: string) => {
      const n = Number.parseInt(code, 10);
      if (!Number.isFinite(n) || n < 32 || n > 0x10ffff) return full;
      return String.fromCodePoint(n);
    });
}

/**
 * Decodes raw `.lrc` / `.txt` file bytes reliably across UTF-8 (with or without BOM),
 * UTF-16 LE/BE (with BOM or null-byte heuristic), and legacy Windows-1252 / ISO-8859-1
 * encodings (commonly used by older German/European LRC tools for ä, ö, ü, ß).
 */
export function decodeLyricsBytes(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return '';

  // UTF-8 BOM
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3)).replace(/\u0000/g, '');
  }

  // UTF-16 LE BOM
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2)).replace(/\u0000/g, '');
  }

  // UTF-16 BE BOM
  if (bytes.byteLength >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2)).replace(/\u0000/g, '');
  }

  // Heuristic for BOM-less UTF-16
  const sampleLen = Math.min(bytes.byteLength, 256);
  let evenNulls = 0;
  let oddNulls = 0;
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0x00) {
      if (i % 2 === 0) evenNulls += 1;
      else oddNulls += 1;
    }
  }
  if (sampleLen >= 8 && oddNulls > sampleLen * 0.25 && evenNulls < sampleLen * 0.05) {
    try {
      return new TextDecoder('utf-16le').decode(bytes).replace(/\u0000/g, '');
    } catch {
      // Fallback below
    }
  } else if (sampleLen >= 8 && evenNulls > sampleLen * 0.25 && oddNulls < sampleLen * 0.05) {
    try {
      return new TextDecoder('utf-16be').decode(bytes).replace(/\u0000/g, '');
    } catch {
      // Fallback below
    }
  }

  // Strict UTF-8 first
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\u0000/g, '');
  } catch {
    // Fallback to Windows-1252 (covers German umlauts & curly quotes in legacy LRC files)
    try {
      return new TextDecoder('windows-1252').decode(bytes).replace(/\u0000/g, '');
    } catch {
      return new TextDecoder('iso-8859-1').decode(bytes).replace(/\u0000/g, '');
    }
  }
}

function parseTimestampInnerParts(inner: string): {
  totalMinutes: number;
  seconds: number;
  fracRaw: string;
  fracSep: string;
  ms: number;
} | null {
  // Check [hh:mm:ss(.|:|,)frac]
  const hmsMatch = inner.match(/^(\d{1,2}):(\d{2}):(\d{2})(?:([.:,])(\d{1,3}))?$/);
  if (hmsMatch && hmsMatch[5]) {
    const hours = Number.parseInt(hmsMatch[1], 10);
    const minutes = Number.parseInt(hmsMatch[2], 10);
    const seconds = Number.parseInt(hmsMatch[3], 10);
    if (
      !Number.isFinite(hours) ||
      !Number.isFinite(minutes) ||
      !Number.isFinite(seconds) ||
      minutes >= 60 ||
      seconds >= 60
    ) {
      return null;
    }
    const totalMinutes = hours * 60 + minutes;
    const fracRaw = hmsMatch[5];
    const fracMs = Number.parseInt(fracRaw.padEnd(3, '0').slice(0, 3), 10);
    return {
      totalMinutes,
      seconds,
      fracRaw,
      fracSep: '.',
      ms: (totalMinutes * 60 + seconds) * 1000 + fracMs,
    };
  }

  // Standard [mm:ss] or [mm:ss.xx] or [mm:ss:xx] or [mm:ss,xx]
  const msMatch = inner.match(/^(\d{1,3}):(\d{2})(?:([.:,])(\d{1,3}))?$/);
  if (!msMatch) return null;
  const totalMinutes = Number.parseInt(msMatch[1], 10);
  const seconds = Number.parseInt(msMatch[2], 10);
  if (!Number.isFinite(totalMinutes) || !Number.isFinite(seconds) || seconds >= 60) {
    return null;
  }
  const fracRaw = msMatch[4] || '';
  const fracMs = fracRaw ? Number.parseInt(fracRaw.padEnd(3, '0').slice(0, 3), 10) : 0;
  return {
    totalMinutes,
    seconds,
    fracRaw,
    fracSep: msMatch[3] === ':' ? ':' : '.',
    ms: (totalMinutes * 60 + seconds) * 1000 + fracMs,
  };
}

function parseTimestampInnerToMs(inner: string): number | null {
  return parseTimestampInnerParts(inner)?.ms ?? null;
}

function canonicalizeTimestampToken(inner: string, open = '[', close = ']'): string | null {
  const parts = parseTimestampInnerParts(inner);
  if (!parts) return null;
  const minStr = String(parts.totalMinutes).padStart(2, '0');
  const secStr = String(parts.seconds).padStart(2, '0');
  if (!parts.fracRaw) return `${open}${minStr}:${secStr}${close}`;
  return `${open}${minStr}:${secStr}${parts.fracSep}${parts.fracRaw}${close}`;
}

function stripEnhancedAngleTags(text: string): string {
  ENHANCED_ANGLE_TAG_REGEX.lastIndex = 0;
  return text.replace(ENHANCED_ANGLE_TAG_REGEX, '').replace(/ {2,}/g, ' ').trim();
}

/**
 * Normalizes A2-Extension `<mm:ss.xx>` word/syllable timestamps inside a line:
 * repairs nested brackets (`<<00:12.34>>`), comma decimals (`<00:12,34>`), and
 * consecutive duplicate word tags (`<00:12.34><00:12.34>`), while PRESERVING
 * valid A2 word-level timing for karaoke playback.
 */
function repairEnhancedWordTags(line: string): { line: string; fixes: number } {
  let fixes = 0;
  let result = line.replace(ENHANCED_MALFORMED_ANGLE_TAG_REGEX, (full, inner: string) => {
    const canonical = canonicalizeTimestampToken(inner, '<', '>');
    if (!canonical) return full;
    if (canonical !== full) {
      fixes += 1;
    }
    return canonical;
  });

  // Deduplicate immediately repeated identical A2 word timestamps (e.g. `<00:12.34><00:12.34>`)
  let prevTagMs: number | null = null;
  let lastEnd = 0;
  let rebuilt = '';
  ENHANCED_ANGLE_TAG_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ENHANCED_ANGLE_TAG_REGEX.exec(result)) !== null) {
    const between = result.slice(lastEnd, match.index);
    const ms = parseTimestampInnerToMs(match[1]);
    if (between.trim() === '' && prevTagMs !== null && ms !== null && ms === prevTagMs) {
      fixes += 1;
      lastEnd = match.index + match[0].length;
      continue;
    }
    rebuilt += between + match[0];
    prevTagMs = ms;
    lastEnd = match.index + match[0].length;
  }
  if (lastEnd > 0) {
    rebuilt += result.slice(lastEnd);
    result = rebuilt;
  }

  return { line: result, fixes };
}

/**
 * Automatically detects and repairs duplicate or malformed LRC tags in the background
 * (e.g. double brackets `[[00:12.34]]`, fullwidth brackets `［00:12.34］`, repeated timestamps
 * `[00:12.34][00:12.34]`, inline/trailing timestamp duplicates `[00:12.34]Text [00:12.34]`,
 * concatenated lines, duplicate lines, HTML entities, embedded `[ti:...]`/`[ar:...]` metadata tags,
 * and malformed A2-Extension `<00:12.34>` tags) while preserving valid A2 word-level timestamps.
 */
export function detectAndRepairLrcIssues(rawLyrics: string): {
  text: string;
  fixedCount: number;
} {
  const base = rawLyrics
    .replace(/^\uFEFF/, '')
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n');

  if (
    !base.includes('[') &&
    !base.includes('<') &&
    !base.includes('［') &&
    !base.includes('＜') &&
    !base.includes('&')
  ) {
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
    const cleanText = decodeHtmlEntities(text).replace(/ {2,}/g, ' ').trim();
    const plainForCheck = stripEnhancedAngleTags(cleanText);

    if (tags.length === 0) {
      if (plainForCheck.length > 0) {
        outputLines.push(plainForCheck);
      }
      return;
    }

    if (plainForCheck.length === 0) {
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
      const dedupeKey = `${tag.ms}::${plainForCheck}`;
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

    // Normalize fullwidth brackets around timestamps, A2 tags, or metadata tags
    let line = rawLine
      .replace(/［/g, '[')
      .replace(/］/g, ']')
      .replace(/＜/g, '<')
      .replace(/＞/g, '>');
    if (line !== rawLine) {
      fixedCount += 1;
    }

    if (!line.includes('[') && !line.includes('<')) {
      const decoded = decodeHtmlEntities(line);
      if (decoded !== line) fixedCount += 1;
      outputLines.push(decoded);
      continue;
    }

    // 1. Repair unclosed timestamp tags directly preceding another `[` (e.g. `[00:12.34[00:12.34]`)
    line = line.replace(
      new RegExp(`\\[+\\s*(${TIMESTAMP_INNER_PATTERN})\\s*(?=\\[)`, 'g'),
      (full, inner: string) => {
        const canonical = canonicalizeTimestampToken(inner);
        if (!canonical) return full;
        fixedCount += 1;
        return canonical;
      }
    );

    // 2. Repair double/nested brackets, inner whitespace, and comma decimals on timestamps
    line = line.replace(
      new RegExp(`\\[+\\s*(${TIMESTAMP_INNER_PATTERN})\\s*\\]+`, 'g'),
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

    // 4. Repair & canonicalize A2-Extension `<mm:ss.xx>` word/syllable timestamps while preserving them
    if (line.includes('<')) {
      const repairedAngle = repairEnhancedWordTags(line);
      line = repairedAngle.line;
      fixedCount += repairedAngle.fixes;
    }

    // 5. Extract & deduplicate metadata tags (also separates `[ti:...][ar:...]` and `[00:00.00][ti:...]`)
    let extractedMetaCount = 0;
    const metaTagsToEmit: string[] = [];
    const withoutMeta = line.replace(
      LRC_META_TAG_GLOBAL_REGEX,
      (_full, rawTag: string, rawVal: string) => {
        extractedMetaCount += 1;
        const cleanTag = rawTag.toLowerCase();
        const cleanVal = decodeHtmlEntities(rawVal).trim();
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
      const remainingTextWithoutStamps = stripEnhancedAngleTags(
        withoutMeta.replace(LRC_TIMESTAMP_GLOBAL_REGEX, '')
      );
      const hasMoreThanSingleMeta =
        extractedMetaCount > 1 || withoutMeta.trim().length > 0;
      if (hasMoreThanSingleMeta) {
        fixedCount += 1;
      }
      for (const metaLine of metaTagsToEmit) {
        outputLines.push(metaLine);
      }
      if (!remainingTextWithoutStamps) {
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
      const inner = m[1];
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
      if (afterBracket.length > 0 && afterBracket[0] === ' ' && m[2].trim().startsWith('[')) {
        fixedCount += 1;
      }
      working = m[2].trim();
    }

    LRC_TIMESTAMP_GLOBAL_REGEX.lastIndex = 0;
    const hasInlineTimestamp = LRC_TIMESTAMP_GLOBAL_REGEX.test(working);

    if (!hasInlineTimestamp) {
      if (leadingTags.length === 0) {
        const decoded = decodeHtmlEntities(line);
        if (decoded !== line) fixedCount += 1;
        outputLines.push(decoded);
      } else {
        emitSyncedLine(leadingTags, working);
      }
      continue;
    }

    // Split `working` around any inline/trailing `[mm:ss.xx]` timestamp tags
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
        cursor = working.length;
        break;
      }

      if (currentTags.some((t) => t.ms === ms)) {
        const trimmedCurrent = stripEnhancedAngleTags(currentText);
        const trimmedNext = stripEnhancedAngleTags(restAfter);
        if (
          trimmedCurrent &&
          trimmedCurrent.toLowerCase() === trimmedNext.toLowerCase()
        ) {
          cursor = working.length;
          break;
        }
        if (currentText && !currentText.endsWith(' ') && !restAfter.startsWith(' ')) {
          currentText += ' ';
        }
        cursor = match.index + match[0].length;
        continue;
      }

      if (stripEnhancedAngleTags(currentText).length > 0 || currentTags.length > 0) {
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
  offsetMs?: number;
} {
  const normalized = normalizeLyricsText(rawLyrics);
  const meta: { title?: string; artist?: string; album?: string; offsetMs?: number } = {};
  for (const rawLine of normalized.split('\n')) {
    const match = rawLine.trim().match(LRC_META_TAG_REGEX);
    if (!match) continue;
    const tag = match[1].toLowerCase();
    const val = match[2].trim();
    if (!val) continue;
    if (tag === 'ti' && !meta.title) meta.title = val;
    else if (tag === 'ar' && !meta.artist) meta.artist = val;
    else if (tag === 'al' && !meta.album) meta.album = val;
    else if (tag === 'offset' && meta.offsetMs === undefined) {
      const parsed = Number.parseInt(val.replace(/ms$/i, '').trim(), 10);
      if (Number.isFinite(parsed)) {
        meta.offsetMs = Math.max(-60000, Math.min(60000, parsed));
      }
    }
  }
  return meta;
}

/**
 * Parses an A2-Extension (Enhanced LRC) line body containing `<mm:ss.xx>` word/syllable
 * timestamps into clean display text plus timed word/syllable segments.
 * Preserves exact spacing for both word-level (`<00:01.00>Hello <00:01.50>world`) and
 * syllable-level (`Win<00:01.30>ter<00:01.60>nacht`) Enhanced LRC files, as well as
 * trailing end-timestamps (`<00:02.10>`).
 */
function parseEnhancedLineBody(
  rawBody: string,
  lineStartSec: number,
  offsetDeltaSec: number,
  repeatShiftSec = 0
): { plainText: string; words?: LyricWord[] } {
  ENHANCED_ANGLE_TAG_REGEX.lastIndex = 0;
  if (!ENHANCED_ANGLE_TAG_REGEX.test(rawBody)) {
    return { plainText: rawBody.trim() };
  }

  ENHANCED_ANGLE_TAG_REGEX.lastIndex = 0;
  const tokens: Array<{ type: 'text'; value: string } | { type: 'time'; timeSec: number }> = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = ENHANCED_ANGLE_TAG_REGEX.exec(rawBody)) !== null) {
    if (match.index > cursor) {
      tokens.push({ type: 'text', value: rawBody.slice(cursor, match.index) });
    }
    const ms = parseTimestampInnerToMs(match[1]);
    if (ms !== null) {
      const adjusted = Math.max(0, ms / 1000 + offsetDeltaSec + repeatShiftSec);
      tokens.push({ type: 'time', timeSec: adjusted });
    } else {
      tokens.push({ type: 'text', value: match[0] });
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < rawBody.length) {
    tokens.push({ type: 'text', value: rawBody.slice(cursor) });
  }

  const words: LyricWord[] = [];
  let pendingTime: number | null = null;
  let sawAnyTimeTag = false;

  for (const tok of tokens) {
    if (tok.type === 'time') {
      sawAnyTimeTag = true;
      if (words.length > 0 && words[words.length - 1].endTimeSec === null) {
        words[words.length - 1].endTimeSec = tok.timeSec;
      }
      pendingTime = tok.timeSec;
    } else {
      const textVal = tok.value;
      // Skip purely whitespace gaps before the very first word
      if (words.length === 0 && !textVal.trim()) {
        continue;
      }
      if (!sawAnyTimeTag) {
        // Leading syllable/word before the first `<mm:ss.xx>` inherits lineStartSec
        words.push({
          timeSec: lineStartSec,
          endTimeSec: null,
          text: textVal.replace(/^\s+/, ''),
        });
      } else {
        const startSec = pendingTime ?? lineStartSec;
        if (!textVal.trim() && words.length > 0) {
          // Whitespace-only gap between two timestamps attaches cleanly as trailing space on previous word
          if (!words[words.length - 1].text.endsWith(' ')) {
            words[words.length - 1].text += ' ';
          }
          continue;
        }
        words.push({
          timeSec: startSec,
          endTimeSec: null,
          text: words.length === 0 ? textVal.replace(/^\s+/, '') : textVal,
        });
      }
    }
  }

  if (words.length === 0) {
    return { plainText: '' };
  }

  // Trim trailing whitespace on the final word only
  words[words.length - 1].text = words[words.length - 1].text.replace(/\s+$/, '');
  const plainText = words
    .map((w) => w.text)
    .join('')
    .replace(/ {2,}/g, ' ')
    .trim();

  if (!plainText) {
    return { plainText: '' };
  }

  return { plainText, words };
}

export function parseLyrics(rawLyrics: string): {
  isSynced: boolean;
  isEnhanced: boolean;
  offsetMs: number;
  lines: LyricLine[];
} {
  const trimmed = normalizeLyricsText(rawLyrics).trim();
  if (!trimmed) {
    return { isSynced: false, isEnhanced: false, offsetMs: 0, lines: [] };
  }

  const rawLines = trimmed.split('\n');
  let offsetMs = 0;
  let hasOffset = false;

  // First pass: capture [offset:...] header tag if present
  for (const line of rawLines) {
    const m = line.trim().match(LRC_META_TAG_REGEX);
    if (m && m[1].toLowerCase() === 'offset' && !hasOffset) {
      const parsed = Number.parseInt(m[2].trim().replace(/ms$/i, '').trim(), 10);
      if (Number.isFinite(parsed)) {
        offsetMs = Math.max(-60000, Math.min(60000, parsed));
        hasOffset = true;
      }
    }
  }

  // Standard LRC specification: positive [offset:+500] brings lyrics earlier (-0.5s),
  // negative [offset:-500] delays lyrics (+0.5s).
  const offsetDeltaSec = -offsetMs / 1000;

  const syncedEntries: Array<{
    timeSec: number;
    text: string;
    words?: LyricWord[];
    order: number;
  }> = [];
  const emptyTimestamps: number[] = [];
  const unsyncedEntries: LyricLine[] = [];
  let orderCounter = 0;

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
      const ms = parseTimestampInnerToMs(match[1]);
      if (ms === null) break;
      const adjustedSec = Math.max(0, ms / 1000 + offsetDeltaSec);
      timestamps.push(adjustedSec);
      rest = match[2].trim();
    }

    if (timestamps.length > 0) {
      const baseTime = timestamps[0];
      const baseParsed = parseEnhancedLineBody(rest, baseTime, offsetDeltaSec, 0);
      if (baseParsed.plainText.length > 0) {
        timestamps.forEach((timeSec, tsIdx) => {
          const parsedBody =
            tsIdx === 0
              ? baseParsed
              : parseEnhancedLineBody(rest, timeSec, offsetDeltaSec, timeSec - baseTime);
          syncedEntries.push({
            timeSec,
            text: parsedBody.plainText,
            words: parsedBody.words,
            order: orderCounter++,
          });
        });
      } else {
        for (const timeSec of timestamps) {
          emptyTimestamps.push(timeSec);
        }
      }
    } else {
      // Plain text line (or line with only A2 `<mm:ss.xx>` tags and no leading `[mm:ss.xx]`)
      ENHANCED_ANGLE_TAG_REGEX.lastIndex = 0;
      const firstAngleMatch = ENHANCED_ANGLE_TAG_REGEX.exec(cleanLine);
      if (firstAngleMatch) {
        const firstMs = parseTimestampInnerToMs(firstAngleMatch[1]);
        if (firstMs !== null) {
          const lineStartSec = Math.max(0, firstMs / 1000 + offsetDeltaSec);
          const parsedBody = parseEnhancedLineBody(cleanLine, lineStartSec, offsetDeltaSec, 0);
          if (parsedBody.plainText.length > 0) {
            syncedEntries.push({
              timeSec: lineStartSec,
              text: parsedBody.plainText,
              words: parsedBody.words,
              order: orderCounter++,
            });
            continue;
          }
        }
      }

      unsyncedEntries.push({
        timeSec: null,
        text: stripEnhancedAngleTags(cleanLine),
      });
    }
  }

  const isSynced = syncedEntries.length > 0;
  if (!isSynced) {
    return { isSynced: false, isEnhanced: false, offsetMs, lines: unsyncedEntries };
  }

  // Stable sort by timestamp
  syncedEntries.sort((a, b) => {
    if (a.timeSec !== b.timeSec) return a.timeSec - b.timeSec;
    return a.order - b.order;
  });

  // Group bilingual / multi-line lyrics that share the same timestamp (within 20ms)
  // so both lines highlight together cleanly instead of skipping over the original line.
  const groupedSynced: LyricLine[] = [];
  for (const entry of syncedEntries) {
    const prev = groupedSynced[groupedSynced.length - 1];
    if (
      prev &&
      prev.timeSec !== null &&
      Math.abs(prev.timeSec - entry.timeSec) <= 0.02
    ) {
      const existingLower = new Set([
        prev.text.toLowerCase(),
        ...(prev.secondaryTexts ?? []).map((t) => t.toLowerCase()),
      ]);
      if (!existingLower.has(entry.text.toLowerCase())) {
        prev.secondaryTexts = [...(prev.secondaryTexts ?? []), entry.text];
      }
    } else {
      groupedSynced.push({
        timeSec: entry.timeSec,
        text: entry.text,
        ...(entry.words ? { words: entry.words } : {}),
      });
    }
  }

  // Insert meaningful instrumental break markers from empty timestamps (e.g. `[01:12.00]`)
  // only when they sit cleanly between vocal lines without overlapping any lyric timestamp.
  if (emptyTimestamps.length > 0 && groupedSynced.length > 0) {
    const sortedEmpty = Array.from(
      new Set(emptyTimestamps.map((t) => Math.round(t * 100) / 100))
    ).sort((a, b) => a - b);
    const firstVocal = groupedSynced[0].timeSec ?? 0;
    const lastVocal = groupedSynced[groupedSynced.length - 1].timeSec ?? 0;
    const instrumentalMarkers: LyricLine[] = [];

    for (const t of sortedEmpty) {
      if (t <= firstVocal + 0.5 || t >= lastVocal - 0.5) continue;
      const collidesWithVocal = groupedSynced.some(
        (line) => line.timeSec !== null && Math.abs(line.timeSec - t) < 0.5
      );
      if (collidesWithVocal) continue;
      const prevMarker = instrumentalMarkers[instrumentalMarkers.length - 1];
      if (prevMarker && prevMarker.timeSec !== null && Math.abs(prevMarker.timeSec - t) < 1.5) {
        continue;
      }
      instrumentalMarkers.push({
        timeSec: t,
        text: '',
        isInstrumental: true,
      });
    }

    if (instrumentalMarkers.length > 0) {
      groupedSynced.push(...instrumentalMarkers);
      groupedSynced.sort((a, b) => (a.timeSec ?? 0) - (b.timeSec ?? 0));
    }
  }

  // Backfill final word's endTimeSec from the next synced line if no trailing end-tag was provided
  for (let i = 0; i < groupedSynced.length; i++) {
    const line = groupedSynced[i];
    if (line.words && line.words.length > 0) {
      const lastWord = line.words[line.words.length - 1];
      if (lastWord.endTimeSec === null) {
        const nextLine = groupedSynced[i + 1];
        if (nextLine && nextLine.timeSec !== null && nextLine.timeSec > lastWord.timeSec) {
          lastWord.endTimeSec = nextLine.timeSec;
        }
      }
    }
  }

  const isEnhanced = groupedSynced.some((line) => Boolean(line.words && line.words.length > 0));
  const finalLines: LyricLine[] = [...groupedSynced, ...unsyncedEntries];

  return { isSynced: true, isEnhanced, offsetMs, lines: finalLines };
}

/**
 * Resolves the currently active lyric line index.
 * `userShiftSec`: positive values delay lyrics (trigger later), negative values bring lyrics earlier.
 */
export function getActiveLyricIndex(
  lines: LyricLine[],
  currentTimeSec: number,
  userShiftSec = 0
): number {
  if (lines.length === 0) return -1;
  const effectivePlayhead = currentTimeSec - userShiftSec;
  let activeIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].timeSec;
    if (t !== null && effectivePlayhead >= t - 0.15) {
      activeIdx = i;
    }
  }
  return activeIdx;
}

/**
 * Resolves the currently active word/syllable index inside an A2-Extension (Enhanced LRC) line.
 * Returns -1 before the first word starts.
 */
export function getActiveWordIndex(
  words: LyricWord[] | undefined,
  currentTimeSec: number,
  userShiftSec = 0
): number {
  if (!words || words.length === 0) return -1;
  const effectivePlayhead = currentTimeSec - userShiftSec;
  let activeIdx = -1;
  for (let i = 0; i < words.length; i++) {
    if (effectivePlayhead >= words[i].timeSec - 0.05) {
      activeIdx = i;
    }
  }
  return activeIdx;
}
