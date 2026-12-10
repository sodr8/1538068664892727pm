import { normalizeLyricsText } from './lyrics';

export interface ParsedAudioTags {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  musicalKey?: string;
  trackNumber?: number;
  year?: number;
  lyrics?: string;
}

export interface ParsedAudioCover {
  data: Uint8Array;
  mimeType: string;
}

export interface ParsedAudioMetadata {
  format: string;
  sampleRateHz?: number;
  channels?: number;
  bitDepth?: number;
  totalSamples?: number;
  durationSec?: number;
  tags: ParsedAudioTags;
  cover?: ParsedAudioCover;
}

interface CoverCandidateState {
  cover?: ParsedAudioCover;
  pictureType: number;
}

const ID3V1_GENRES = [
  'Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop',
  'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae',
  'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks',
  'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion',
  'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip',
  'Gospel', 'Noise', 'AlternRock', 'Bass', 'Soul', 'Punk', 'Space', 'Meditative',
  'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic', 'Darkwave',
  'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream',
  'Southern Rock', 'Comedy', 'Cult', 'Gangsta', 'Top 40', 'Christian Rap',
  'Pop/Funk', 'Jungle', 'Native American', 'Cabaret', 'New Wave', 'Psychedelic',
  'Rave', 'Showtunes', 'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz',
  'Polka', 'Retro', 'Musical', 'Rock & Roll', 'Hard Rock', 'Folk', 'Folk-Rock',
  'National Folk', 'Swing', 'Fast Fusion', 'Bebop', 'Latin', 'Revival', 'Celtic',
  'Bluegrass', 'Avantgarde', 'Gothic Rock', 'Progressive Rock', 'Psychedelic Rock',
  'Symphonic Rock', 'Slow Rock', 'Big Band', 'Chorus', 'Easy Listening', 'Acoustic',
  'Humour', 'Speech', 'Chanson', 'Opera', 'Chamber Music', 'Sonata', 'Symphony',
  'Booty Bass', 'Primus', 'Porn Groove', 'Satire', 'Slow Jam', 'Club', 'Tango',
  'Samba', 'Folklore', 'Ballad', 'Power Ballad', 'Rhythmic Soul', 'Freestyle',
  'Duet', 'Punk Rock', 'Drum Solo', 'A cappella', 'Euro-House', 'Dance Hall',
  'Goa', 'Drum & Bass', 'Club-House', 'Hardcore', 'Terror', 'Indie', 'BritPop',
  'Negerpunk', 'Polsk Punk', 'Beat', 'Christian Gangsta Rap', 'Heavy Metal',
  'Black Metal', 'Crossover', 'Contemporary Christian', 'Christian Rock', 'Merengue',
  'Salsa', 'Thrash Metal', 'Anime', 'JPop', 'Synthpop',
];

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function decodeLatin1(bytes: Uint8Array): string {
  try {
    return new TextDecoder('iso-8859-1', { fatal: false }).decode(bytes);
  } catch {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  }
}

function decodeUtf16(bytes: Uint8Array, defaultLittleEndian = true): string {
  if (bytes.length === 0) return '';
  let littleEndian = defaultLittleEndian;
  let start = 0;
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      littleEndian = true;
      start = 2;
    } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      littleEndian = false;
      start = 2;
    }
  }
  const usable = bytes.subarray(start, bytes.length - ((bytes.length - start) % 2));
  try {
    return new TextDecoder(littleEndian ? 'utf-16le' : 'utf-16be', { fatal: false }).decode(usable);
  } catch {
    let out = '';
    for (let i = 0; i + 1 < usable.length; i += 2) {
      const code = littleEndian ? usable[i] | (usable[i + 1] << 8) : (usable[i] << 8) | usable[i + 1];
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out;
  }
}

function stripNullsAndTrim(text: string): string {
  return text.replace(/\u0000+$/g, '').replace(/\u0000/g, '').trim();
}

function cleanLyricsCandidate(raw: string): string {
  return normalizeLyricsText(stripNullsAndTrim(raw)).trim();
}

function hasSyncedLrcTimestamps(text: string): boolean {
  return /^\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m.test(text);
}

function assignLyricsTag(tags: ParsedAudioTags, candidateRaw: string): void {
  const cleaned = cleanLyricsCandidate(candidateRaw);
  if (!cleaned) return;
  if (!tags.lyrics) {
    tags.lyrics = cleaned;
    return;
  }
  // Prefer timestamp-synced LRC text over unsynced plain lyrics
  if (hasSyncedLrcTimestamps(cleaned) && !hasSyncedLrcTimestamps(tags.lyrics)) {
    tags.lyrics = cleaned;
  }
}

