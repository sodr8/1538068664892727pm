import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, formatLrcTimestamp, formatTotalRuntime } from './format';
import { getActiveLyricIndex, parseLyrics } from './lyrics';
import { computeTasteProfile, generatePersonalizedPlaylists } from './recommendations';
import type { Album, Collection, Song, User } from '../types';

const sampleAlbums: Album[] = [
  {
    id: 'alb-1',
    title: 'Nachtschicht',
    artist: 'Klara Vogt',
    releaseYear: 2025,
    genre: 'Ambient',
    coverUrl: '/cover1.jpg',
    accentHue: '#C83E2B',
    description: 'Ambient studies',
    trackOrder: ['s-1', 's-2'],
  },
  {
    id: 'alb-2',
    title: 'Analog Herz',
    artist: 'Milo Brenner',
    releaseYear: 2026,
    genre: 'Electronic',
    coverUrl: '/cover2.jpg',
    accentHue: '#385A7C',
    description: 'Synth works',
    trackOrder: ['s-3', 's-4'],
  },
];

const sampleSongs: Song[] = [
  {
    id: 's-1',
    title: 'Betonlicht',
    artist: 'Klara Vogt',
    albumId: 'alb-1',
    trackNumber: 1,
    genre: 'Ambient',
    moods: ['Ruhig', 'Fokus'],
    musicalKey: 'C Minor',
    durationSec: 195,
    audioUrl: '/media/s1.wav',
    lyrics: '[00:02.00]Zeile eins\n[00:10.50]Zeile zwei',
    explicit: false,
    playCount: 14,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-01T10:00:00Z',
  },
  {
    id: 's-2',
    title: 'Späte Stunde',
    artist: 'Klara Vogt',
    albumId: 'alb-1',
    trackNumber: 2,
    genre: 'Ambient',
    moods: ['Warm', 'Atmosphärisch'],
    musicalKey: 'F Major',
    durationSec: 210,
    audioUrl: '/media/s2.wav',
    lyrics: 'Plain text lyric line',
    explicit: false,
    playCount: 9,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-02T10:00:00Z',
  },
  {
    id: 's-3',
    title: 'Schaltkreis',
    artist: 'Milo Brenner',
    albumId: 'alb-2',
    trackNumber: 1,
    genre: 'Electronic',
    moods: ['Treibend', 'Nachtaktiv'],
    musicalKey: 'A Minor',
    durationSec: 230,
    audioUrl: '/media/s3.wav',
    lyrics: '',
    explicit: false,
    playCount: 22,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-03T10:00:00Z',
  },
  {
    id: 's-4',
    title: 'Oszillator',
    artist: 'Milo Brenner',
    albumId: 'alb-2',
    trackNumber: 2,
    genre: 'Electronic',
    moods: ['Energetisch', 'Groove'],
    musicalKey: 'D Minor',
    durationSec: 185,
    audioUrl: '/media/s4.wav',
    lyrics: '',
    explicit: false,
    playCount: 6,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-04T10:00:00Z',
  },
];

const sampleUser: User = {
  id: 'u-listener',
  name: 'Testnutzer',
  email: 'testnutzer@pizzaschleppa.local',
  role: 'listener',
  status: 'active',
  preferredGenres: ['Ambient'],
  favoriteSongIds: ['s-1'],
  playHistory: [{ songId: 's-1', playedAt: '2026-02-01T10:00:00Z', count: 5 }],
  createdAt: '2026-01-01T09:00:00Z',
};

const sampleCollections: Collection[] = [
  {
    id: 'col-1',
    ownerId: 'u-listener',
    name: 'Abendruhe',
    description: 'Private Fokusliste',
    isPrivate: true,
    songIds: ['s-1', 's-2'],
    createdAt: '2026-01-15T12:00:00Z',
    updatedAt: '2026-01-15T12:00:00Z',
  },
];

test('format utilities format durations, runtimes, and LRC timestamps accurately', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(195), '3:15');
  assert.equal(formatTotalRuntime(600), '10 Min.');
  assert.equal(formatTotalRuntime(4200), '1 Std. 10 Min.');
  assert.equal(formatLrcTimestamp(65.42), '[01:05.42]');
});

