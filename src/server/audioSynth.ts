import fs from 'node:fs';
import path from 'node:path';
import type { ParsedAudioTags } from '../utils/audioMetadata';

export interface SynthTrackSpec {
  filename: string;
  bpm: number;
  baseFreq: number;
  chordIntervals: number[];
  style: 'ambient' | 'electronic' | 'acoustic' | 'indie';
  durationSec?: number;
  format?: 'wav' | 'flac';
  sampleRateHz?: number;
  tags?: ParsedAudioTags;
}

function writeWavFile(filePath: string, sampleRate: number, samples: Float32Array): void {
  const numSamples = samples.length;
  const dataByteLength = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataByteLength);

  // RIFF header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8);

  // fmt chunk
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // ByteRate
  buffer.writeUInt16LE(2, 32); // BlockAlign
  buffer.writeUInt16LE(16, 34); // BitsPerSample

  // data chunk
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataByteLength, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-0.98, Math.min(0.98, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  fs.writeFileSync(filePath, buffer);
}

function flacCrc8(data: Uint8Array, start: number, end: number): number {
  let crc = 0;
  for (let i = start; i < end; i++) {
    crc ^= data[i];
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x80) !== 0) {
        crc = ((crc << 1) ^ 0x07) & 0xff;
      } else {
        crc = (crc << 1) & 0xff;
      }
    }
  }
  return crc;
}

function flacCrc16(data: Uint8Array, start: number, end: number): number {
  let crc = 0;
  for (let i = start; i < end; i++) {
    crc ^= data[i] << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x8005) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc;
}

function encodeFlacUtf8Number(value: number): number[] {
  if (value < 0x80) return [value];
  if (value < 0x800) return [0xc0 | (value >> 6), 0x80 | (value & 0x3f)];
  if (value < 0x10000) {
    return [0xe0 | (value >> 12), 0x80 | ((value >> 6) & 0x3f), 0x80 | (value & 0x3f)];
  }
  return [
    0xf0 | (value >> 18),
    0x80 | ((value >> 12) & 0x3f),
    0x80 | ((value >> 6) & 0x3f),
    0x80 | (value & 0x3f),
  ];
}

function getFlacSampleRateCode(sampleRateHz: number): number {
  switch (sampleRateHz) {
    case 8000:
      return 0x4;
    case 16000:
      return 0x5;
    case 22050:
      return 0x6;
    case 24000:
      return 0x7;
    case 32000:
      return 0x8;
    case 44100:
      return 0x9;
    case 48000:
      return 0xa;
    case 96000:
      return 0xb;
    default:
      return 0x0;
  }
}

function buildVorbisCommentPayload(tags?: ParsedAudioTags): Uint8Array | null {
  if (!tags) return null;
  const entries: string[] = [];
  if (tags.title) entries.push(`TITLE=${tags.title}`);
  if (tags.artist) entries.push(`ARTIST=${tags.artist}`);
  if (tags.album) entries.push(`ALBUM=${tags.album}`);
  if (tags.genre) entries.push(`GENRE=${tags.genre}`);
  if (typeof tags.bpm === 'number' && Number.isFinite(tags.bpm)) {
    entries.push(`BPM=${Math.round(tags.bpm)}`);
  }
  if (tags.musicalKey) entries.push(`INITIALKEY=${tags.musicalKey}`);
  if (typeof tags.trackNumber === 'number' && Number.isFinite(tags.trackNumber)) {
    entries.push(`TRACKNUMBER=${Math.round(tags.trackNumber)}`);
  }
  if (typeof tags.year === 'number' && Number.isFinite(tags.year)) {
    entries.push(`DATE=${Math.round(tags.year)}`);
  }
  if (tags.lyrics) entries.push(`LYRICS=${tags.lyrics}`);
  if (entries.length === 0) return null;

  const encoder = new TextEncoder();
  const vendorBytes = encoder.encode('pizzaschleppa-studio-flac');
  const encodedComments = entries.map((e) => encoder.encode(e));
  const payloadSize =
    4 +
    vendorBytes.length +
    4 +
    encodedComments.reduce((sum, c) => sum + 4 + c.length, 0);

  const buf = Buffer.alloc(payloadSize);
  let cursor = 0;
  buf.writeUInt32LE(vendorBytes.length, cursor);
  cursor += 4;
  Buffer.from(vendorBytes).copy(buf, cursor);
  cursor += vendorBytes.length;

  buf.writeUInt32LE(encodedComments.length, cursor);
  cursor += 4;
  for (const comment of encodedComments) {
    buf.writeUInt32LE(comment.length, cursor);
    cursor += 4;
    Buffer.from(comment).copy(buf, cursor);
    cursor += comment.length;
  }
  return buf;
}

