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
    bpm: 84,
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
    bpm: 90,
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
    bpm: 124,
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
    bpm: 128,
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
    bpm: 92,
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
  assert.equal(parsed.tags.bpm, 92);
  assert.equal(parsed.tags.musicalKey, 'A Moll');
  assert.equal(parsed.tags.trackNumber, 3);
  assert.equal(parsed.tags.lyrics, '[00:01.00]Hallo Studio');

  assert.equal(detectAudioFormat('track.flac'), 'FLAC');
  assert.equal(detectAudioFormat('unknown.bin', 'audio/x-flac'), 'FLAC');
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

test('MP3 ID3v2 parser and filename fallback extract title, artist, album, genre, bpm, and lyrics', () => {
  const frames = Buffer.concat([
    buildId3v23TextFrame('TIT2', 'Nachtzug'),
    buildId3v23TextFrame('TPE1', 'Elektronische Welle'),
    buildId3v23TextFrame('TALB', 'Gleis 4'),
    buildId3v23TextFrame('TCON', '(52)'),
    buildId3v23TextFrame('TBPM', '126'),
    buildId3v23TextFrame('TKEY', 'F#m'),
    buildId3v23UsltFrame('[00:04.00]Lichter ziehen vorbei'),
  ]);
  const sz = frames.length;
  const id3Header = Buffer.from([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    (sz >> 21) & 0x7f,
    (sz >> 14) & 0x7f,
    (sz >> 7) & 0x7f,
    sz & 0x7f,
  ]);
  // Minimal MPEG1 Layer 3 128kbps 44.1kHz stereo frame header (0xff 0xfb 0x90 0x00)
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
  assert.equal(parsed.tags.bpm, 126);
  assert.equal(parsed.tags.musicalKey, 'F#m');
  assert.equal(parsed.tags.lyrics, '[00:04.00]Lichter ziehen vorbei');

  assert.deepEqual(deriveFallbackTagsFromFilename('02 - Kometen - Sternenstaub.flac'), {
    artist: 'Kometen',
    title: 'Sternenstaub',
  });
  assert.deepEqual(deriveFallbackTagsFromFilename('Warmes_Echo_Demo.wav'), {
    artist: 'Unbekannter Interpret',
    title: 'Warmes Echo Demo',
  });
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