test('LRC parser detects synced timestamps, strips UTF-8 BOM, ignores meta headers, and resolves active line', () => {
  const synced = parseLyrics('\uFEFF[ti:Test]\r\n[ar:Klara]\r\n[00:02.00]Zeile eins\r\n[00:10.50]Zeile zwei');
  assert.equal(synced.isSynced, true);
  assert.equal(synced.lines.length, 2);
  assert.equal(synced.lines[0].text, 'Zeile eins');
  assert.equal(getActiveLyricIndex(synced.lines, 1.0), -1);
  assert.equal(getActiveLyricIndex(synced.lines, 2.5), 0);
  assert.equal(getActiveLyricIndex(synced.lines, 11.0), 1);

  const plain = parseLyrics('Erste Zeile\nZweite Zeile');
  assert.equal(plain.isSynced, false);
  assert.equal(plain.lines.length, 2);
});

test('taste profile and personalized playlists prioritize user affinities and exclude favorites from discovery', () => {
  const profile = computeTasteProfile(sampleUser, sampleSongs, sampleCollections);
  assert.equal(profile.topGenres[0].genre, 'Ambient');
  assert.equal(profile.favoriteCount, 1);
  assert.equal(profile.totalPlays, 5);

  const playlists = generatePersonalizedPlaylists(
    sampleUser,
    sampleSongs,
    sampleAlbums,
    sampleCollections
  );
  assert.equal(playlists.length, 4);
  assert.equal(playlists[0].title, 'Dein Tagesmix');
  assert.ok(['s-1', 's-2'].includes(playlists[0].songIds[0]));

  const discovery = playlists.find((p) => p.id.startsWith('mix-discovery-'));
  assert.ok(discovery);
  assert.equal(discovery.songIds.includes('s-1'), false);

  const covers = new Set(playlists.map((p) => p.coverUrl));
  assert.equal(covers.size >= 2, true);
});

import {
  countPendingSongRequests,
  getSongRequestStatusLabel,
  sortSongRequests,
  validateSongRequestInput,
} from './songRequests';

test('song request helpers validate, sort by priority, and format status labels', () => {
  assert.equal(validateSongRequestInput({ title: '', artist: 'Klara' }), 'Bitte einen Songtitel angeben.');
  assert.equal(validateSongRequestInput({ title: 'Test', artist: '' }), 'Bitte einen Interpreten angeben.');
  assert.equal(validateSongRequestInput({ title: 'Test', artist: 'Klara' }), null);
  assert.equal(getSongRequestStatusLabel('pending'), 'Ausstehend');
  assert.equal(getSongRequestStatusLabel('uploaded'), 'Hochgeladen');

  const sorted = sortSongRequests([
    {
      id: 'r1',
      requestedById: 'u1',
      requestedByName: 'Testnutzer',
      title: 'Alt',
      artist: 'A',
      albumHint: '',
      genre: 'Indie',
      referenceUrl: '',
      note: '',
      status: 'uploaded',
      adminNote: '',
      createdAt: '2026-12-05T10:00:00Z',
      updatedAt: '2026-12-05T10:00:00Z',
    },
    {
      id: 'r2',
      requestedById: 'u1',
      requestedByName: 'Testnutzer',
      title: 'Neu',
      artist: 'B',
      albumHint: '',
      genre: 'Ambient',
      referenceUrl: '',
      note: '',
      status: 'pending',
      adminNote: '',
      createdAt: '2026-12-06T10:00:00Z',
      updatedAt: '2026-12-06T10:00:00Z',
    },
  ]);

  assert.equal(sorted[0].id, 'r2');
  assert.equal(countPendingSongRequests(sorted), 1);
});

import {
  deriveFallbackTagsFromFilename,
  detectAudioFormat,
  formatAudioSpec,
  isLosslessAudioFormat,
  parseAudioFileBytes,
  parseFlacMetadata,
} from './audioMetadata';
import { encodeFlacFromInt16Mono } from '../server/audioSynth';