/**
 * Encodes 16-bit mono PCM samples into a valid RFC 9639 lossless FLAC byte stream
 * using verbatim subframes, CRC-8 frame headers, CRC-16 footers, and optional Vorbis comments.
 */
export function encodeFlacFromInt16Mono(
  int16Samples: Int16Array,
  sampleRateHz = 44100,
  tags?: ParsedAudioTags
): Uint8Array {
  const sampleRateCode = getFlacSampleRateCode(sampleRateHz);
  if (sampleRateCode === 0) {
    throw new Error(`Unsupported FLAC sample rate: ${sampleRateHz}`);
  }

  const blockSize = 4096;
  const totalSamples = int16Samples.length;
  const frames: Uint8Array[] = [];

  let minBlockSize = totalSamples > 0 ? Math.min(blockSize, totalSamples) : blockSize;
  let maxBlockSize = 0;
  let minFrameSize = 0xffffff;
  let maxFrameSize = 0;

  let offset = 0;
  let frameIndex = 0;
  while (offset < totalSamples) {
    const len = Math.min(blockSize, totalSamples - offset);
    if (len < minBlockSize) minBlockSize = len;
    if (len > maxBlockSize) maxBlockSize = len;

    const useFixedCode = len === 4096;
    const blockSizeCode = useFixedCode ? 0xc : 0x7;
    const frameNumberBytes = encodeFlacUtf8Number(frameIndex);
    const headerLen = 4 + frameNumberBytes.length + (useFixedCode ? 0 : 2) + 1;
    const frameLen = headerLen + 1 + len * 2 + 2;

    if (frameLen < minFrameSize) minFrameSize = frameLen;
    if (frameLen > maxFrameSize) maxFrameSize = frameLen;

    const frame = new Uint8Array(frameLen);
    let cursor = 0;

    // Frame header: sync (14b) + reserved (1b=0) + blocking (1b=0 fixed/frame-indexed)
    frame[cursor++] = 0xff;
    frame[cursor++] = 0xf8;
    frame[cursor++] = (blockSizeCode << 4) | sampleRateCode;
    // Mono (0b0000), 16-bit (0b100 << 1 = 0x08)
    frame[cursor++] = 0x08;

    for (const b of frameNumberBytes) {
      frame[cursor++] = b;
    }

    if (!useFixedCode) {
      const val = len - 1;
      frame[cursor++] = (val >> 8) & 0xff;
      frame[cursor++] = val & 0xff;
    }

    frame[cursor] = flacCrc8(frame, 0, cursor);
    cursor++;

    // Subframe header: 0 wasted bits, verbatim type (0b000001 << 1 = 0x02)
    frame[cursor++] = 0x02;

    for (let i = 0; i < len; i++) {
      const sample = int16Samples[offset + i];
      frame[cursor++] = (sample >> 8) & 0xff;
      frame[cursor++] = sample & 0xff;
    }

    const crc16 = flacCrc16(frame, 0, cursor);
    frame[cursor++] = (crc16 >> 8) & 0xff;
    frame[cursor++] = crc16 & 0xff;

    frames.push(frame);
    offset += len;
    frameIndex++;
  }

  if (frames.length === 0) {
    minFrameSize = 0;
    maxFrameSize = 0;
    maxBlockSize = blockSize;
  }

  const vorbisPayload = buildVorbisCommentPayload(tags);
  const streamInfoBuf = Buffer.alloc(38);
  // Metadata block header: STREAMINFO (type 0, length 34)
  streamInfoBuf[0] = vorbisPayload ? 0x00 : 0x80;
  streamInfoBuf[1] = 0x00;
  streamInfoBuf[2] = 0x00;
  streamInfoBuf[3] = 34;

  // Payload starts at offset 4
  streamInfoBuf.writeUInt16BE(Math.max(16, minBlockSize), 4);
  streamInfoBuf.writeUInt16BE(Math.max(16, maxBlockSize), 6);
  streamInfoBuf.writeUIntBE(minFrameSize, 8, 3);
  streamInfoBuf.writeUIntBE(maxFrameSize, 11, 3);

  // Bytes 14..21: 20-bit sampleRate | 3-bit (channels-1=0) | 5-bit (bps-1=15) | 36-bit totalSamples
  const sr = sampleRateHz;
  const bpsMinus1 = 15; // 16-bit
  const totalHigh = Math.floor(totalSamples / 4294967296) & 0x0f;
  const totalLow = totalSamples >>> 0;

  streamInfoBuf[14] = (sr >> 12) & 0xff;
  streamInfoBuf[15] = (sr >> 4) & 0xff;
  streamInfoBuf[16] = ((sr & 0x0f) << 4) | (0 << 1) | ((bpsMinus1 >> 4) & 0x01);
  streamInfoBuf[17] = ((bpsMinus1 & 0x0f) << 4) | totalHigh;
  streamInfoBuf.writeUInt32BE(totalLow, 18);
  // Bytes 22..37 remain 0 (unknown MD5, allowed by RFC 9639)

  const parts: Uint8Array[] = [Buffer.from('fLaC', 'ascii'), streamInfoBuf];

  if (vorbisPayload) {
    const vorbisHeader = Buffer.alloc(4);
    vorbisHeader[0] = 0x84; // isLast=1, type=4 (VORBIS_COMMENT)
    vorbisHeader.writeUIntBE(vorbisPayload.length, 1, 3);
    parts.push(vorbisHeader, vorbisPayload);
  }

  parts.push(...frames);
  return Buffer.concat(parts);
}

