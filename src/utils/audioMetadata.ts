export interface ParsedAudioTags {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  bpm?: number;
  musicalKey?: string;
  trackNumber?: number;
  year?: number;
  lyrics?: string;
}

export interface ParsedAudioMetadata {
  format: string;
  sampleRateHz?: number;
  channels?: number;
  bitDepth?: number;
  totalSamples?: number;
  durationSec?: number;
  tags: ParsedAudioTags;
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

function parseBpmValue(raw: string): number | undefined {
  const num = Number.parseFloat(raw.replace(',', '.'));
  if (Number.isFinite(num) && num >= 30 && num <= 260) {
    return Math.round(num);
  }
  return undefined;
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

function applyVorbisCommentEntry(entry: string, tags: ParsedAudioTags): void {
  const eqIdx = entry.indexOf('=');
  if (eqIdx <= 0) return;
  const key = entry.slice(0, eqIdx).trim().toUpperCase();
  const val = entry.slice(eqIdx + 1).trim();
  if (!val) return;

  if (key === 'TITLE' && !tags.title) tags.title = val;
  else if ((key === 'ARTIST' || key === 'ALBUMARTIST') && !tags.artist) tags.artist = val;
  else if (key === 'ALBUM' && !tags.album) tags.album = val;
  else if (key === 'GENRE' && !tags.genre) tags.genre = parseGenreValue(val);
  else if ((key === 'BPM' || key === 'TEMPO') && !tags.bpm) tags.bpm = parseBpmValue(val);
  else if ((key === 'INITIALKEY' || key === 'KEY') && !tags.musicalKey) tags.musicalKey = val;
  else if ((key === 'TRACKNUMBER' || key === 'TRACK') && !tags.trackNumber) {
    tags.trackNumber = parseTrackNumberValue(val);
  } else if ((key === 'DATE' || key === 'YEAR') && !tags.year) {
    tags.year = parseYearValue(val);
  } else if (
    (key === 'LYRICS' || key === 'UNSYNCEDLYRICS' || key === 'SYNCEDLYRICS') &&
    !tags.lyrics
  ) {
    tags.lyrics = val.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  }
}

function parseVorbisCommentPacket(bytes: Uint8Array, startOffset: number, endOffset: number, tags: ParsedAudioTags): void {
  if (startOffset + 8 > endOffset) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = startOffset;
  const vendorLen = view.getUint32(cursor, true);
  cursor += 4 + vendorLen;
  if (cursor + 4 > endOffset) return;
  const commentCount = Math.min(view.getUint32(cursor, true), 512);
  cursor += 4;
  for (let i = 0; i < commentCount && cursor + 4 <= endOffset; i++) {
    const commentLen = view.getUint32(cursor, true);
    cursor += 4;
    if (cursor + commentLen > endOffset) break;
    const entry = decodeUtf8(bytes.subarray(cursor, cursor + commentLen));
    cursor += commentLen;
    applyVorbisCommentEntry(entry, tags);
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
  if (mime.includes('flac')) return 'FLAC';
  if (mime.includes('wav')) return 'WAV';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'MP3';
  if (mime.includes('ogg') || mime.includes('opus')) return 'OGG';
  if (mime.includes('aac') || mime.includes('mp4') || mime.includes('m4a')) return 'AAC';

  const clean = fileNameOrUrl.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.flac')) return 'FLAC';
  if (clean.endsWith('.wav')) return 'WAV';
  if (clean.endsWith('.mp3')) return 'MP3';
  if (clean.endsWith('.ogg') || clean.endsWith('.opus')) return 'OGG';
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
      parseVorbisCommentPacket(bytes, payloadStart, payloadEnd, tags);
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
            else if (subId === 'IBPM' && !tags.bpm) tags.bpm = parseBpmValue(val);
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

function decodeId3TextPayload(payload: Uint8Array): string {
  if (payload.length === 0) return '';
  const encoding = payload[0];
  const raw = payload.subarray(1);
  if (encoding === 0) return stripNullsAndTrim(decodeLatin1(raw));
  if (encoding === 1) return stripNullsAndTrim(decodeUtf16(raw, true));
  if (encoding === 2) return stripNullsAndTrim(decodeUtf16(raw, false));
  if (encoding === 3) return stripNullsAndTrim(decodeUtf8(raw));
  return stripNullsAndTrim(decodeUtf8(payload));
}

function decodeUsltPayload(payload: Uint8Array): string {
  if (payload.length < 5) return '';
  const encoding = payload[0];
  // bytes 1..3 are ISO-639-2 language code
  let cursor = 4;
  if (encoding === 1 || encoding === 2) {
    while (cursor + 1 < payload.length) {
      if (payload[cursor] === 0 && payload[cursor + 1] === 0) {
        cursor += 2;
        break;
      }
      cursor += 2;
    }
    return stripNullsAndTrim(decodeUtf16(payload.subarray(cursor), encoding === 1))
      .replace(/\r\n?/g, '\n')
      .trim();
  }
  while (cursor < payload.length && payload[cursor] !== 0) {
    cursor += 1;
  }
  if (cursor < payload.length && payload[cursor] === 0) {
    cursor += 1;
  }
  const textBytes = payload.subarray(cursor);
  const decoded = encoding === 0 ? decodeLatin1(textBytes) : decodeUtf8(textBytes);
  return stripNullsAndTrim(decoded).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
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
  let audioDataStart = 0;

  if (hasId3v2) {
    const versionMajor = bytes[3];
    const flags = bytes[5];
    const tagSize = parseSynchsafeUint32(bytes, 6);
    const tagEnd = Math.min(bytes.length, 10 + tagSize);
    audioDataStart = 10 + tagSize;

    let offset = 10;
    if ((flags & 0x40) !== 0 && offset + 4 <= tagEnd) {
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

        const payload = bytes.subarray(payloadStart, payloadEnd);
        if (frameId === 'TT2' && !tags.title) tags.title = decodeId3TextPayload(payload);
        else if (frameId === 'TP1' && !tags.artist) tags.artist = decodeId3TextPayload(payload);
        else if (frameId === 'TAL' && !tags.album) tags.album = decodeId3TextPayload(payload);
        else if (frameId === 'TCO' && !tags.genre) tags.genre = parseGenreValue(decodeId3TextPayload(payload));
        else if (frameId === 'TBP' && !tags.bpm) tags.bpm = parseBpmValue(decodeId3TextPayload(payload));
        else if (frameId === 'TYE' && !tags.year) tags.year = parseYearValue(decodeId3TextPayload(payload));
        else if (frameId === 'ULT' && !tags.lyrics) tags.lyrics = decodeUsltPayload(payload);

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

        const payloadStart = offset + 10;
        // Handle non-conformant v2.4 encoders that wrote raw uint32 frame size
        if (
          versionMajor === 4 &&
          bytes[offset + 4] < 0x80 &&
          (bytes[offset + 5] >= 0x80 || bytes[offset + 6] >= 0x80 || bytes[offset + 7] >= 0x80)
        ) {
          frameSize = view.getUint32(offset + 4, false);
        }

        const payloadEnd = payloadStart + frameSize;
        if (frameSize <= 0 || payloadEnd > tagEnd) break;

        const payload = bytes.subarray(payloadStart, payloadEnd);
        if (frameId === 'TIT2' && !tags.title) tags.title = decodeId3TextPayload(payload);
        else if ((frameId === 'TPE1' || frameId === 'TPE2') && !tags.artist) {
          tags.artist = decodeId3TextPayload(payload);
        } else if (frameId === 'TALB' && !tags.album) tags.album = decodeId3TextPayload(payload);
        else if (frameId === 'TCON' && !tags.genre) {
          tags.genre = parseGenreValue(decodeId3TextPayload(payload));
        } else if (frameId === 'TBPM' && !tags.bpm) {
          tags.bpm = parseBpmValue(decodeId3TextPayload(payload));
        } else if (frameId === 'TKEY' && !tags.musicalKey) {
          tags.musicalKey = decodeId3TextPayload(payload);
        } else if (frameId === 'TRCK' && !tags.trackNumber) {
          tags.trackNumber = parseTrackNumberValue(decodeId3TextPayload(payload));
        } else if ((frameId === 'TDRC' || frameId === 'TYER') && !tags.year) {
          tags.year = parseYearValue(decodeId3TextPayload(payload));
        } else if (frameId === 'USLT' && !tags.lyrics) {
          const decodedLyrics = decodeUsltPayload(payload);
          if (decodedLyrics) tags.lyrics = decodedLyrics;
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

  if (!hasId3v2 && !sampleRateHz && Object.keys(tags).length === 0) {
    return null;
  }

  return {
    format: 'MP3',
    sampleRateHz,
    channels,
    durationSec,
    tags,
  };
}

export function parseOggMetadata(bytes: Uint8Array): ParsedAudioMetadata | null {
  if (bytes.length < 32) return null;
  if (bytes[0] !== 0x4f || bytes[1] !== 0x67 || bytes[2] !== 0x67 || bytes[3] !== 0x53) {
    return null;
  }

  const tags: ParsedAudioTags = {};
  let sampleRateHz: number | undefined;
  let channels: number | undefined;
  let offset = 0;

  for (let page = 0; page < 8 && offset + 27 <= bytes.length; page++) {
    if (
      bytes[offset] !== 0x4f ||
      bytes[offset + 1] !== 0x67 ||
      bytes[offset + 2] !== 0x67 ||
      bytes[offset + 3] !== 0x53
    ) {
      break;
    }
    const segCount = bytes[offset + 26];
    if (offset + 27 + segCount > bytes.length) break;

    let payloadSize = 0;
    for (let s = 0; s < segCount; s++) {
      payloadSize += bytes[offset + 27 + s];
    }

    const payloadStart = offset + 27 + segCount;
    const payloadEnd = Math.min(bytes.length, payloadStart + payloadSize);

    // Vorbis ID header: 0x01 + 'vorbis'
    if (
      payloadStart + 16 <= payloadEnd &&
      bytes[payloadStart] === 0x01 &&
      bytes[payloadStart + 1] === 0x76 &&
      bytes[payloadStart + 2] === 0x6f &&
      bytes[payloadStart + 3] === 0x72 &&
      bytes[payloadStart + 4] === 0x62 &&
      bytes[payloadStart + 5] === 0x69 &&
      bytes[payloadStart + 6] === 0x73
    ) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      channels = bytes[payloadStart + 11];
      sampleRateHz = view.getUint32(payloadStart + 12, true);
    }

    // OpusHead
    if (
      payloadStart + 16 <= payloadEnd &&
      decodeLatin1(bytes.subarray(payloadStart, payloadStart + 8)) === 'OpusHead'
    ) {
      channels = bytes[payloadStart + 9];
      sampleRateHz = 48000;
    }

    // Vorbis comment packet: 0x03 + 'vorbis'
    if (
      payloadStart + 15 <= payloadEnd &&
      bytes[payloadStart] === 0x03 &&
      bytes[payloadStart + 1] === 0x76 &&
      bytes[payloadStart + 2] === 0x6f &&
      bytes[payloadStart + 3] === 0x72 &&
      bytes[payloadStart + 4] === 0x62 &&
      bytes[payloadStart + 5] === 0x69 &&
      bytes[payloadStart + 6] === 0x73
    ) {
      parseVorbisCommentPacket(bytes, payloadStart + 7, payloadEnd, tags);
    }

    // OpusTags packet: 'OpusTags'
    if (
      payloadStart + 16 <= payloadEnd &&
      decodeLatin1(bytes.subarray(payloadStart, payloadStart + 8)) === 'OpusTags'
    ) {
      parseVorbisCommentPacket(bytes, payloadStart + 8, payloadEnd, tags);
    }

    offset = payloadEnd;
  }

  return {
    format: 'OGG',
    sampleRateHz,
    channels,
    tags,
  };
}

export function parseMp4Metadata(bytes: Uint8Array): ParsedAudioMetadata | null {
  if (bytes.length < 16) return null;
  const ftyp = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  if (ftyp !== 'ftyp') return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tags: ParsedAudioTags = {};
  let durationSec: number | undefined;

  const readAtomHeader = (pos: number, limit: number) => {
    if (pos + 8 > limit) return null;
    const size = view.getUint32(pos, false);
    const type = decodeLatin1(bytes.subarray(pos + 4, pos + 8));
    if (size < 8) return null;
    const end = Math.min(limit, pos + size);
    return { type, payloadStart: pos + 8, end };
  };

  const scanIlst = (start: number, limit: number) => {
    let cursor = start;
    while (cursor + 8 <= limit) {
      const atom = readAtomHeader(cursor, limit);
      if (!atom) break;
      let inner = atom.payloadStart;
      while (inner + 8 <= atom.end) {
        const sub = readAtomHeader(inner, atom.end);
        if (!sub) break;
        if (sub.type === 'data' && sub.payloadStart + 8 <= sub.end) {
          const dataType = view.getUint32(sub.payloadStart, false);
          const valueBytes = bytes.subarray(sub.payloadStart + 8, sub.end);
          if (dataType === 1) {
            const text = stripNullsAndTrim(decodeUtf8(valueBytes));
            if (text) {
              if (atom.type === '©nam' && !tags.title) tags.title = text;
              else if ((atom.type === '©ART' || atom.type === 'aART') && !tags.artist) tags.artist = text;
              else if (atom.type === '©alb' && !tags.album) tags.album = text;
              else if (atom.type === '©gen' && !tags.genre) tags.genre = parseGenreValue(text);
              else if (atom.type === '©day' && !tags.year) tags.year = parseYearValue(text);
              else if (atom.type === '©lyr' && !tags.lyrics) tags.lyrics = text.replace(/\r\n?/g, '\n');
            }
          } else if (atom.type === 'tmpo' && valueBytes.length >= 2 && !tags.bpm) {
            tags.bpm = parseBpmValue(String(view.getUint16(sub.payloadStart + 8, false)));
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
  if (detected === 'MP3' || (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)) {
    const mp3 = parseMp3Metadata(bytes, totalFileBytes);
    if (mp3) return mp3;
  }

  return {
    format: detected,
    tags: {},
  };
}