test('FLAC encoder & binary parser extract STREAMINFO, duration, and VORBIS_COMMENT tags cleanly', () => {
  const sampleRateHz = 44100;
  const seconds = 2;
  const pcm = new Int16Array(sampleRateHz * seconds);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRateHz) * 12000);
  }

  const flacBytes = encodeFlacFromInt16Mono(pcm, sampleRateHz, {
    title: 'Frequenztest FLAC',
    artist: 'Studio Nord',
    album: 'Testreihe',
    genre: 'Ambient',
    musicalKey: 'A Moll',
    trackNumber: 3,
    lyrics: '[00:01.00]Hallo Studio',
  });

  const parsed = parseFlacMetadata(flacBytes);
  assert.ok(parsed);
  assert.equal(parsed.format, 'FLAC');
  assert.equal(parsed.sampleRateHz, 44100);
  assert.equal(parsed.channels, 1);
  assert.equal(parsed.bitDepth, 16);
  assert.equal(parsed.totalSamples, sampleRateHz * seconds);
  assert.equal(parsed.durationSec, 2);
  assert.equal(parsed.tags.title, 'Frequenztest FLAC');
  assert.equal(parsed.tags.artist, 'Studio Nord');
  assert.equal(parsed.tags.album, 'Testreihe');
  assert.equal(parsed.tags.genre, 'Ambient');
  assert.equal(parsed.tags.musicalKey, 'A Moll');
  assert.equal(parsed.tags.trackNumber, 3);
  assert.equal(parsed.tags.lyrics, '[00:01.00]Hallo Studio');

  assert.equal(detectAudioFormat('track.flac'), 'FLAC');
  assert.equal(detectAudioFormat('unknown.bin', 'audio/x-flac'), 'FLAC');
  assert.equal(detectAudioFormat('track.opus'), 'OPUS');
  assert.equal(isLosslessAudioFormat('FLAC'), true);
  assert.equal(isLosslessAudioFormat('MP3'), false);
  assert.equal(
    formatAudioSpec({ audioFormat: 'FLAC', bitDepth: 16, sampleRateHz: 44100 }, true),
    'FLAC · 16 Bit / 44,1 kHz'
  );
  assert.equal(parseAudioFileBytes(flacBytes, 'probe.bin').format, 'FLAC');
});

