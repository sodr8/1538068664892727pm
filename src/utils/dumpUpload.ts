import {
  deriveFallbackTagsFromFilename,
  detectAudioFormat,
  formatAudioSpec,
  type ParsedAudioTags,
} from './audioMetadata';
import { extractLrcMetadata, normalizeLyricsText, parseLyrics } from './lyrics';

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.flac',
  '.mp3',
  '.wav',
  '.ogg',
  '.opus',
  '.m4a',
  '.aac',
]);

export const SUPPORTED_LYRICS_EXTENSIONS = new Set(['.lrc', '.txt']);

export interface FileLike {
  name: string;
  size?: number;
  type?: string;
}

export interface DumpAudioCandidate<TFile extends FileLike = File> {
  id: string;
  file: TFile;
  title: string;
  artist: string;
  album?: string;
  musicalKey?: string;
  durationSec?: number;
  format: string;
  specLabel: string;
  hasEmbeddedLyrics: boolean;
  hasEmbeddedCover: boolean;
  parsedTags?: ParsedAudioTags;
}

export interface DumpLrcCandidate<TFile extends FileLike = File> {
  id: string;
  file: TFile;
  rawText: string;
  metaTitle?: string;
  metaArtist?: string;
  metaAlbum?: string;
  hasSyncedTimestamps: boolean;
  lineCount: number;
}

export interface DumpMatchedPair<TFile extends FileLike = File> {
  audio: DumpAudioCandidate<TFile>;
  lrc: DumpLrcCandidate<TFile> | null;
  matchReason: 'stem' | 'artist-title' | 'tags' | 'title' | 'none';
  resolvedTitle: string;
  resolvedArtist: string;
  resolvedAlbum?: string;
}

function getFileExtension(fileName: string): string {
  const clean = fileName.split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx).toLowerCase() : '';
}

function getFileStem(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(0, idx) : base;
}

export function isSupportedAudioFile(file: FileLike): boolean {
  const ext = getFileExtension(file.name);
  if (SUPPORTED_AUDIO_EXTENSIONS.has(ext)) return true;
  const mime = (file.type || '').toLowerCase();
  return mime.startsWith('audio/');
}

export function isSupportedLyricsFile(file: FileLike): boolean {
  const ext = getFileExtension(file.name);
  if (SUPPORTED_LYRICS_EXTENSIONS.has(ext)) return true;
  const mime = (file.type || '').toLowerCase();
  return mime === 'text/plain' && ext !== '.cue' && ext !== '.nfo' && ext !== '.log';
}

export function normalizeMatchToken(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[_]+/g, ' ')
    .replace(/[–—]/g, '-')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPlaceholderTag(value: string | undefined, kind: 'artist' | 'title'): boolean {
  if (!value) return true;
  const norm = normalizeMatchToken(value);
  if (!norm) return true;
  if (kind === 'artist') {
    return (
      norm === 'unbekannter interpret' ||
      norm === 'unknown artist' ||
      norm === 'unknown' ||
      norm === 'various artists'
    );
  }
  return norm === 'unbekannter titel' || norm === 'unknown title' || norm === 'track';
}

export function buildArtistTitlePairKey(artist?: string, title?: string): string | null {
  if (isPlaceholderTag(artist, 'artist') || isPlaceholderTag(title, 'title')) {
    return null;
  }
  return `${normalizeMatchToken(artist!)}:::${normalizeMatchToken(title!)}`;
}

export function buildDumpAudioCandidate<TFile extends FileLike>(
  id: string,
  file: TFile,
  parsedMeta?: {
    format?: string;
    sampleRateHz?: number;
    bitDepth?: number;
    durationSec?: number;
    tags?: ParsedAudioTags;
    hasCover?: boolean;
  }
): DumpAudioCandidate<TFile> {
  const filenameFallback = deriveFallbackTagsFromFilename(file.name);
  const tags = parsedMeta?.tags ?? {};
  const hasFilenameArtist = !isPlaceholderTag(filenameFallback.artist, 'artist');

  const resolvedTitle = !isPlaceholderTag(tags.title, 'title')
    ? tags.title!.trim()
    : filenameFallback.title;
  const resolvedArtist = !isPlaceholderTag(tags.artist, 'artist')
    ? tags.artist!.trim()
    : hasFilenameArtist
      ? filenameFallback.artist
      : filenameFallback.artist;

  const format = parsedMeta?.format || detectAudioFormat(file.name, file.type);
  const specLabel = formatAudioSpec(
    {
      audioFormat: format,
      bitDepth: parsedMeta?.bitDepth,
      sampleRateHz: parsedMeta?.sampleRateHz,
      audioUrl: file.name,
    },
    true
  );

  return {
    id,
    file,
    title: resolvedTitle,
    artist: resolvedArtist,
    album: tags.album?.trim() || undefined,
    musicalKey: tags.musicalKey?.trim() || undefined,
    durationSec: parsedMeta?.durationSec,
    format,
    specLabel,
    hasEmbeddedLyrics: Boolean(tags.lyrics?.trim()),
    hasEmbeddedCover: Boolean(parsedMeta?.hasCover),
    parsedTags: tags,
  };
}

export function buildDumpLrcCandidate<TFile extends FileLike>(
  id: string,
  file: TFile,
  rawText: string
): DumpLrcCandidate<TFile> {
  const normalized = normalizeLyricsText(rawText).trim();
  const meta = extractLrcMetadata(normalized);
  const parsed = parseLyrics(normalized);
  return {
    id,
    file,
    rawText: normalized,
    metaTitle: meta.title,
    metaArtist: meta.artist,
    metaAlbum: meta.album,
    hasSyncedTimestamps: parsed.isSynced,
    lineCount: parsed.lines.length,
  };
}

