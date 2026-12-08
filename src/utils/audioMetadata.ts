export interface ParsedAudioTags {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  bpm?: number;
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

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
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
  // Must start with 'fLaC'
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

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  while (offset + 4 <= bytes.length) {
    const header = bytes[offset];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
    const payloadStart = offset + 4;
    const payloadEnd = payloadStart + blockLen;

    if (payloadEnd > bytes.length) break;

    if (blockType === 0 && blockLen >= 34) {
      // STREAMINFO bytes 10..17 hold sampleRate (20b), channels-1 (3b), bitsPerSample-1 (5b), totalSamples (36b)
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
      // VORBIS_COMMENT (little-endian lengths)
      let cursor = payloadStart;
      const vendorLen = view.getUint32(cursor, true);
      cursor += 4 + vendorLen;
      if (cursor + 4 <= payloadEnd) {
        const commentCount = Math.min(view.getUint32(cursor, true), 256);
        cursor += 4;
        for (let i = 0; i < commentCount && cursor + 4 <= payloadEnd; i++) {
          const commentLen = view.getUint32(cursor, true);
          cursor += 4;
          if (cursor + commentLen > payloadEnd) break;
          const entry = decodeUtf8(bytes.subarray(cursor, cursor + commentLen));
          cursor += commentLen;
          const eqIdx = entry.indexOf('=');
          if (eqIdx > 0) {
            const key = entry.slice(0, eqIdx).trim().toUpperCase();
            const val = entry.slice(eqIdx + 1).trim();
            if (!val) continue;
            if (key === 'TITLE' && !tags.title) tags.title = val;
            else if (key === 'ARTIST' && !tags.artist) tags.artist = val;
            else if (key === 'ALBUM' && !tags.album) tags.album = val;
            else if (key === 'GENRE' && !tags.genre) tags.genre = val;
            else if (key === 'BPM' && !tags.bpm) {
              const parsedBpm = Number.parseInt(val, 10);
              if (Number.isFinite(parsedBpm) && parsedBpm >= 40 && parsedBpm <= 240) {
                tags.bpm = parsedBpm;
              }
            }
          }
        }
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
    } else if (id === 'data') {
      dataBytes = size;
      break;
    }

    const paddedSize = size + (size % 2);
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
    tags: {},
  };
}

export function parseAudioFileBytes(
  bytes: Uint8Array,
  fileName: string,
  mimeType?: string
): ParsedAudioMetadata {
  const flac = parseFlacMetadata(bytes);
  if (flac) return flac;
  const wav = parseWavMetadata(bytes);
  if (wav) return wav;
  return {
    format: detectAudioFormat(fileName, mimeType),
    tags: {},
  };
}