function writeFlacFile(
  filePath: string,
  sampleRate: number,
  samples: Float32Array,
  tags?: ParsedAudioTags
): void {
  const int16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-0.98, Math.min(0.98, samples[i]));
    int16[i] = Math.round(clamped * 32767);
  }
  const encoded = encodeFlacFromInt16Mono(int16, sampleRate, tags);
  fs.writeFileSync(filePath, encoded);
}

export function ensureSynthesizedTrack(uploadsDir: string, spec: SynthTrackSpec): string {
  const targetPath = path.join(uploadsDir, spec.filename);
  if (fs.existsSync(targetPath)) {
    return `/media/${spec.filename}`;
  }

  const isFlac = spec.format === 'flac' || spec.filename.toLowerCase().endsWith('.flac');
  const sampleRate = spec.sampleRateHz ?? (isFlac ? 44100 : 22050);
  const durationSec = spec.durationSec ?? 24;
  const totalSamples = sampleRate * durationSec;
  const samples = new Float32Array(totalSamples);

  const beatDuration = 60 / spec.bpm;
  const chordRoots = [1, 1.12246, 0.8909, 1.25992]; // subtle 4-bar harmonic progression

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const barPos = Math.floor(t / (beatDuration * 4)) % chordRoots.length;
    const rootMult = chordRoots[barPos];
    const beatPhase = (t % beatDuration) / beatDuration;
    const eighthPhase = (t % (beatDuration / 2)) / (beatDuration / 2);

    // Master fade in / fade out
    let masterEnv = 1;
    if (t < 0.8) masterEnv = t / 0.8;
    else if (t > durationSec - 1.5) masterEnv = Math.max(0, (durationSec - t) / 1.5);

    let signal = 0;

    // Warm pad chord tones
    for (let c = 0; c < spec.chordIntervals.length; c++) {
      const freq = spec.baseFreq * rootMult * spec.chordIntervals[c];
      const padMod = 0.75 + 0.25 * Math.sin(2 * Math.PI * 0.2 * t + c);
      signal += Math.sin(2 * Math.PI * freq * t) * 0.14 * padMod;
      signal += Math.sin(2 * Math.PI * freq * 2 * t) * 0.03 * padMod;
    }

    if (spec.style === 'electronic') {
      const pulseEnv = Math.exp(-beatPhase * 5.5);
      const subFreq = spec.baseFreq * 0.5 * rootMult;
      signal += Math.sin(2 * Math.PI * subFreq * t) * 0.26 * pulseEnv;

      const arpNote = spec.chordIntervals[Math.floor(t / (beatDuration / 2)) % spec.chordIntervals.length];
      const arpEnv = Math.exp(-eighthPhase * 8.0);
      signal += Math.sin(2 * Math.PI * spec.baseFreq * 2 * rootMult * arpNote * t) * 0.12 * arpEnv;
    } else if (spec.style === 'acoustic') {
      const pluckEnv = Math.exp(-beatPhase * 4.2);
      const pickNote = spec.chordIntervals[Math.floor(t / beatDuration) % spec.chordIntervals.length];
      const f = spec.baseFreq * 2 * rootMult * pickNote;
      signal += (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t)) * 0.16 * pluckEnv;
    } else if (spec.style === 'indie') {
      const bassEnv = Math.exp(-beatPhase * 3.0);
      signal += Math.sin(2 * Math.PI * spec.baseFreq * 0.5 * rootMult * t) * 0.2 * bassEnv;
      const chimeEnv = Math.exp(-((t % (beatDuration * 2)) / (beatDuration * 2)) * 4.5);
      signal += Math.sin(2 * Math.PI * spec.baseFreq * 2 * rootMult * t) * 0.11 * chimeEnv;
    } else {
      const shimmer = Math.sin(2 * Math.PI * spec.baseFreq * 3 * rootMult * t);
      signal += shimmer * 0.05 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.15 * t));
    }

    samples[i] = signal * masterEnv * 0.85;
  }

  if (isFlac) {
    writeFlacFile(targetPath, sampleRate, samples, spec.tags);
  } else {
    writeWavFile(targetPath, sampleRate, samples);
  }
  return `/media/${spec.filename}`;
}