export function matchDumpFiles<TFile extends FileLike>(
  audioCandidates: DumpAudioCandidate<TFile>[],
  lrcCandidates: DumpLrcCandidate<TFile>[]
): {
  matchedPairs: DumpMatchedPair<TFile>[];
  unmatchedLrcs: DumpLrcCandidate<TFile>[];
} {
  type Edge = {
    audioIdx: number;
    lrcIdx: number;
    score: number;
    reason: 'stem' | 'artist-title' | 'tags' | 'title';
  };

  const edges: Edge[] = [];
  const titleCountMap = new Map<string, number>();

  for (const lrc of lrcCandidates) {
    const fn = deriveFallbackTagsFromFilename(lrc.file.name);
    const t = normalizeMatchToken(lrc.metaTitle || fn.title);
    if (t) titleCountMap.set(t, (titleCountMap.get(t) ?? 0) + 1);
  }

  for (let aIdx = 0; aIdx < audioCandidates.length; aIdx++) {
    const audio = audioCandidates[aIdx];
    const audioStem = normalizeMatchToken(getFileStem(audio.file.name));
    const audioFn = deriveFallbackTagsFromFilename(audio.file.name);
    const audioFnPairKey = buildArtistTitlePairKey(audioFn.artist, audioFn.title);
    const audioResolvedPairKey = buildArtistTitlePairKey(audio.artist, audio.title);
    const audioTitleNorm = normalizeMatchToken(audio.title);

    for (let lIdx = 0; lIdx < lrcCandidates.length; lIdx++) {
      const lrc = lrcCandidates[lIdx];
      const lrcStem = normalizeMatchToken(getFileStem(lrc.file.name));
      const lrcFn = deriveFallbackTagsFromFilename(lrc.file.name);
      const lrcFnPairKey = buildArtistTitlePairKey(lrcFn.artist, lrcFn.title);
      const lrcMetaPairKey = buildArtistTitlePairKey(lrc.metaArtist, lrc.metaTitle);

      if (audioStem && lrcStem && audioStem === lrcStem) {
        edges.push({ audioIdx: aIdx, lrcIdx: lIdx, score: 100, reason: 'stem' });
        continue;
      }

      if (audioFnPairKey && lrcFnPairKey && audioFnPairKey === lrcFnPairKey) {
        edges.push({ audioIdx: aIdx, lrcIdx: lIdx, score: 95, reason: 'artist-title' });
        continue;
      }

      if (audioResolvedPairKey && lrcFnPairKey && audioResolvedPairKey === lrcFnPairKey) {
        edges.push({ audioIdx: aIdx, lrcIdx: lIdx, score: 90, reason: 'artist-title' });
        continue;
      }

      if (
        (audioResolvedPairKey && lrcMetaPairKey && audioResolvedPairKey === lrcMetaPairKey) ||
        (audioFnPairKey && lrcMetaPairKey && audioFnPairKey === lrcMetaPairKey)
      ) {
        edges.push({ audioIdx: aIdx, lrcIdx: lIdx, score: 85, reason: 'tags' });
        continue;
      }

      const lrcTitleNorm = normalizeMatchToken(lrc.metaTitle || lrcFn.title);
      if (
        audioTitleNorm &&
        lrcTitleNorm &&
        audioTitleNorm === lrcTitleNorm &&
        (titleCountMap.get(lrcTitleNorm) ?? 0) === 1 &&
        isPlaceholderTag(lrc.metaArtist || lrcFn.artist, 'artist')
      ) {
        edges.push({ audioIdx: aIdx, lrcIdx: lIdx, score: 60, reason: 'title' });
      }
    }
  }

  edges.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.audioIdx !== b.audioIdx) return a.audioIdx - b.audioIdx;
    return a.lrcIdx - b.lrcIdx;
  });

  const assignedLrcByAudio = new Map<number, { lrcIdx: number; reason: Edge['reason'] }>();
  const usedLrcs = new Set<number>();

  for (const edge of edges) {
    if (assignedLrcByAudio.has(edge.audioIdx) || usedLrcs.has(edge.lrcIdx)) continue;
    assignedLrcByAudio.set(edge.audioIdx, { lrcIdx: edge.lrcIdx, reason: edge.reason });
    usedLrcs.add(edge.lrcIdx);
  }

  const matchedPairs: DumpMatchedPair<TFile>[] = audioCandidates.map((audio, aIdx) => {
    const match = assignedLrcByAudio.get(aIdx);
    const lrc = match ? lrcCandidates[match.lrcIdx] : null;
    const lrcFn = lrc ? deriveFallbackTagsFromFilename(lrc.file.name) : null;

    const resolvedArtist =
      !isPlaceholderTag(audio.artist, 'artist')
        ? audio.artist
        : lrc?.metaArtist?.trim() ||
          (!isPlaceholderTag(lrcFn?.artist, 'artist') ? lrcFn!.artist : audio.artist);

    const resolvedTitle =
      !isPlaceholderTag(audio.title, 'title')
        ? audio.title
        : lrc?.metaTitle?.trim() ||
          (!isPlaceholderTag(lrcFn?.title, 'title') ? lrcFn!.title : audio.title);

    const resolvedAlbum = audio.album || lrc?.metaAlbum?.trim() || undefined;

    return {
      audio,
      lrc,
      matchReason: match ? match.reason : 'none',
      resolvedTitle,
      resolvedArtist,
      resolvedAlbum,
    };
  });

  const unmatchedLrcs = lrcCandidates.filter((_, idx) => !usedLrcs.has(idx));

  return { matchedPairs, unmatchedLrcs };
}