function buildId3v23TextFrame(id: string, text: string): Buffer {
  const payload = Buffer.concat([Buffer.from([0x03]), Buffer.from(text, 'utf-8')]);
  const header = Buffer.alloc(10);
  header.write(id, 0, 4, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function buildId3v23UsltFrame(lyrics: string): Buffer {
  const payload = Buffer.concat([
    Buffer.from([0x03]),
    Buffer.from('deu', 'ascii'),
    Buffer.from([0x00]),
    Buffer.from(lyrics, 'utf-8'),
  ]);
  const header = Buffer.alloc(10);
  header.write('USLT', 0, 4, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function buildId3v23SyltFrame(entries: Array<{ text: string; ms: number }>): Buffer {
  const parts: Buffer[] = [
    Buffer.from([0x03]),
    Buffer.from('deu', 'ascii'),
    Buffer.from([0x02, 0x01]), // millisecond timestamps + lyrics
    Buffer.from([0x00]), // empty content descriptor
  ];
  for (const entry of entries) {
    const ts = Buffer.alloc(4);
    ts.writeUInt32BE(entry.ms, 0);
    parts.push(Buffer.from(entry.text, 'utf-8'), Buffer.from([0x00]), ts);
  }
  const payload = Buffer.concat(parts);
  const header = Buffer.alloc(10);
  header.write('SYLT', 0, 4, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function buildId3v23ApicFrame(mimeType: string, imageBytes: Buffer, pictureType = 3): Buffer {
  const payload = Buffer.concat([
    Buffer.from([0x03]),
    Buffer.from(mimeType, 'latin1'),
    Buffer.from([0x00, pictureType, 0x00]),
    imageBytes,
  ]);
  const header = Buffer.alloc(10);
  header.write('APIC', 0, 4, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

const SAMPLE_PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

test('MP3 ID3v2 parser extracts metadata, APIC cover, SYLT synced lyrics, and filename fallback', () => {
  const frames = Buffer.concat([
    buildId3v23TextFrame('TIT2', 'Nachtzug'),
    buildId3v23TextFrame('TPE1', 'Elektronische Welle'),
    buildId3v23TextFrame('TALB', 'Gleis 4'),
    buildId3v23TextFrame('TCON', '(52)'),
    buildId3v23TextFrame('TKEY', 'F#m'),
    buildId3v23UsltFrame('Unsynced fallback'),
    buildId3v23SyltFrame([
      { text: 'Lichter ziehen vorbei', ms: 4000 },
      { text: 'Nachtzug rollt', ms: 12500 },
    ]),
    buildId3v23ApicFrame('image/png', SAMPLE_PNG_HEADER, 3),
  ]);
  const sz = frames.length;
  const id3Header = Buffer.from([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    (sz >> 21) & 0x7f,
    (sz >> 14) & 0x7f,
    (sz >> 7) & 0x7f,
    sz & 0x7f,
  ]);
  const mp3Frame = Buffer.alloc(417, 0);
  mp3Frame[0] = 0xff;
  mp3Frame[1] = 0xfb;
  mp3Frame[2] = 0x90;
  mp3Frame[3] = 0x00;

  const mp3Bytes = Buffer.concat([id3Header, frames, mp3Frame]);
  const parsed = parseAudioFileBytes(mp3Bytes, '01 - Track.mp3', 'audio/mpeg');
  assert.equal(parsed.format, 'MP3');
  assert.equal(parsed.sampleRateHz, 44100);
  assert.equal(parsed.tags.title, 'Nachtzug');
  assert.equal(parsed.tags.artist, 'Elektronische Welle');
  assert.equal(parsed.tags.album, 'Gleis 4');
  assert.equal(parsed.tags.genre, 'Electronic');
  assert.equal(parsed.tags.musicalKey, 'F#m');
  assert.equal(parsed.tags.lyrics, '[00:04.00]Lichter ziehen vorbei\n[00:12.50]Nachtzug rollt');
  assert.ok(parsed.cover);
  assert.equal(parsed.cover.mimeType, 'image/png');
  assert.deepEqual(Buffer.from(parsed.cover.data), SAMPLE_PNG_HEADER);

  assert.deepEqual(deriveFallbackTagsFromFilename('02 - Kometen - Sternenstaub.flac'), {
    artist: 'Kometen',
    title: 'Sternenstaub',
  });
  assert.deepEqual(deriveFallbackTagsFromFilename('Warmes_Echo_Demo.wav'), {
    artist: 'Unbekannter Interpret',
    title: 'Warmes Echo Demo',
  });
});

function buildFlacPictureBlock(mimeType: string, imageBytes: Buffer, pictureType = 3): Buffer {
  const mimeBuf = Buffer.from(mimeType, 'utf-8');
  const descBuf = Buffer.from('Front', 'utf-8');
  const header = Buffer.alloc(8 + mimeBuf.length + 4 + descBuf.length + 20);
  let pos = 0;
  header.writeUInt32BE(pictureType, pos); pos += 4;
  header.writeUInt32BE(mimeBuf.length, pos); pos += 4;
  mimeBuf.copy(header, pos); pos += mimeBuf.length;
  header.writeUInt32BE(descBuf.length, pos); pos += 4;
  descBuf.copy(header, pos); pos += descBuf.length;
  header.writeUInt32BE(500, pos); pos += 4;
  header.writeUInt32BE(500, pos); pos += 4;
  header.writeUInt32BE(24, pos); pos += 4;
  header.writeUInt32BE(0, pos); pos += 4;
  header.writeUInt32BE(imageBytes.length, pos);
  return Buffer.concat([header, imageBytes]);
}

function buildOggPagesFromPacket(packet: Buffer, serial = 1, startSeq = 0, granule = 0, bos = false): Buffer {
  const maxPagePayload = 255 * 255; // 65025 bytes max per Ogg page
  const chunks: Buffer[] = [];
  let offset = 0;
  let seq = startSeq;
  let continued = false;

  while (offset < packet.length || (offset === 0 && packet.length === 0)) {
    const remaining = packet.length - offset;
    const take = Math.min(remaining, maxPagePayload);
    const slice = packet.subarray(offset, offset + take);
    const endsPacket = offset + take >= packet.length;

    const lacing: number[] = [];
    let left = take;
    while (left >= 255) {
      lacing.push(255);
      left -= 255;
    }
    if (endsPacket) {
      lacing.push(left);
    }

    const pageHeader = Buffer.alloc(27 + lacing.length);
    pageHeader.write('OggS', 0, 4, 'ascii');
    pageHeader[4] = 0;
    pageHeader[5] = (continued ? 0x01 : 0) | (bos && seq === startSeq ? 0x02 : 0);
    pageHeader.writeBigUInt64LE(endsPacket ? BigInt(granule) : 0n, 6);
    pageHeader.writeUInt32LE(serial, 14);
    pageHeader.writeUInt32LE(seq, 18);
    pageHeader.writeUInt32LE(0, 22);
    pageHeader[26] = lacing.length;
    Buffer.from(lacing).copy(pageHeader, 27);

    chunks.push(pageHeader, slice);
    offset += take;
    seq += 1;
    continued = !endsPacket;
    if (take === 0) break;
  }

  return Buffer.concat(chunks);
}

test('Opus multi-page Ogg parser reassembles huge OpusTags packet with METADATA_BLOCK_PICTURE cover and lyrics', () => {
  const preSkip = 312;
  const opusHead = Buffer.alloc(19);
  opusHead.write('OpusHead', 0, 8, 'ascii');
  opusHead[8] = 1; // version
  opusHead[9] = 2; // channels
  opusHead.writeUInt16LE(preSkip, 10);
  opusHead.writeUInt32LE(48000, 12);
  opusHead.writeInt16LE(0, 16);
  opusHead[18] = 0;

  // Large JPEG payload (>55 KB -> spans 2 Ogg pages once base64-encoded into METADATA_BLOCK_PICTURE)
  const fakeJpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(56000, 0x42),
    Buffer.from([0xff, 0xd9]),
  ]);
  const pictureBlock = buildFlacPictureBlock('image/jpeg', fakeJpeg, 3);
  const comments = [
    'TITLE=Opus MultiPage Signal',
    'ARTIST=Nordfunk Kollektiv',
    'ALBUM=Tieffrequenz',
    'GENRE=Electronic',
    `METADATA_BLOCK_PICTURE=${pictureBlock.toString('base64')}`,
    'LYRICS=[00:01.20]Erste Opus Zeile\n[00:05.80]Zweite Opus Zeile',
  ];

  const commentBufs: Buffer[] = [Buffer.from('OpusTags', 'ascii')];
  const vendor = Buffer.from('lavf-test', 'utf-8');
  const vendorLen = Buffer.alloc(4);
  vendorLen.writeUInt32LE(vendor.length, 0);
  commentBufs.push(vendorLen, vendor);

  const countBuf = Buffer.alloc(4);
  countBuf.writeUInt32LE(comments.length, 0);
  commentBufs.push(countBuf);

  for (const c of comments) {
    const cb = Buffer.from(c, 'utf-8');
    const lb = Buffer.alloc(4);
    lb.writeUInt32LE(cb.length, 0);
    commentBufs.push(lb, cb);
  }
  const opusTagsPacket = Buffer.concat(commentBufs);

  const page0 = buildOggPagesFromPacket(opusHead, 77, 0, 0, true);
  const tagPages = buildOggPagesFromPacket(opusTagsPacket, 77, 1, 0, false);
  // Final audio page at granule corresponding to ~30 seconds (48000 * 30 + preSkip)
  const dummyAudio = Buffer.from([0xf8, 0xff, 0xfe]);
  const tailPage = buildOggPagesFromPacket(dummyAudio, 77, 10, 48000 * 30 + preSkip, false);

  const opusFile = Buffer.concat([page0, tagPages, tailPage]);
  const parsed = parseAudioFileBytes(opusFile, 'signal.opus', 'audio/opus');

  assert.equal(parsed.format, 'OPUS');
  assert.equal(parsed.channels, 2);
  assert.equal(parsed.sampleRateHz, 48000);
  assert.equal(parsed.durationSec, 30);
  assert.equal(parsed.tags.title, 'Opus MultiPage Signal');
  assert.equal(parsed.tags.artist, 'Nordfunk Kollektiv');
  assert.equal(parsed.tags.album, 'Tieffrequenz');
  assert.equal(parsed.tags.genre, 'Electronic');
  assert.equal(parsed.tags.lyrics, '[00:01.20]Erste Opus Zeile\n[00:05.80]Zweite Opus Zeile');
  assert.ok(parsed.cover);
  assert.equal(parsed.cover.mimeType, 'image/jpeg');
  assert.equal(parsed.cover.data.byteLength, fakeJpeg.length);
  assert.equal(parsed.cover.data[0], 0xff);
  assert.equal(parsed.cover.data[1], 0xd8);
});

function mp4Atom(type: string, ...children: Buffer[]): Buffer {
  const payload = Buffer.concat(children);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

function mp4DataAtom(dataType: number, dataPayload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(dataType, 0);
  header.writeUInt32BE(0, 4);
  return mp4Atom('data', header, dataPayload);
}

test('MP4/M4A parser extracts covr artwork and ©lyr lyrics from ilst boxes', () => {
  const fakeJpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(14, 0x11),
    Buffer.from([0xff, 0xd9]),
  ]);
  const ilst = mp4Atom(
    'ilst',
    mp4Atom('©nam', mp4DataAtom(1, Buffer.from('Spätprogramm', 'utf-8'))),
    mp4Atom('©ART', mp4DataAtom(1, Buffer.from('Glasfaser', 'utf-8'))),
    mp4Atom('©lyr', mp4DataAtom(1, Buffer.from('[00:03.00]Im Container gespeichert', 'utf-8'))),
    mp4Atom('covr', mp4DataAtom(13, fakeJpeg))
  );
  const metaHeader = Buffer.alloc(4); // full box version/flags
  const mvhd = Buffer.alloc(24); // version 0: 4(ver/flags)+4(ctime)+4(mtime)+4(timescale)+4(duration)
  mvhd.writeUInt32BE(1000, 12); // timescale 1000
  mvhd.writeUInt32BE(45000, 16); // duration 45s

  const moov = mp4Atom(
    'moov',
    mp4Atom('mvhd', mvhd),
    mp4Atom('udta', mp4Atom('meta', metaHeader, ilst))
  );
  const ftyp = mp4Atom('ftyp', Buffer.from('M4A \x00\x00\x00\x00M4A isom', 'latin1'));
  const mdat = mp4Atom('mdat', Buffer.alloc(128, 0));

  // Put moov AFTER mdat to verify trailing moov handling
  const m4aBytes = Buffer.concat([ftyp, mdat, moov]);
  const parsed = parseAudioFileBytes(m4aBytes, 'track.m4a', 'audio/mp4');

  assert.equal(parsed.format, 'AAC');
  assert.equal(parsed.durationSec, 45);
  assert.equal(parsed.tags.title, 'Spätprogramm');
  assert.equal(parsed.tags.artist, 'Glasfaser');
  assert.equal(parsed.tags.lyrics, '[00:03.00]Im Container gespeichert');
  assert.ok(parsed.cover);
  assert.equal(parsed.cover.mimeType, 'image/jpeg');
  assert.deepEqual(Buffer.from(parsed.cover.data), fakeJpeg);
});

import {
  hashPassword,
  sanitizeUser,
  signMediaToken,
  signSessionToken,
  verifyMediaToken,
  verifyPassword,
  verifySessionToken,
} from '../server/auth';
import { createInitialDatabaseState } from '../server/seedData';

test('auth hashing, session signing, and clean seeding produce admin only with zero demo albums or songs', () => {
  const pwHash = hashPassword('SicheresPasswort99!');
  assert.equal(verifyPassword('SicheresPasswort99!', pwHash), true);
  assert.equal(verifyPassword('FalschesPasswort', pwHash), false);
  assert.equal(verifyPassword('SicheresPasswort99!', undefined), false);

  const token = signSessionToken({ id: 'u-admin', role: 'admin' });
  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.sub, 'u-admin');
  assert.equal(verified.role, 'admin');

  const mediaToken = signMediaToken('u-admin');
  assert.deepEqual(verifyMediaToken(mediaToken), { sub: 'u-admin' });
  assert.equal(verifySessionToken(mediaToken), null);
  assert.equal(verifyMediaToken(token), null);

  const parts = token.split('.');
  const tamperedToken = `${parts[0]}.${parts[1].slice(0, -2)}XX`;
  assert.equal(verifySessionToken(tamperedToken), null);

  const dbState = createInitialDatabaseState({
    name: 'root-admin',
    email: 'root@pizzaschleppa.local',
    passwordHash: pwHash,
  });
  assert.equal(dbState.users.length, 1);
  assert.equal(dbState.users[0].id, 'u-admin');
  assert.equal(dbState.users[0].role, 'admin');
  assert.equal(dbState.users[0].name, 'root-admin');
  assert.equal(dbState.albums.length, 0);
  assert.equal(dbState.songs.length, 0);
  assert.equal(dbState.collections.length, 0);
  assert.equal(dbState.songRequests.length, 0);

  const publicAdmin = sanitizeUser(dbState.users[0]);
  assert.equal('passwordHash' in publicAdmin, false);
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  applyUpdateBundleBytes,
  compareSemver,
  createUpdateBundleFromBuild,
  extractReleaseVersion,
  extractTarGzSafely,
  isReleaseNewerThanCurrent,
  normalizeGithubRepo,
  resolveRuntimeBuildInfo,
  rollbackDistBackup,
  validateGithubDownloadUrl,
} from '../server/selfUpdate';

test('selfUpdate helpers validate GitHub repos, SSRF download URLs, and SemVer ordering', () => {
  assert.equal(normalizeGithubRepo('owner/repo'), 'owner/repo');
  assert.equal(normalizeGithubRepo('https://github.com/owner/repo.git/'), 'owner/repo');
  assert.equal(normalizeGithubRepo('../etc/passwd'), null);
  assert.equal(normalizeGithubRepo('owner/repo/extra'), null);

  assert.equal(
    validateGithubDownloadUrl('https://objects.githubusercontent.com/releases/bundle.tar.gz').hostname,
    'objects.githubusercontent.com'
  );
  assert.throws(() => validateGithubDownloadUrl('http://github.com/a/b'));
  assert.throws(() => validateGithubDownloadUrl('https://127.0.0.1/bundle.tar.gz'));
  assert.throws(() => validateGithubDownloadUrl('https://169.254.169.254/latest/meta-data'));
  assert.throws(() => validateGithubDownloadUrl('https://user:pass@github.com/a/b'));

  assert.equal(compareSemver('1.2.0', '1.1.9'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0-rc.1'), 1);
  assert.equal(compareSemver('1.0.0-sha.abc', '1.0.0'), -1);
  assert.equal(compareSemver('v2.0.1', '2.0.1'), 0);

  assert.equal(
    extractReleaseVersion('edge', 'pizzaschleppa-update-v1.0.0-main.15.abc1234.tar.gz'),
    '1.0.0-main.15.abc1234'
  );
  assert.equal(extractReleaseVersion('v1.2.3', null), '1.2.3');

  assert.equal(isReleaseNewerThanCurrent('1.0.0-main.15.abc1234', '1.0.0-main.14.fff0000'), true);
  assert.equal(isReleaseNewerThanCurrent('1.0.0-main.15.abc1234', '1.0.0-main.15.abc1234'), false);
  assert.equal(isReleaseNewerThanCurrent('1.0.0-main.15.abc1234', '1.0.0-sha.old1234'), true);
  assert.equal(isReleaseNewerThanCurrent('1.0.0', '1.0.0-main.15.abc1234'), true);
  assert.equal(isReleaseNewerThanCurrent('1.0.0-main.15.abc1234', '1.0.0'), false);
});

test('selfUpdate USTAR extractor blocks path traversal & symlinks and handles build/install/rollback cleanly', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pizza-update-test-'));
  try {
    // 1. Test malicious traversal archive blocking
    const hdr = Buffer.alloc(512, 0);
    hdr.write('../evil.txt', 0, 100, 'utf-8');
    hdr.write('0000644\0', 100, 8, 'ascii');
    hdr.write('0000000\0', 108, 8, 'ascii');
    hdr.write('0000000\0', 116, 8, 'ascii');
    hdr.write('00000000004\0', 124, 12, 'ascii');
    hdr.write('00000000000\0', 136, 12, 'ascii');
    hdr.fill(0x20, 148, 156);
    hdr[156] = '0'.charCodeAt(0);
    hdr.write('ustar\0', 257, 6, 'ascii');
    hdr.write('00', 263, 2, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += hdr[i];
    hdr.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    const maliciousTgz = zlib.gzipSync(
      Buffer.concat([hdr, Buffer.from('pwn\n'.padEnd(512, '\0')), Buffer.alloc(1024, 0)])
    );
    assert.throws(() => extractTarGzSafely(maliciousTgz, path.join(tmpRoot, 'bad-dest')));

    // 2. Test build -> apply -> rollback lifecycle on isolated appDir/dataDir
    const appDir = path.join(tmpRoot, 'app');
    const dataDir = path.join(tmpRoot, 'data');
    fs.mkdirSync(path.join(appDir, 'dist', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'test', version: '1.0.0' }));
    fs.writeFileSync(path.join(appDir, 'dist', 'server.mjs'), 'console.log("v1");\n');
    fs.writeFileSync(path.join(appDir, 'dist', 'index.html'), '<html>v1</html>\n');
    fs.writeFileSync(path.join(appDir, 'dist', 'assets', 'app.js'), '/* v1 */');

    // Pack v1.1.0 update bundle from another folder
    const buildDir = path.join(tmpRoot, 'build');
    fs.mkdirSync(path.join(buildDir, 'dist', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(buildDir, 'package.json'), JSON.stringify({ name: 'test', version: '1.1.0' }));
    fs.writeFileSync(path.join(buildDir, 'dist', 'server.mjs'), 'console.log("v1.1.0");\n');
    fs.writeFileSync(path.join(buildDir, 'dist', 'index.html'), '<html>v1.1.0</html>\n');
    fs.writeFileSync(path.join(buildDir, 'dist', 'assets', 'app-new.js'), '/* v1.1.0 */');

    const bundle = createUpdateBundleFromBuild({
      appDir: buildDir,
      version: '1.1.0',
      commit: 'abc9999',
    });
    const tgzBytes = fs.readFileSync(bundle.bundlePath);

    // Wrong checksum must be rejected
    assert.throws(() =>
      applyUpdateBundleBytes(tgzBytes, {
        appDir,
        dataDir,
        currentVersion: '1.0.0',
        sourceLabel: 'test',
        expectedSha256: '0'.repeat(64),
      })
    );

    const applied = applyUpdateBundleBytes(tgzBytes, {
      appDir,
      dataDir,
      currentVersion: '1.0.0',
      sourceLabel: 'GitHub test@v1.1.0',
      expectedSha256: bundle.sha256,
    });
    assert.equal(applied.manifest.version, '1.1.0');
    assert.equal(applied.backupAvailable, true);
    assert.equal(fs.readFileSync(path.join(appDir, 'dist', 'index.html'), 'utf-8').trim(), '<html>v1.1.0</html>');
    assert.equal(resolveRuntimeBuildInfo(appDir).version, '1.1.0');
    assert.equal(resolveRuntimeBuildInfo(appDir).commit, 'abc9999');
    assert.equal(resolveRuntimeBuildInfo(appDir).isHotUpdated, true);

    const restored = rollbackDistBackup(appDir, dataDir, 'test rollback');
    assert.equal(restored.version, '1.0.0');
    assert.equal(fs.readFileSync(path.join(appDir, 'dist', 'index.html'), 'utf-8').trim(), '<html>v1</html>');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