function formatMsToLrcTag(ms: number): string {
  const totalSec = Math.max(0, ms) / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const centis = Math.floor((totalSec * 100) % 100);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`;
}

const B64_LOOKUP = new Int8Array(128).fill(-1);
{
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < alphabet.length; i++) {
    B64_LOOKUP[alphabet.charCodeAt(i)] = i;
  }
  B64_LOOKUP['-'.charCodeAt(0)] = 62;
  B64_LOOKUP['_'.charCodeAt(0)] = 63;
}

function decodeBase64ToBytes(input: string): Uint8Array | null {
  const vals: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code === 61 /* '=' */) break;
    if (code <= 32) continue;
    if (code >= 128) return null;
    const mapped = B64_LOOKUP[code];
    if (mapped < 0) return null;
    vals.push(mapped);
  }
  if (vals.length < 4) return null;

  const outLen = Math.floor((vals.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let o = 0;
  for (let i = 0; i + 1 < vals.length; i += 4) {
    const a = vals[i];
    const b = vals[i + 1];
    const c = i + 2 < vals.length ? vals[i + 2] : 0;
    const d = i + 3 < vals.length ? vals[i + 3] : 0;

    if (o < outLen) out[o++] = (a << 2) | (b >> 4);
    if (i + 2 < vals.length && o < outLen) out[o++] = ((b & 0x0f) << 4) | (c >> 2);
    if (i + 3 < vals.length && o < outLen) out[o++] = ((c & 0x03) << 6) | d;
  }
  return out.subarray(0, o);
}

function sniffImageMimeType(bytes: Uint8Array): string | undefined {
  if (bytes.length < 8) return undefined;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  return undefined;
}

function normalizeImageMime(rawMime: string | undefined, data: Uint8Array): string | undefined {
  const sniffed = sniffImageMimeType(data);
  if (sniffed) return sniffed;
  const lower = (rawMime || '').trim().toLowerCase();
  if (!lower || lower === '-->') return undefined;
  if (lower === 'image/jpeg' || lower === 'image/jpg' || lower === 'jpg' || lower === 'jpeg') {
    return 'image/jpeg';
  }
  if (lower === 'image/png' || lower === 'png') return 'image/png';
  if (lower === 'image/webp' || lower === 'webp') return 'image/webp';
  if (lower === 'image/gif' || lower === 'gif') return 'image/gif';
  return undefined;
}

function considerCoverCandidate(
  state: CoverCandidateState,
  candidate: ParsedAudioCover | null | undefined,
  pictureType: number
): void {
  if (!candidate || candidate.data.length < 16) return;
  if (!state.cover) {
    state.cover = candidate;
    state.pictureType = pictureType;
    return;
  }
  // Prefer Front Cover (pictureType === 3) over generic artwork
  if (state.pictureType !== 3 && pictureType === 3) {
    state.cover = candidate;
    state.pictureType = pictureType;
  }
}

export function parseFlacPictureBlock(
  bytes: Uint8Array,
  start = 0,
  end = bytes.length
): { pictureType: number; cover: ParsedAudioCover } | null {
  if (start + 32 > end) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = start;
  const pictureType = view.getUint32(cursor, false);
  cursor += 4;

  const mimeLen = view.getUint32(cursor, false);
  cursor += 4;
  if (cursor + mimeLen + 4 > end) return null;
  const rawMime = decodeLatin1(bytes.subarray(cursor, cursor + mimeLen));
  cursor += mimeLen;

  const descLen = view.getUint32(cursor, false);
  cursor += 4;
  if (cursor + descLen + 20 > end) return null;
  cursor += descLen + 16; // skip description + width/height/depth/colors

  const dataLen = view.getUint32(cursor, false);
  cursor += 4;
  if (dataLen <= 16 || cursor + dataLen > end) return null;

  const imageData = bytes.slice(cursor, cursor + dataLen);
  const mimeType = normalizeImageMime(rawMime, imageData);
  if (!mimeType) return null;

  return {
    pictureType,
    cover: { data: imageData, mimeType },
  };
}

function parseGenreValue(raw: string): string {
  const cleaned = stripNullsAndTrim(raw);
  if (!cleaned) return '';
  const match = cleaned.match(/^\((\d+)\)\s*(.*)$/);
  if (match) {
    const trailing = match[2].trim();
    if (trailing) return trailing;
    const idx = Number.parseInt(match[1], 10);
    if (idx >= 0 && idx < ID3V1_GENRES.length) return ID3V1_GENRES[idx];
  }
  if (/^\d+$/.test(cleaned)) {
    const idx = Number.parseInt(cleaned, 10);
    if (idx >= 0 && idx < ID3V1_GENRES.length) return ID3V1_GENRES[idx];
  }
  return cleaned;
}

function parseTrackNumberValue(raw: string): number | undefined {
  const part = raw.split('/')[0]?.trim();
  const num = Number.parseInt(part || '', 10);
  if (Number.isFinite(num) && num >= 1 && num <= 999) return num;
  return undefined;
}

function parseYearValue(raw: string): number | undefined {
  const match = raw.match(/\b(19\d{2}|20\d{2})\b/);
  if (!match) return undefined;
  const num = Number.parseInt(match[1], 10);
  if (Number.isFinite(num) && num >= 1900 && num <= 2100) return num;
  return undefined;
}

function isVorbisLyricsKey(key: string): boolean {
  return (
    key === 'LYRICS' ||
    key === 'LYRIC' ||
    key === 'UNSYNCEDLYRICS' ||
    key === 'UNSYNCED LYRICS' ||
    key === 'UNSYNCED_LYRICS' ||
    key === 'SYNCEDLYRICS' ||
    key === 'SYNCED LYRICS' ||
    key === 'SYNCED_LYRICS' ||
    key === 'USLT' ||
    key === 'SYLT' ||
    key.startsWith('LYRICS:') ||
    key.startsWith('LYRICS_') ||
    key.startsWith('UNSYNCEDLYRICS:') ||
    key.startsWith('SYNCEDLYRICS:')
  );
}

interface LegacyCoverArtAccumulator {
  base64?: string;
  mime?: string;
}

function applyVorbisCommentEntry(
  entry: string,
  tags: ParsedAudioTags,
  coverState: CoverCandidateState,
  legacyCoverArt: LegacyCoverArtAccumulator
): void {
  const eqIdx = entry.indexOf('=');
  if (eqIdx <= 0) return;
  const key = entry.slice(0, eqIdx).trim().toUpperCase();
  const val = entry.slice(eqIdx + 1).trim();
  if (!val) return;

  if (key === 'TITLE' && !tags.title) tags.title = val;
  else if ((key === 'ARTIST' || key === 'ALBUMARTIST' || key === 'ALBUM ARTIST') && !tags.artist) {
    tags.artist = val;
  } else if (key === 'ALBUM' && !tags.album) tags.album = val;
  else if (key === 'GENRE' && !tags.genre) tags.genre = parseGenreValue(val);
  else if ((key === 'INITIALKEY' || key === 'KEY') && !tags.musicalKey) tags.musicalKey = val;
  else if ((key === 'TRACKNUMBER' || key === 'TRACK') && !tags.trackNumber) {
    tags.trackNumber = parseTrackNumberValue(val);
  } else if ((key === 'DATE' || key === 'YEAR') && !tags.year) {
    tags.year = parseYearValue(val);
  } else if (isVorbisLyricsKey(key)) {
    assignLyricsTag(tags, val);
  } else if (key === 'METADATA_BLOCK_PICTURE') {
    const rawBlock = decodeBase64ToBytes(val);
    if (rawBlock) {
      const pic = parseFlacPictureBlock(rawBlock);
      if (pic) {
        considerCoverCandidate(coverState, pic.cover, pic.pictureType);
      } else {
        const mimeType = normalizeImageMime(undefined, rawBlock);
        if (mimeType) considerCoverCandidate(coverState, { data: rawBlock, mimeType }, 3);
      }
    }
  } else if (key === 'COVERARTMIME') {
    legacyCoverArt.mime = val;
  } else if (key === 'COVERART') {
    legacyCoverArt.base64 = val;
  }
}

function parseVorbisCommentPacket(
  bytes: Uint8Array,
  startOffset: number,
  endOffset: number,
  tags: ParsedAudioTags,
  coverState: CoverCandidateState
): void {
  if (startOffset + 8 > endOffset) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = startOffset;
  const vendorLen = view.getUint32(cursor, true);
  cursor += 4 + vendorLen;
  if (cursor + 4 > endOffset) return;
  const commentCount = Math.min(view.getUint32(cursor, true), 4096);
  cursor += 4;
  const legacyCoverArt: LegacyCoverArtAccumulator = {};
  for (let i = 0; i < commentCount && cursor + 4 <= endOffset; i++) {
    const commentLen = view.getUint32(cursor, true);
    cursor += 4;
    if (cursor + commentLen > endOffset) break;
    const entry = decodeUtf8(bytes.subarray(cursor, cursor + commentLen));
    cursor += commentLen;
    applyVorbisCommentEntry(entry, tags, coverState, legacyCoverArt);
  }
  if (legacyCoverArt.base64 && !coverState.cover) {
    const imgBytes = decodeBase64ToBytes(legacyCoverArt.base64);
    if (imgBytes) {
      const mimeType = normalizeImageMime(legacyCoverArt.mime, imgBytes);
      if (mimeType) {
        considerCoverCandidate(coverState, { data: imgBytes, mimeType }, 3);
      }
    }
  }
}

export function deriveFallbackTagsFromFilename(fileName: string): {
  title: string;
  artist: string;
} {
  const baseName = fileName
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.[^.]+$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() ?? '';

  if (!baseName) {
    return { title: 'Unbekannter Titel', artist: 'Unbekannter Interpret' };
  }

  // Handle "Artist - Title" or "01 - Artist - Title"
  const withoutTrackPrefix = baseName.replace(/^\d{1,3}\s*[-.]\s*/, '').trim();
  const segments = (withoutTrackPrefix || baseName)
    .split(/\s+-\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length >= 2) {
    return {
      artist: segments[0],
      title: segments.slice(1).join(' - '),
    };
  }

  return {
    title: withoutTrackPrefix || baseName,
    artist: 'Unbekannter Interpret',
  };
}

export function detectAudioFormat(fileNameOrUrl: string, mimeType?: string): string {
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('opus')) return 'OPUS';
  if (mime.includes('flac')) return 'FLAC';
  if (mime.includes('wav')) return 'WAV';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'MP3';
  if (mime.includes('ogg')) return 'OGG';
  if (mime.includes('aac') || mime.includes('mp4') || mime.includes('m4a')) return 'AAC';

  const clean = fileNameOrUrl.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.opus')) return 'OPUS';
  if (clean.endsWith('.flac')) return 'FLAC';
  if (clean.endsWith('.wav')) return 'WAV';
  if (clean.endsWith('.mp3')) return 'MP3';
  if (clean.endsWith('.ogg')) return 'OGG';
  if (clean.endsWith('.m4a') || clean.endsWith('.aac')) return 'AAC';
  return 'Audio';
}

export function isLosslessAudioFormat(format?: string): boolean {
  const upper = (format || '').toUpperCase();
  return upper === 'FLAC' || upper === 'WAV';
}

export function formatSampleRateKhz(sampleRateHz?: number): string {
  if (!sampleRateHz || !Number.isFinite(sampleRateHz) || sampleRateHz <= 0) return '';
  const khz = sampleRateHz / 1000;
  const formatted = Number.isInteger(khz)
    ? String(khz)
    : khz.toFixed(2).replace(/0$/, '').replace('.', ',');
  return `${formatted} kHz`;
}

export function formatAudioSpec(
  song: {
    audioFormat?: string;
    bitDepth?: number;
    sampleRateHz?: number;
    audioUrl?: string;
  },
  detailed = true
): string {
  const format = song.audioFormat || (song.audioUrl ? detectAudioFormat(song.audioUrl) : 'Audio');
  if (!detailed) return format;

  const parts: string[] = [];
  if (song.bitDepth && song.bitDepth > 0) {
    parts.push(`${song.bitDepth} Bit`);
  }
  if (song.sampleRateHz && song.sampleRateHz > 0) {
    parts.push(formatSampleRateKhz(song.sampleRateHz));
  }
  if (parts.length === 0) return format;
  return `${format} · ${parts.join(' / ')}`;
}

export function parseFlacMetadata(bytes: Uint8Array): ParsedAudioMetadata | null {
  if (bytes.length < 42) return null;
  if (bytes[0] !== 0x66 || bytes[1] !== 0x4c || bytes[2] !== 0x61 || bytes[3] !== 0x43) {
    return null;
  }

  let offset = 4;
  let sampleRateHz: number | undefined;
  let channels: number | undefined;
  let bitDepth: number | undefined;
  let totalSamples: number | undefined;
  let durationSec: number | undefined;
  const tags: ParsedAudioTags = {};
  const coverState: CoverCandidateState = { pictureType: -1 };

  while (offset + 4 <= bytes.length) {
    const header = bytes[offset];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
    const payloadStart = offset + 4;
    const payloadEnd = payloadStart + blockLen;

    if (payloadEnd > bytes.length) break;

    if (blockType === 0 && blockLen >= 34) {
      const p = payloadStart + 10;
      const b0 = bytes[p];
      const b1 = bytes[p + 1];
      const b2 = bytes[p + 2];
      const b3 = bytes[p + 3];
      const b4 = bytes[p + 4];
      const b5 = bytes[p + 5];
      const b6 = bytes[p + 6];
      const b7 = bytes[p + 7];

      sampleRateHz = (b0 << 12) | (b1 << 4) | (b2 >> 4);
      channels = ((b2 >> 1) & 0x07) + 1;
      bitDepth = (((b2 & 0x01) << 4) | (b3 >> 4)) + 1;
      totalSamples =
        (b3 & 0x0f) * 4294967296 +
        ((b4 << 24) >>> 0) +
        (b5 << 16) +
        (b6 << 8) +
        b7;

      if (sampleRateHz > 0 && totalSamples > 0) {
        durationSec = Math.max(1, Math.round(totalSamples / sampleRateHz));
      }
    } else if (blockType === 4 && blockLen >= 8) {
      parseVorbisCommentPacket(bytes, payloadStart, payloadEnd, tags, coverState);
    } else if (blockType === 6 && blockLen >= 32) {
      const pic = parseFlacPictureBlock(bytes, payloadStart, payloadEnd);
      if (pic) {
        considerCoverCandidate(coverState, pic.cover, pic.pictureType);
      }
    }

    offset = payloadEnd;
    if (isLast) break;
  }

  return {
    format: 'FLAC',
    sampleRateHz,
    channels,
    bitDepth,
    totalSamples,
    durationSec,
    tags,
    cover: coverState.cover,
  };
}

export function parseWavMetadata(bytes: Uint8Array): ParsedAudioMetadata | null {
  if (bytes.length < 44) return null;
  if (
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 ||
    bytes[9] !== 0x41 ||
    bytes[10] !== 0x56 ||
    bytes[11] !== 0x45
  ) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let channels: number | undefined;
  let sampleRateHz: number | undefined;
  let byteRate: number | undefined;
  let bitDepth: number | undefined;
  let dataBytes: number | undefined;
  const tags: ParsedAudioTags = {};

  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const size = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;

    if (id === 'fmt ' && payloadStart + 16 <= bytes.length) {
      channels = view.getUint16(payloadStart + 2, true);
      sampleRateHz = view.getUint32(payloadStart + 4, true);
      byteRate = view.getUint32(payloadStart + 8, true);
      bitDepth = view.getUint16(payloadStart + 14, true);
    } else if (id === 'LIST' && payloadStart + 4 <= bytes.length) {
      const listType = String.fromCharCode(
        bytes[payloadStart],
        bytes[payloadStart + 1],
        bytes[payloadStart + 2],
        bytes[payloadStart + 3]
      );
      if (listType === 'INFO') {
        const listEnd = Math.min(bytes.length, payloadStart + size);
        let subOffset = payloadStart + 4;
        while (subOffset + 8 <= listEnd) {
          const subId = String.fromCharCode(
            bytes[subOffset],
            bytes[subOffset + 1],
            bytes[subOffset + 2],
            bytes[subOffset + 3]
          );
          const subSize = view.getUint32(subOffset + 4, true);
          const subPayload = subOffset + 8;
          const subEnd = Math.min(listEnd, subPayload + subSize);
          const val = stripNullsAndTrim(decodeUtf8(bytes.subarray(subPayload, subEnd)));
          if (val) {
            if (subId === 'INAM' && !tags.title) tags.title = val;
            else if (subId === 'IART' && !tags.artist) tags.artist = val;
            else if (subId === 'IPRD' && !tags.album) tags.album = val;
            else if (subId === 'IGNR' && !tags.genre) tags.genre = parseGenreValue(val);
            else if (subId === 'ICRD' && !tags.year) tags.year = parseYearValue(val);
            else if (subId === 'ITRK' && !tags.trackNumber) tags.trackNumber = parseTrackNumberValue(val);
          }
          subOffset = subPayload + subSize + (subSize % 2);
        }
      }
    } else if (id === 'data') {
      dataBytes = size;
    }

    const paddedSize = size + (size % 2);
    if (payloadStart + paddedSize <= offset) break;
    offset = payloadStart + paddedSize;
  }

  let durationSec: number | undefined;
  if (dataBytes && byteRate && byteRate > 0) {
    durationSec = Math.max(1, Math.round(dataBytes / byteRate));
  }

  return {
    format: 'WAV',
    sampleRateHz,
    channels,
    bitDepth,
    durationSec,
    tags,
  };
}

function removeUnsynchronisation(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let w = 0;
  for (let i = 0; i < bytes.length; i++) {
    out[w++] = bytes[i];
    if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) {
      i += 1;
    }
  }
  return out.subarray(0, w);
}

function findNullTerminator(bytes: Uint8Array, start: number, encoding: number): number {
  const isUtf16 = encoding === 1 || encoding === 2;
  if (isUtf16) {
    let cursor = start;
    while (cursor + 1 < bytes.length) {
      if (bytes[cursor] === 0 && bytes[cursor + 1] === 0) return cursor + 2;
      cursor += 2;
    }
    return bytes.length;
  }
  let cursor = start;
  while (cursor < bytes.length && bytes[cursor] !== 0) {
    cursor += 1;
  }
  return cursor < bytes.length ? cursor + 1 : bytes.length;
}

function decodeEncodedSegment(bytes: Uint8Array, encoding: number): string {
  if (bytes.length === 0) return '';
  if (encoding === 0) return stripNullsAndTrim(decodeLatin1(bytes));
  if (encoding === 1) return stripNullsAndTrim(decodeUtf16(bytes, true));
  if (encoding === 2) return stripNullsAndTrim(decodeUtf16(bytes, false));
  if (encoding === 3) return stripNullsAndTrim(decodeUtf8(bytes));
  return stripNullsAndTrim(decodeUtf8(bytes));
}

function decodeId3TextPayload(payload: Uint8Array): string {
  if (payload.length === 0) return '';
  const encoding = payload[0];
  return decodeEncodedSegment(payload.subarray(1), encoding);
}

function decodeUsltPayload(payload: Uint8Array): string {
  if (payload.length < 5) return '';
  const encoding = payload[0];
  const textStart = findNullTerminator(payload, 4, encoding);
  return cleanLyricsCandidate(decodeEncodedSegment(payload.subarray(textStart), encoding));
}

function decodeTxxxFrame(payload: Uint8Array): { description: string; value: string } | null {
  if (payload.length < 2) return null;
  const encoding = payload[0];
  const descEndWithNull = findNullTerminator(payload, 1, encoding);
  const descNullLen = encoding === 1 || encoding === 2 ? 2 : 1;
  const descSliceEnd = Math.max(1, descEndWithNull - (descEndWithNull <= payload.length ? descNullLen : 0));
  const description = decodeEncodedSegment(payload.subarray(1, descSliceEnd), encoding).toUpperCase();
  const value = decodeEncodedSegment(payload.subarray(descEndWithNull), encoding);
  if (!description || !value) return null;
  return { description, value };
}

function decodeSyltPayload(payload: Uint8Array): string {
  // encoding(1) + language(3) + timestampFormat(1) + contentType(1) + desc(null-terminated)
  if (payload.length < 8) return '';
  const encoding = payload[0];
  const timestampFormat = payload[4];
  // contentType 1=lyrics, 2=text transcription, 0=other (skip non-lyric types if clearly unrelated)
  const contentType = payload[5];
  if (contentType > 2 && contentType !== 1) return '';
  // timestampFormat: 2 = milliseconds (most common)
  const isMs = timestampFormat === 2;
  let cursor = findNullTerminator(payload, 6, encoding);
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const lines: string[] = [];

  while (cursor < payload.length) {
    const textEndWithNull = findNullTerminator(payload, cursor, encoding);
    const nullLen = encoding === 1 || encoding === 2 ? 2 : 1;
    const textSliceEnd = Math.max(cursor, textEndWithNull - (textEndWithNull <= payload.length ? nullLen : 0));
    if (textEndWithNull + 4 > payload.length) break;
    const rawLine = decodeEncodedSegment(payload.subarray(cursor, textSliceEnd), encoding).replace(/\n/g, ' ');
    const stampVal = view.getUint32(textEndWithNull, false);
    cursor = textEndWithNull + 4;
    if (rawLine) {
      if (isMs) {
        const cleanedLine = rawLine.trim();
        if (/^\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(cleanedLine)) {
          lines.push(cleanedLine);
        } else {
          lines.push(`${formatMsToLrcTag(stampVal)}${cleanedLine}`);
        }
      } else {
        lines.push(rawLine);
      }
    }
  }
  return lines.join('\n').trim();
}

function decodeApicPayload(payload: Uint8Array, isId3v22Pic: boolean): { pictureType: number; cover: ParsedAudioCover } | null {
  if (payload.length < 8) return null;
  const encoding = payload[0];
  let cursor = 1;
  let rawMime = '';

  if (isId3v22Pic) {
    if (cursor + 3 > payload.length) return null;
    rawMime = decodeLatin1(payload.subarray(cursor, cursor + 3));
    cursor += 3;
  } else {
    let mimeEnd = cursor;
    while (mimeEnd < payload.length && payload[mimeEnd] !== 0) {
      mimeEnd += 1;
    }
    rawMime = decodeLatin1(payload.subarray(cursor, mimeEnd));
    cursor = mimeEnd < payload.length ? mimeEnd + 1 : payload.length;
  }

  if (cursor >= payload.length) return null;
  const pictureType = payload[cursor];
  cursor += 1;

  cursor = findNullTerminator(payload, cursor, encoding);
  if (cursor + 16 > payload.length) return null;

  const imageData = payload.slice(cursor);
  const mimeType = normalizeImageMime(rawMime, imageData);
  if (!mimeType) return null;
  return {
    pictureType,
    cover: { data: imageData, mimeType },
  };
}

function parseSynchsafeUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

const MPEG1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MPEG1_SAMPLE_RATES = [44100, 48000, 32000, 0];
const MPEG2_SAMPLE_RATES = [22050, 24000, 16000, 0];

export function parseMp3Metadata(
  bytes: Uint8Array,
  totalFileBytes?: number
): ParsedAudioMetadata | null {
  const hasId3v2 =
    bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;

  const tags: ParsedAudioTags = {};
  const coverState: CoverCandidateState = { pictureType: -1 };
  let audioDataStart = 0;

  if (hasId3v2) {
    const versionMajor = bytes[3];
    const headerFlags = bytes[5];
    const headerUnsync = (headerFlags & 0x80) !== 0;
    const tagSize = parseSynchsafeUint32(bytes, 6);
    const tagEnd = Math.min(bytes.length, 10 + tagSize);
    audioDataStart = 10 + tagSize;

    let offset = 10;
    if ((headerFlags & 0x40) !== 0 && offset + 4 <= tagEnd) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const extSize =
        versionMajor === 4 ? parseSynchsafeUint32(bytes, offset) : view.getUint32(offset, false);
      offset += Math.max(4, extSize);
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    if (versionMajor === 2) {
      while (offset + 6 <= tagEnd) {
        if (bytes[offset] === 0) break;
        const frameId = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2]);
        const frameSize =
          (bytes[offset + 3] << 16) | (bytes[offset + 4] << 8) | bytes[offset + 5];
        const payloadStart = offset + 6;
        const payloadEnd = payloadStart + frameSize;
        if (frameSize <= 0 || payloadEnd > tagEnd) break;

        let payload = bytes.subarray(payloadStart, payloadEnd);
        if (headerUnsync) payload = removeUnsynchronisation(payload);

        if (frameId === 'TT2' && !tags.title) tags.title = decodeId3TextPayload(payload);
        else if (frameId === 'TP1' && !tags.artist) tags.artist = decodeId3TextPayload(payload);
        else if (frameId === 'TAL' && !tags.album) tags.album = decodeId3TextPayload(payload);
        else if (frameId === 'TCO' && !tags.genre) tags.genre = parseGenreValue(decodeId3TextPayload(payload));
        else if (frameId === 'TYE' && !tags.year) tags.year = parseYearValue(decodeId3TextPayload(payload));
        else if (frameId === 'ULT') assignLyricsTag(tags, decodeUsltPayload(payload));
        else if (frameId === 'SLT') assignLyricsTag(tags, decodeSyltPayload(payload));
        else if (frameId === 'PIC') {
          const pic = decodeApicPayload(payload, true);
          if (pic) considerCoverCandidate(coverState, pic.cover, pic.pictureType);
        }

        offset = payloadEnd;
      }
    } else if (versionMajor === 3 || versionMajor === 4) {
      while (offset + 10 <= tagEnd) {
        if (bytes[offset] === 0) break;
        const frameId = String.fromCharCode(
          bytes[offset],
          bytes[offset + 1],
          bytes[offset + 2],
          bytes[offset + 3]
        );
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

        let frameSize =
          versionMajor === 4
            ? parseSynchsafeUint32(bytes, offset + 4)
            : view.getUint32(offset + 4, false);

        const frameFormatFlags = bytes[offset + 9];
        const payloadStart = offset + 10;
        if (
          versionMajor === 4 &&
          bytes[offset + 4] < 0x80 &&
          (bytes[offset + 5] >= 0x80 || bytes[offset + 6] >= 0x80 || bytes[offset + 7] >= 0x80)
        ) {
          frameSize = view.getUint32(offset + 4, false);
        }

        const payloadEnd = payloadStart + frameSize;
        if (frameSize <= 0 || payloadEnd > tagEnd) break;

        let payloadStartAdjusted = payloadStart;
        if (versionMajor === 4 && (frameFormatFlags & 0x01) !== 0 && payloadStartAdjusted + 4 <= payloadEnd) {
          // Skip 4-byte Data Length Indicator in v2.4
          payloadStartAdjusted += 4;
        }
        let payload = bytes.subarray(payloadStartAdjusted, payloadEnd);
        if (headerUnsync || (versionMajor === 4 && (frameFormatFlags & 0x02) !== 0)) {
          payload = removeUnsynchronisation(payload);
        }

        if (frameId === 'TIT2' && !tags.title) tags.title = decodeId3TextPayload(payload);
        else if ((frameId === 'TPE1' || frameId === 'TPE2') && !tags.artist) {
          tags.artist = decodeId3TextPayload(payload);
        } else if (frameId === 'TALB' && !tags.album) tags.album = decodeId3TextPayload(payload);
        else if (frameId === 'TCON' && !tags.genre) {
          tags.genre = parseGenreValue(decodeId3TextPayload(payload));
        } else if (frameId === 'TKEY' && !tags.musicalKey) {
          tags.musicalKey = decodeId3TextPayload(payload);
        } else if (frameId === 'TRCK' && !tags.trackNumber) {
          tags.trackNumber = parseTrackNumberValue(decodeId3TextPayload(payload));
        } else if ((frameId === 'TDRC' || frameId === 'TYER') && !tags.year) {
          tags.year = parseYearValue(decodeId3TextPayload(payload));
        } else if (frameId === 'USLT') {
          assignLyricsTag(tags, decodeUsltPayload(payload));
        } else if (frameId === 'SYLT') {
          assignLyricsTag(tags, decodeSyltPayload(payload));
        } else if (frameId === 'TXXX') {
          const txxx = decodeTxxxFrame(payload);
          if (txxx && isVorbisLyricsKey(txxx.description)) {
            assignLyricsTag(tags, txxx.value);
          }
        } else if (frameId === 'APIC') {
          const pic = decodeApicPayload(payload, false);
          if (pic) considerCoverCandidate(coverState, pic.cover, pic.pictureType);
        }

        offset = payloadEnd;
      }
    }
  }

  // Fallback ID3v1 check at the end of buffer (if whole file or tail available)
  if (bytes.length >= 128) {
    const tailOffset = bytes.length - 128;
    if (
      bytes[tailOffset] === 0x54 &&
      bytes[tailOffset + 1] === 0x41 &&
      bytes[tailOffset + 2] === 0x47
    ) {
      if (!tags.title) tags.title = stripNullsAndTrim(decodeLatin1(bytes.subarray(tailOffset + 3, tailOffset + 33))) || undefined;
      if (!tags.artist) tags.artist = stripNullsAndTrim(decodeLatin1(bytes.subarray(tailOffset + 33, tailOffset + 63))) || undefined;
      if (!tags.album) tags.album = stripNullsAndTrim(decodeLatin1(bytes.subarray(tailOffset + 63, tailOffset + 93))) || undefined;
      if (!tags.year) tags.year = parseYearValue(decodeLatin1(bytes.subarray(tailOffset + 93, tailOffset + 97)));
      if (!tags.genre) {
        const gIdx = bytes[tailOffset + 127];
        if (gIdx < ID3V1_GENRES.length) tags.genre = ID3V1_GENRES[gIdx];
      }
    }
  }

  // Probe first MPEG frame sync for sampleRateHz / channels / duration estimate
  let sampleRateHz: number | undefined;
  let channels: number | undefined;
  let durationSec: number | undefined;
  const searchStart = Math.min(bytes.length, Math.max(0, audioDataStart));
  const searchLimit = Math.min(bytes.length - 4, searchStart + 65536);

  for (let i = searchStart; i <= searchLimit; i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const versionBits = (bytes[i + 1] >> 3) & 0x03;
      const layerBits = (bytes[i + 1] >> 1) & 0x03;
      const bitrateIdx = (bytes[i + 2] >> 4) & 0x0f;
      const sampleRateIdx = (bytes[i + 2] >> 2) & 0x03;
      const channelMode = (bytes[i + 3] >> 6) & 0x03;

      if (versionBits === 1 || layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) {
        continue;
      }

      const isMpeg1 = versionBits === 3;
      sampleRateHz = isMpeg1 ? MPEG1_SAMPLE_RATES[sampleRateIdx] : MPEG2_SAMPLE_RATES[sampleRateIdx];
      channels = channelMode === 3 ? 1 : 2;
      const bitrateKbps = isMpeg1 ? MPEG1_L3_BITRATES[bitrateIdx] : MPEG2_L3_BITRATES[bitrateIdx];

      const effectiveFileBytes = totalFileBytes ?? bytes.length;
      if (bitrateKbps > 0 && effectiveFileBytes > audioDataStart) {
        durationSec = Math.max(1, Math.round(((effectiveFileBytes - audioDataStart) * 8) / (bitrateKbps * 1000)));
      }
      break;
    }
  }

  if (!hasId3v2 && !sampleRateHz && Object.keys(tags).length === 0 && !coverState.cover) {
    return null;
  }

  return {
    format: 'MP3',
    sampleRateHz,
    channels,
    durationSec,
    tags,
    cover: coverState.cover,
  };
}

function concatUint8Chunks(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0];
  let total = 0;
  for (const c of chunks) total += c.length;
  const joined = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    joined.set(c, pos);
    pos += c.length;
  }
  return joined;
}

export function parseOggMetadata(bytes: Uint8Array): ParsedAudioMetadata | null {
  if (bytes.length < 32) return null;
  if (bytes[0] !== 0x4f || bytes[1] !== 0x67 || bytes[2] !== 0x67 || bytes[3] !== 0x53) {
    return null;
  }

  const tags: ParsedAudioTags = {};
  const coverState: CoverCandidateState = { pictureType: -1 };
  let sampleRateHz: number | undefined;
  let channels: number | undefined;
  let isOpus = false;
  let preSkip = 0;
  let parsedCommentPacket = false;

  const inspectOggPacket = (packet: Uint8Array) => {
    // Vorbis ID header: 0x01 + 'vorbis'
    if (
      packet.length >= 16 &&
      packet[0] === 0x01 &&
      packet[1] === 0x76 &&
      packet[2] === 0x6f &&
      packet[3] === 0x72 &&
      packet[4] === 0x62 &&
      packet[5] === 0x69 &&
      packet[6] === 0x73
    ) {
      const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      channels = packet[11];
      sampleRateHz = view.getUint32(12, true);
      return;
    }

    // OpusHead
    if (packet.length >= 16 && decodeLatin1(packet.subarray(0, 8)) === 'OpusHead') {
      const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      isOpus = true;
      channels = packet[9];
      preSkip = view.getUint16(10, true);
      sampleRateHz = 48000;
      return;
    }

    // Vorbis comment packet: 0x03 + 'vorbis'
    if (
      packet.length >= 15 &&
      packet[0] === 0x03 &&
      packet[1] === 0x76 &&
      packet[2] === 0x6f &&
      packet[3] === 0x72 &&
      packet[4] === 0x62 &&
      packet[5] === 0x69 &&
      packet[6] === 0x73
    ) {
      parseVorbisCommentPacket(packet, 7, packet.length, tags, coverState);
      parsedCommentPacket = true;
      return;
    }

    // OpusTags packet (supports arbitrarily large multi-page METADATA_BLOCK_PICTURE + LYRICS)
    if (packet.length >= 16 && decodeLatin1(packet.subarray(0, 8)) === 'OpusTags') {
      isOpus = true;
      parseVorbisCommentPacket(packet, 8, packet.length, tags, coverState);
      parsedCommentPacket = true;
    }
  };

  let offset = 0;
  let packetChunks: Uint8Array[] = [];

  // Scan up to 256 Ogg pages (~16 MB) to assemble complete multi-page OpusTags/Vorbis comment packets
  for (let page = 0; page < 256 && offset + 27 <= bytes.length; page++) {
    if (
      bytes[offset] !== 0x4f ||
      bytes[offset + 1] !== 0x67 ||
      bytes[offset + 2] !== 0x67 ||
      bytes[offset + 3] !== 0x53
    ) {
      break;
    }

    const headerType = bytes[offset + 5];
    const segCount = bytes[offset + 26];
    if (offset + 27 + segCount > bytes.length) break;

    let payloadOffset = offset + 27 + segCount;
    let totalPayloadSize = 0;
    for (let s = 0; s < segCount; s++) {
      totalPayloadSize += bytes[offset + 27 + s];
    }
    const pageEnd = payloadOffset + totalPayloadSize;
    if (pageEnd > bytes.length) break;

    if ((headerType & 0x01) === 0 && packetChunks.length > 0) {
      inspectOggPacket(concatUint8Chunks(packetChunks));
      packetChunks = [];
    }

    let cursor = payloadOffset;
    let sliceStart = cursor;
    for (let s = 0; s < segCount; s++) {
      const segLen = bytes[offset + 27 + s];
      cursor += segLen;
      if (segLen < 255) {
        packetChunks.push(bytes.subarray(sliceStart, cursor));
        inspectOggPacket(concatUint8Chunks(packetChunks));
        packetChunks = [];
        sliceStart = cursor;
      }
    }
    if (sliceStart < cursor) {
      packetChunks.push(bytes.subarray(sliceStart, cursor));
    }

    offset = pageEnd;
    if (parsedCommentPacket && packetChunks.length === 0) {
      break;
    }
  }

  // Fallback flush if the stream truncated right at the end of a header page
  if (!parsedCommentPacket && packetChunks.length > 0) {
    inspectOggPacket(concatUint8Chunks(packetChunks));
  }

  // Estimate duration from trailing Ogg page granule position when whole/tail bytes are available
  let durationSec: number | undefined;
  const tailScanStart = Math.max(0, bytes.length - 65536);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let pos = bytes.length - 27; pos >= tailScanStart; pos--) {
    if (
      bytes[pos] === 0x4f &&
      bytes[pos + 1] === 0x67 &&
      bytes[pos + 2] === 0x67 &&
      bytes[pos + 3] === 0x53 &&
      bytes[pos + 4] === 0x00
    ) {
      const lo = view.getUint32(pos + 6, true);
      const hi = view.getUint32(pos + 10, true);
      if (hi !== 0xffffffff || lo !== 0xffffffff) {
        const granule = hi * 4294967296 + lo;
        const rate = isOpus ? 48000 : sampleRateHz;
        if (rate && rate > 0 && granule > preSkip) {
          durationSec = Math.max(1, Math.round((granule - preSkip) / rate));
          break;
        }
      }
    }
  }

  return {
    format: isOpus ? 'OPUS' : 'OGG',
    sampleRateHz,
    channels,
    durationSec,
    tags,
    cover: coverState.cover,
  };
}

export function parseMp4Metadata(bytes: Uint8Array): ParsedAudioMetadata | null {
  if (bytes.length < 16) return null;
  const ftyp = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  if (ftyp !== 'ftyp') return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tags: ParsedAudioTags = {};
  const coverState: CoverCandidateState = { pictureType: -1 };
  let durationSec: number | undefined;

  const readAtomHeader = (pos: number, limit: number) => {
    if (pos + 8 > limit) return null;
    const size32 = view.getUint32(pos, false);
    const type = decodeLatin1(bytes.subarray(pos + 4, pos + 8));
    if (size32 === 1) {
      if (pos + 16 > limit) return null;
      const hi = view.getUint32(pos + 8, false);
      const lo = view.getUint32(pos + 12, false);
      const size64 = hi * 4294967296 + lo;
      if (size64 < 16) return null;
      const end = Math.min(limit, pos + size64);
      return { type, payloadStart: pos + 16, end };
    }
    if (size32 === 0) {
      return { type, payloadStart: pos + 8, end: limit };
    }
    if (size32 < 8) return null;
    const end = Math.min(limit, pos + size32);
    return { type, payloadStart: pos + 8, end };
  };

  const scanIlst = (start: number, limit: number) => {
    let cursor = start;
    while (cursor + 8 <= limit) {
      const atom = readAtomHeader(cursor, limit);
      if (!atom) break;

      let freeformName = '';
      let inner = atom.payloadStart;
      while (inner + 8 <= atom.end) {
        const sub = readAtomHeader(inner, atom.end);
        if (!sub) break;

        if (atom.type === '----' && sub.type === 'name' && sub.payloadStart + 4 <= sub.end) {
          freeformName = stripNullsAndTrim(decodeUtf8(bytes.subarray(sub.payloadStart + 4, sub.end))).toUpperCase();
        } else if (sub.type === 'data' && sub.payloadStart + 8 <= sub.end) {
          const dataType = view.getUint32(sub.payloadStart, false);
          const valueBytes = bytes.subarray(sub.payloadStart + 8, sub.end);
          if (atom.type === 'covr') {
            const declaredMime =
              dataType === 13 ? 'image/jpeg' : dataType === 14 ? 'image/png' : undefined;
            const imgCopy = valueBytes.slice();
            const mimeType = normalizeImageMime(declaredMime, imgCopy);
            if (mimeType) {
              considerCoverCandidate(coverState, { data: imgCopy, mimeType }, 3);
            }
          } else if (dataType === 1) {
            const text = stripNullsAndTrim(decodeUtf8(valueBytes));
            if (text) {
              if (atom.type === '©nam' && !tags.title) tags.title = text;
              else if ((atom.type === '©ART' || atom.type === 'aART') && !tags.artist) tags.artist = text;
              else if (atom.type === '©alb' && !tags.album) tags.album = text;
              else if (atom.type === '©gen' && !tags.genre) tags.genre = parseGenreValue(text);
              else if (atom.type === '©day' && !tags.year) tags.year = parseYearValue(text);
              else if (atom.type === '©lyr') assignLyricsTag(tags, text);
              else if (atom.type === '----' && freeformName && isVorbisLyricsKey(freeformName)) {
                assignLyricsTag(tags, text);
              }
            }
          } else if (atom.type === 'trkn' && valueBytes.length >= 4 && !tags.trackNumber) {
            const trk = view.getUint16(sub.payloadStart + 10, false);
            if (trk > 0) tags.trackNumber = trk;
          } else if (atom.type === 'gnre' && valueBytes.length >= 2 && !tags.genre) {
            const idx = view.getUint16(sub.payloadStart + 8, false) - 1;
            if (idx >= 0 && idx < ID3V1_GENRES.length) tags.genre = ID3V1_GENRES[idx];
          }
        }
        inner = sub.end;
      }
      cursor = atom.end;
    }
  };

  const walkContainer = (start: number, limit: number, depth = 0) => {
    if (depth > 5) return;
    let cursor = start;
    while (cursor + 8 <= limit) {
      const atom = readAtomHeader(cursor, limit);
      if (!atom) break;
      if (atom.type === 'mvhd' && atom.payloadStart + 20 <= atom.end) {
        const version = bytes[atom.payloadStart];
        if (version === 0 && atom.payloadStart + 20 <= atom.end) {
          const timescale = view.getUint32(atom.payloadStart + 12, false);
          const duration = view.getUint32(atom.payloadStart + 16, false);
          if (timescale > 0 && duration > 0) {
            durationSec = Math.max(1, Math.round(duration / timescale));
          }
        } else if (version === 1 && atom.payloadStart + 32 <= atom.end) {
          const timescale = view.getUint32(atom.payloadStart + 20, false);
          const hi = view.getUint32(atom.payloadStart + 24, false);
          const lo = view.getUint32(atom.payloadStart + 28, false);
          const duration = hi * 4294967296 + lo;
          if (timescale > 0 && duration > 0) {
            durationSec = Math.max(1, Math.round(duration / timescale));
          }
        }
      } else if (atom.type === 'moov' || atom.type === 'udta') {
        walkContainer(atom.payloadStart, atom.end, depth + 1);
      } else if (atom.type === 'meta' && atom.payloadStart + 4 <= atom.end) {
        walkContainer(atom.payloadStart + 4, atom.end, depth + 1);
      } else if (atom.type === 'ilst') {
        scanIlst(atom.payloadStart, atom.end);
      }
      cursor = atom.end;
    }
  };

  walkContainer(0, bytes.length);

  return {
    format: 'AAC',
    durationSec,
    tags,
    cover: coverState.cover,
  };
}

export function parseAudioFileBytes(
  bytes: Uint8Array,
  fileName: string,
  mimeType?: string,
  totalFileBytes?: number
): ParsedAudioMetadata {
  const flac = parseFlacMetadata(bytes);
  if (flac) return flac;

  const wav = parseWavMetadata(bytes);
  if (wav) return wav;

  const ogg = parseOggMetadata(bytes);
  if (ogg) return ogg;

  const mp4 = parseMp4Metadata(bytes);
  if (mp4) return mp4;

  const detected = detectAudioFormat(fileName, mimeType);
  if (
    detected === 'MP3' ||
    (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)
  ) {
    const mp3 = parseMp3Metadata(bytes, totalFileBytes);
    if (mp3) return mp3;
  }

  return {
    format: detected,
    tags: {},
  };
}
