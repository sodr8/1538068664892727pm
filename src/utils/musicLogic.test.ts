import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, formatLrcTimestamp, formatTotalRuntime } from './format';
import {
  decodeLyricsBytes,
  detectAndRepairLrcIssues,
  extractLrcMetadata,
  getActiveLyricIndex,
  getActiveWordIndex,
  normalizeLyricsText,
  parseLyrics,
  repairLrcDuplicateTags,
} from './lyrics';
import {
  buildDumpAudioCandidate,
  buildDumpDuplicateSignature,
  buildDumpLrcCandidate,
  findMatchingExistingSong,
  isSupportedAudioFile,
  isSupportedLyricsFile,
  matchDumpFiles,
} from './dumpUpload';
import {
  canUserAccessMediaFilename,
  canUserAccessSong,
  DEFAULT_USER_SETTINGS,
  filterAlbumsForUser,
  filterSongsForUser,
  normalizeUserSettings,
} from '../server/musicLibraries';
import type { Album, MusicLibrary, Song, User } from '../types';

const sampleAlbums: Album[] = [
  {
    id: 'alb-1',
    title: 'Nachtschicht',
    artist: 'Klara Vogt',
    releaseYear: 2025,
    coverUrl: '/media/alb1-cover.jpg',
    accentHue: '#C83E2B',
    description: 'Ambient studies',
    trackOrder: ['s-1', 's-2'],
  },
  {
    id: 'alb-2',
    title: 'Analog Herz',
    artist: 'Milo Brenner',
    releaseYear: 2026,
    coverUrl: '/media/alb2-cover.jpg',
    accentHue: '#385A7C',
    description: 'Synth works',
    trackOrder: ['s-3', 's-4'],
  },
  {
    id: 'alb-empty',
    title: 'Leeres Studioalbum',
    artist: 'Studio Nord',
    releaseYear: 2026,
    coverUrl: '/cover-empty.jpg',
    accentHue: '#556677',
    description: 'Noch ohne Titel',
    trackOrder: [],
  },
];

const sampleLibraries: MusicLibrary[] = [
  {
    id: 'lib-open',
    name: 'Offenes Archiv',
    description: 'Für alle Hörer freigegeben',
    visibility: 'all',
    allowedUserIds: [],
    createdAt: '2026-01-01T10:00:00Z',
    updatedAt: '2026-01-01T10:00:00Z',
  },
  {
    id: 'lib-vip',
    name: 'Exklusiv',
    description: 'Nur für Testnutzer 1',
    visibility: 'restricted',
    allowedUserIds: ['u-listener-1'],
    createdAt: '2026-01-01T10:00:00Z',
    updatedAt: '2026-01-01T10:00:00Z',
  },
  {
    id: 'lib-admin-only',
    name: 'Nur Admin',
    description: 'Kein Hörer freigeschaltet',
    visibility: 'restricted',
    allowedUserIds: [],
    createdAt: '2026-01-01T10:00:00Z',
    updatedAt: '2026-01-01T10:00:00Z',
  },
];

const sampleSongs: Song[] = [
  {
    id: 's-1',
    title: 'Betonlicht',
    artist: 'Klara Vogt',
    albumId: 'alb-1',
    trackNumber: 1,
    musicalKey: 'C Minor',
    durationSec: 195,
    audioUrl: '/media/s1.wav',
    lyrics: '[00:02.00]Zeile eins\n[00:10.50]Zeile zwei',
    explicit: false,
    playCount: 14,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-01T10:00:00Z',
    libraryIds: [], // Hauptspeicher (Standard)
  },
  {
    id: 's-2',
    title: 'Späte Stunde',
    artist: 'Klara Vogt',
    albumId: 'alb-1',
    trackNumber: 2,
    musicalKey: 'F Major',
    durationSec: 210,
    audioUrl: '/media/s2.wav',
    coverUrl: '/media/s2-cover.jpg',
    lyrics: 'Plain text lyric line',
    explicit: false,
    playCount: 9,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-02T10:00:00Z',
    libraryIds: ['lib-vip'], // Restricted to u-listener-1
  },
  {
    id: 's-3',
    title: 'Schaltkreis',
    artist: 'Milo Brenner',
    albumId: 'alb-2',
    trackNumber: 1,
    musicalKey: 'A Minor',
    durationSec: 230,
    audioUrl: '/media/s3.wav',
    lyrics: '',
    explicit: false,
    playCount: 22,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-03T10:00:00Z',
    libraryIds: ['lib-vip', 'lib-open'], // Multi-library: accessible via lib-open too
  },
  {
    id: 's-4',
    title: 'Oszillator',
    artist: 'Milo Brenner',
    albumId: 'alb-2',
    trackNumber: 2,
    musicalKey: 'D Minor',
    durationSec: 185,
    audioUrl: '/media/s4.wav',
    lyrics: '',
    explicit: false,
    playCount: 6,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-04T10:00:00Z',
    libraryIds: ['lib-admin-only'], // Only admin
  },
  {
    id: 's-deleted-lib',
    title: 'Verwaiste Sammlung',
    artist: 'Klara Vogt',
    albumId: '',
    trackNumber: 1,
    musicalKey: '',
    durationSec: 120,
    audioUrl: '/media/s-orphan.wav',
    lyrics: '',
    explicit: false,
    playCount: 0,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-05T10:00:00Z',
    libraryIds: ['lib-nonexistent'],
  },
];

const adminUser: User = {
  id: 'u-admin',
  name: 'Admin',
  email: 'admin@pizzaschleppa.local',
  role: 'admin',
  status: 'active',
  settings: DEFAULT_USER_SETTINGS,
  favoriteSongIds: [],
  playHistory: [],
  createdAt: '2026-01-01T09:00:00Z',
};

const listener1: User = {
  id: 'u-listener-1',
  name: 'Hörer Eins',
  email: 'eins@pizzaschleppa.local',
  role: 'listener',
  status: 'active',
  settings: DEFAULT_USER_SETTINGS,
  favoriteSongIds: ['s-1'],
  playHistory: [{ songId: 's-1', playedAt: '2026-02-01T10:00:00Z', count: 5 }],
  createdAt: '2026-01-01T09:00:00Z',
};

const listener2: User = {
  id: 'u-listener-2',
  name: 'Hörer Zwei',
  email: 'zwei@pizzaschleppa.local',
  role: 'listener',
  status: 'active',
  settings: DEFAULT_USER_SETTINGS,
  favoriteSongIds: [],
  playHistory: [],
  createdAt: '2026-01-02T09:00:00Z',
};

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

test('LRC background repair fixes duplicate, double-bracket, inline, and embedded metadata tags automatically', () => {
  const dirtyLrc = [
    '\uFEFF[[ti:Nachtfahrt]][ar:Klara Vogt]',
    '[ti:Nachtfahrt]',
    '[00:00.00][ar:Klara Vogt]',
    '[[00:02.00]]Erste Zeile',
    '[00:05.50][00:05.50]Doppelter Zeitstempel vorn',
    '[00:09.00] [00:09.000] Abstand dazwischen',
    '[00:12.34]Text mit [00:12.34] Inline-Duplikat',
    '[00:15.00]Text mit Anhang [00:15.00]',
    '[00:18.25]Doppelt auf einer Zeile [00:18.25]Doppelt auf einer Zeile',
    '[00:21.00]<00:21.10>Wort <00:21.40>für <00:21.80>Wort',
    '[00:25.00]Erste Hälfte [00:28.50]Zweite Hälfte',
    '[00:32.00]Wiederholte Zeile',
    '[00:32.00]Wiederholte Zeile',
    '[00:36.00][01:05.00]Refrain bleibt doppelt verknüpft',
  ].join('\r\n');

  const repaired = detectAndRepairLrcIssues(dirtyLrc);
  assert.ok(repaired.fixedCount > 0);
  assert.deepEqual(extractLrcMetadata(dirtyLrc), {
    title: 'Nachtfahrt',
    artist: 'Klara Vogt',
  });

  const parsed = parseLyrics(dirtyLrc);
  assert.equal(parsed.isSynced, true);
  assert.deepEqual(
    parsed.lines.map((l) => l.text),
    [
      'Erste Zeile',
      'Doppelter Zeitstempel vorn',
      'Abstand dazwischen',
      'Text mit Inline-Duplikat',
      'Text mit Anhang',
      'Doppelt auf einer Zeile',
      'Wort für Wort',
      'Erste Hälfte',
      'Zweite Hälfte',
      'Wiederholte Zeile',
      'Refrain bleibt doppelt verknüpft',
      'Refrain bleibt doppelt verknüpft',
    ]
  );

  // Ensure no bracketed timestamp or metadata tag leaked into any lyric text
  for (const line of parsed.lines) {
    assert.equal(/\[\d{1,3}:\d{2}|\[\w+:|<\d{1,3}:\d{2}/.test(line.text), false);
  }

  // Plain text with repeated chorus lines and section headers must stay untouched
  const plainWithChorus = '[Verse 1]\nHallo Welt\n\n[Chorus]\nImmer wieder\nImmer wieder';
  assert.equal(repairLrcDuplicateTags(plainWithChorus), plainWithChorus);
});

test('Dump-Upload matches audio files with .lrc by stem, Artist - Title, and embedded tags', () => {
  assert.equal(isSupportedAudioFile({ name: 'Klara Vogt - Nachtschicht.flac' }), true);
  assert.equal(isSupportedAudioFile({ name: 'track.opus' }), true);
  assert.equal(isSupportedAudioFile({ name: 'cover.jpg' }), false);
  assert.equal(isSupportedLyricsFile({ name: 'Klara Vogt - Nachtschicht.lrc' }), true);

  const audios = [
    buildDumpAudioCandidate('a1', { name: 'Klara Vogt - Nachtschicht.flac', size: 12_000_000 }),
    buildDumpAudioCandidate('a2', { name: '01 - Milo_Brenner_-_Schaltkreis.opus', size: 4_000_000 }),
    buildDumpAudioCandidate(
      'a3',
      { name: 'raw_master_03.wav', size: 22_000_000 },
      {
        format: 'WAV',
        tags: { artist: 'Nordfunk', title: 'Kaltes Echo', album: 'Sendepause' },
      }
    ),
    buildDumpAudioCandidate('a4', { name: 'Studio Nord - Instrumental.mp3', size: 5_000_000 }),
  ];

  const lrcs = [
    buildDumpLrcCandidate(
      'l1',
      { name: 'Klara Vogt - Nachtschicht.lrc', size: 640 },
      '[00:02.00]Licht am Kai'
    ),
    buildDumpLrcCandidate(
      'l2',
      { name: 'Milo Brenner - Schaltkreis.lrc', size: 512 },
      '[00:04.00]Spannung steigt'
    ),
    buildDumpLrcCandidate(
      'l3',
      { name: '03_sync_lyrics.lrc', size: 480 },
      '[ar:Nordfunk]\n[ti:Kaltes Echo]\n[00:01.00]Rauschen im Raum'
    ),
    buildDumpLrcCandidate(
      'l4',
      { name: 'Fremder Interpret - Unbekannt.lrc', size: 300 },
      '[00:01.00]Passt zu keinem Track'
    ),
  ];

  const result = matchDumpFiles(audios, lrcs);
  assert.equal(result.matchedPairs.length, 4);
  assert.equal(result.matchedPairs[0].lrc?.file.name, 'Klara Vogt - Nachtschicht.lrc');
  assert.equal(result.matchedPairs[0].resolvedArtist, 'Klara Vogt');
  assert.equal(result.matchedPairs[0].resolvedTitle, 'Nachtschicht');

  assert.equal(result.matchedPairs[1].lrc?.file.name, 'Milo Brenner - Schaltkreis.lrc');
  assert.equal(result.matchedPairs[1].resolvedArtist, 'Milo Brenner');
  assert.equal(result.matchedPairs[1].resolvedTitle, 'Schaltkreis');

  assert.equal(result.matchedPairs[2].lrc?.file.name, '03_sync_lyrics.lrc');
  assert.equal(result.matchedPairs[2].resolvedArtist, 'Nordfunk');
  assert.equal(result.matchedPairs[2].resolvedTitle, 'Kaltes Echo');
  assert.equal(result.matchedPairs[2].resolvedAlbum, 'Sendepause');

  assert.equal(result.matchedPairs[3].lrc, null);
  assert.deepEqual(
    result.unmatchedLrcs.map((l) => l.file.name),
    ['Fremder Interpret - Unbekannt.lrc']
  );
});

test('user settings normalization clamps volume and preserves partial updates', () => {
  const normalized = normalizeUserSettings({
    theme: 'light',
    autoplay: false,
    defaultVolume: 2.5,
    compactMode: true,
  });
  assert.equal(normalized.theme, 'light');
  assert.equal(normalized.autoplay, false);
  assert.equal(normalized.defaultVolume, 1);
  assert.equal(normalized.compactMode, true);
  assert.equal(normalized.showAudioSpecs, true);

  const minVol = normalizeUserSettings({ defaultVolume: -1 }, normalized);
  assert.equal(minVol.defaultVolume, 0.05);
  assert.equal(minVol.theme, 'light');
  assert.equal(minVol.compactMode, true);
});

test('Musiksammlungen enforce access restrictions, multi-library membership, and hide libraryIds from listeners', () => {
  // Admin sees all songs with cleaned libraryIds
  const adminSongs = filterSongsForUser(adminUser, sampleSongs, sampleLibraries, true);
  assert.equal(adminSongs.length, 5);
  assert.deepEqual(adminSongs.find((s) => s.id === 's-3')?.libraryIds, ['lib-vip', 'lib-open']);
  assert.deepEqual(adminSongs.find((s) => s.id === 's-deleted-lib')?.libraryIds, []);

  // Listener 1 sees s-1 (Hauptspeicher), s-2 (lib-vip), s-3 (lib-vip + lib-open), s-deleted-lib (deleted lib fallback), NOT s-4 (lib-admin-only)
  const l1Songs = filterSongsForUser(listener1, sampleSongs, sampleLibraries, false);
  assert.deepEqual(
    l1Songs.map((s) => s.id),
    ['s-1', 's-2', 's-3', 's-deleted-lib']
  );
  for (const s of l1Songs) {
    assert.equal('libraryIds' in s, false);
  }

  // Listener 2 sees s-1 (Hauptspeicher), s-3 (also in lib-open!), s-deleted-lib; NOT s-2 or s-4
  const l2Songs = filterSongsForUser(listener2, sampleSongs, sampleLibraries, false);
  assert.deepEqual(
    l2Songs.map((s) => s.id),
    ['s-1', 's-3', 's-deleted-lib']
  );

  // Restricted-only album hides if all its tracks are blocked
  const exclusiveAlbum: Album = {
    id: 'alb-secret',
    title: 'Geheim',
    artist: 'Admin',
    releaseYear: 2026,
    coverUrl: '/media/secret-cover.jpg',
    accentHue: '#222222',
    description: '',
    trackOrder: ['s-secret'],
  };
  const exclusiveSong: Song = {
    id: 's-secret',
    title: 'Geheimtrack',
    artist: 'Admin',
    albumId: 'alb-secret',
    trackNumber: 1,
    musicalKey: 'E Minor',
    durationSec: 150,
    audioUrl: '/media/s-secret.wav',
    lyrics: '',
    explicit: false,
    playCount: 0,
    uploadedBy: 'u-admin',
    createdAt: '2026-01-06T10:00:00Z',
    libraryIds: ['lib-admin-only'],
  };
  const allSongsWithSecret = [...sampleSongs, exclusiveSong];
  const visibleAlbumsL2 = filterAlbumsForUser(
    listener2,
    [...sampleAlbums, exclusiveAlbum],
    allSongsWithSecret,
    sampleLibraries
  );
  assert.equal(visibleAlbumsL2.some((a) => a.id === 'alb-secret'), false);
  assert.equal(visibleAlbumsL2.some((a) => a.id === 'alb-empty'), true);
  assert.deepEqual(visibleAlbumsL2.find((a) => a.id === 'alb-1')?.trackOrder, ['s-1']);
  assert.deepEqual(visibleAlbumsL2.find((a) => a.id === 'alb-2')?.trackOrder, ['s-3']);

  // Media authorization checks both audioUrl and coverUrl
  assert.equal(
    canUserAccessMediaFilename(listener2, 's2.wav', {
      songs: allSongsWithSecret,
      albums: sampleAlbums,
      musicLibraries: sampleLibraries,
    }),
    false
  );
  assert.equal(
    canUserAccessMediaFilename(listener2, 's2-cover.jpg', {
      songs: allSongsWithSecret,
      albums: sampleAlbums,
      musicLibraries: sampleLibraries,
    }),
    false
  );
  assert.equal(
    canUserAccessMediaFilename(listener1, 's2.wav', {
      songs: allSongsWithSecret,
      albums: sampleAlbums,
      musicLibraries: sampleLibraries,
    }),
    true
  );
  assert.equal(
    canUserAccessMediaFilename(listener2, 's4.wav', {
      songs: allSongsWithSecret,
      albums: [...sampleAlbums, exclusiveAlbum],
      musicLibraries: sampleLibraries,
    }),
    false
  );
  assert.equal(
    canUserAccessMediaFilename(listener2, 'secret-cover.jpg', {
      songs: allSongsWithSecret,
      albums: [...sampleAlbums, exclusiveAlbum],
      musicLibraries: sampleLibraries,
    }),
    false
  );
  assert.equal(
    canUserAccessMediaFilename(adminUser, 's4.wav', {
      songs: allSongsWithSecret,
      albums: [...sampleAlbums, exclusiveAlbum],
      musicLibraries: sampleLibraries,
    }),
    true
  );
  assert.equal(canUserAccessSong(listener2, { libraryIds: ['lib-admin-only'] }, sampleLibraries), false);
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
  assert.equal(dbState.users[0].settings?.autoplay, true);
  assert.equal(dbState.albums.length, 0);
  assert.equal(dbState.songs.length, 0);
  assert.equal(dbState.collections.length, 0);
  assert.equal(dbState.musicLibraries.length, 0);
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

import {
  appendToQueue,
  clearUpcomingQueue,
  cycleRepeatMode,
  getUniqueArtists,
  insertPlayNext,
  moveQueueItem,
  pickNextTrack,
  removeFromQueue,
  sortSongs,
} from './playbackQueue';
import {
  EQ_PRESETS,
  clampEqGain,
  findMatchingPresetId,
  normalizeEqualizerState,
} from './audioEqualizer';

test('playbackQueue supports play-next, append, reorder, remove, clear-upcoming, 3-mode repeat, and history-aware shuffle', () => {
  const baseQueue = [sampleSongs[0], sampleSongs[1], sampleSongs[2]];

  // Play Next inserts right after currently playing track and deduplicates upcoming copies
  const afterNext = insertPlayNext(baseQueue, 's-1', sampleSongs[2]);
  assert.deepEqual(
    afterNext.map((s) => s.id),
    ['s-1', 's-3', 's-2']
  );

  // Append moves/adds song to end of upcoming queue
  const afterAppend = appendToQueue(afterNext, 's-1', sampleSongs[3]);
  assert.deepEqual(
    afterAppend.map((s) => s.id),
    ['s-1', 's-3', 's-2', 's-4']
  );

  // Move & remove items
  const reordered = moveQueueItem(afterAppend, 3, 1);
  assert.deepEqual(
    reordered.map((s) => s.id),
    ['s-1', 's-4', 's-3', 's-2']
  );
  const removed = removeFromQueue(reordered, 2);
  assert.deepEqual(
    removed.map((s) => s.id),
    ['s-1', 's-4', 's-2']
  );

  // Clear upcoming keeps current song playing
  const cleared = clearUpcomingQueue(removed, 's-1');
  assert.deepEqual(
    cleared.map((s) => s.id),
    ['s-1']
  );

  // Repeat mode cycling: off -> all -> one -> off
  assert.equal(cycleRepeatMode('off'), 'all');
  assert.equal(cycleRepeatMode('all'), 'one');
  assert.equal(cycleRepeatMode('one'), 'off');

  // Sequential end-of-queue behavior
  assert.equal(
    pickNextTrack(baseQueue, 's-3', { shuffle: false, repeatMode: 'off', manualAdvance: false }),
    null
  );
  assert.equal(
    pickNextTrack(baseQueue, 's-3', { shuffle: false, repeatMode: 'all', manualAdvance: false })?.id,
    's-1'
  );
  assert.equal(
    pickNextTrack(baseQueue, 's-2', { shuffle: false, repeatMode: 'one', manualAdvance: false })?.id,
    's-2'
  );
  assert.equal(
    pickNextTrack(baseQueue, 's-2', { shuffle: false, repeatMode: 'one', manualAdvance: true })?.id,
    's-3'
  );

  // Shuffle avoids recently played songs until exhausted
  const picked = pickNextTrack(baseQueue, 's-1', {
    shuffle: true,
    repeatMode: 'off',
    recentHistoryIds: ['s-1', 's-2'],
    manualAdvance: false,
    rng: () => 0,
  });
  assert.equal(picked?.id, 's-3');

  // Sorting & artist aggregation
  assert.deepEqual(
    sortSongs(sampleSongs.slice(0, 4), 'popular').map((s) => s.id),
    ['s-3', 's-1', 's-2', 's-4']
  );
  assert.deepEqual(
    sortSongs(sampleSongs.slice(0, 4), 'title').map((s) => s.id),
    ['s-1', 's-4', 's-3', 's-2']
  );

  const artists = getUniqueArtists(sampleSongs.slice(0, 4), sampleAlbums);
  assert.equal(artists.length, 2);
  assert.equal(artists[0].name, 'Milo Brenner');
  assert.equal(artists[0].songCount, 2);
  assert.equal(artists[0].totalPlayCount, 28);
});

test('audioEqualizer clamps dB gains, normalizes stored state, and detects presets', () => {
  assert.equal(clampEqGain(20), 12);
  assert.equal(clampEqGain(-18.4), -12);
  assert.equal(clampEqGain(3.26), 3.5);
  assert.equal(clampEqGain(Number.NaN), 0);

  const normalized = normalizeEqualizerState({
    enabled: true,
    presetId: 'bass',
    gains: [15, -14, 1.2, 0, 2.7],
  });
  assert.equal(normalized.enabled, true);
  assert.deepEqual(normalized.gains, [12, -12, 1, 0, 2.5]);

  const vocalPreset = EQ_PRESETS.find((p) => p.id === 'vocal');
  assert.ok(vocalPreset);
  assert.equal(findMatchingPresetId([...vocalPreset.gains]), 'vocal');
  assert.equal(findMatchingPresetId([1, 2, 3, 4, 5]), 'custom');
});

test('decodeLyricsBytes handles UTF-8 BOM, UTF-16 LE BOM, and legacy Windows-1252 umlauts', () => {
  // UTF-8 with BOM
  const utf8Bom = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('[00:01.00]Über den Dächern', 'utf-8'),
  ]);
  assert.equal(decodeLyricsBytes(utf8Bom), '[00:01.00]Über den Dächern');

  // UTF-16 LE with BOM
  const utf16LeBom = Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from('[00:02.50]Straße im Regen', 'utf16le'),
  ]);
  assert.equal(decodeLyricsBytes(utf16LeBom), '[00:02.50]Straße im Regen');

  // Windows-1252 / Latin-1 bytes for "Nächte & Grüße" (ä=0xE4, ü=0xFC, ß=0xDF)
  const win1252 = Uint8Array.from([
    ...Array.from('[00:03.00]N').map((c) => c.charCodeAt(0)),
    0xe4,
    ...Array.from('chte & Gr').map((c) => c.charCodeAt(0)),
    0xfc,
    0xdf,
    0x65,
  ]);
  assert.equal(decodeLyricsBytes(win1252), '[00:03.00]Nächte & Grüße');
});

test('enhanced LRC parser applies [offset], parses [hh:mm:ss.xx], decodes HTML entities, groups bilingual lines, and preserves instrumental breaks', () => {
  const complexLrc = [
    '[offset:+500]',
    '[00:02.50]Don&apos;t stop &amp; keep moving',
    '[00:02.50]Hör nicht auf &amp; bleib in Bewegung',
    '[00:10.00]',
    '［00:18,25］Fullwidth &amp; Komma',
    '[01:02:05.50]Lange Aufnahme',
  ].join('\n');

  const parsed = parseLyrics(complexLrc);
  assert.equal(parsed.isSynced, true);
  assert.equal(parsed.offsetMs, 500);
  assert.equal(parsed.lines.length, 4);

  // [offset:+500] shifts timestamps 0.5s earlier
  assert.equal(parsed.lines[0].timeSec, 2.0);
  assert.equal(parsed.lines[0].text, "Don't stop & keep moving");
  assert.deepEqual(parsed.lines[0].secondaryTexts, ['Hör nicht auf & bleib in Bewegung']);

  // Empty timestamp between vocals becomes an instrumental break marker
  assert.equal(parsed.lines[1].isInstrumental, true);
  assert.equal(parsed.lines[1].timeSec, 9.5);

  // Fullwidth brackets + comma decimals normalized
  assert.equal(parsed.lines[2].timeSec, 17.75);
  assert.equal(parsed.lines[2].text, 'Fullwidth & Komma');

  // [hh:mm:ss.xx] parsed accurately (62m 5.5s - 0.5s offset = 3725s)
  assert.equal(parsed.lines[3].timeSec, 3725);
  assert.equal(parsed.lines[3].text, 'Lange Aufnahme');

  // User shift delays or advances active line lookup
  assert.equal(getActiveLyricIndex(parsed.lines, 2.1, 0), 0);
  assert.equal(getActiveLyricIndex(parsed.lines, 2.1, 1.0), -1);
  assert.equal(getActiveLyricIndex(parsed.lines, 3.1, 1.0), 0);
});

test('Dump-Upload duplicate detection matches existing songs cleanly without false positives across artists', () => {
  const catalog = [
    { id: 's-1', artist: 'Klara Vogt', title: 'Betonlicht', durationSec: 195 },
    { id: 's-2', artist: 'Café Nord', title: "Don't Wait", durationSec: 210 },
    { id: 's-3', artist: 'Unbekannter Interpret', title: 'Rohschnitt Demo', durationSec: 140 },
  ];

  // Exact + case/punctuation/diacritic/apostrophe variants match
  assert.equal(
    findMatchingExistingSong({ artist: 'klara_vogt', title: 'BETONLICHT' }, catalog)?.id,
    's-1'
  );
  assert.equal(
    findMatchingExistingSong({ artist: 'Cafe Nord', title: 'Don’t Wait!' }, catalog)?.id,
    's-2'
  );

  // Different artist with same title must NOT collide
  assert.equal(
    findMatchingExistingSong({ artist: 'Anderer Artist', title: 'Betonlicht' }, catalog),
    null
  );

  // Artistless tracks match only artistless tracks with compatible duration
  assert.equal(
    findMatchingExistingSong(
      { artist: 'Unbekannter Interpret', title: 'Rohschnitt_Demo', durationSec: 141 },
      catalog
    )?.id,
    's-3'
  );
  assert.equal(
    findMatchingExistingSong(
      { artist: 'Unbekannter Interpret', title: 'Rohschnitt Demo', durationSec: 240 },
      catalog
    ),
    null
  );

  // Batch duplicate signature normalizes consistently
  assert.equal(
    buildDumpDuplicateSignature('Klara Vogt', 'Betonlicht'),
    buildDumpDuplicateSignature('klara_vogt', 'Betonlicht!')
  );
});

test('LRC A2-Extension (Enhanced LRC) preserves word/syllable timestamps, repairs malformed tags, and resolves active words', () => {
  const a2Lrc = [
    '[offset:+200]',
    '[00:10.00][01:10.00]<<00:10,00>><00:10.00>Hallo ＜00:10.50＞Welt<00:11.10>',
    '[00:20.00]Win<00:20.30>ter<00:20.60>nacht',
  ].join('\n');

  // Repair fixes nested/comma/fullwidth/duplicate tags while KEEPING valid A2 `<mm:ss.xx>` tags
  const normalized = normalizeLyricsText(a2Lrc);
  assert.ok(normalized.includes('<00:10.00>Hallo <00:10.50>Welt<00:11.10>'));
  assert.ok(normalized.includes('Win<00:20.30>ter<00:20.60>nacht'));

  const parsed = parseLyrics(a2Lrc);
  assert.equal(parsed.isSynced, true);
  assert.equal(parsed.isEnhanced, true);
  assert.equal(parsed.lines.length, 3);

  // First occurrence of chorus: offset +200ms shifts all timestamps -0.2s
  const line0 = parsed.lines[0];
  assert.equal(line0.text, 'Hallo Welt');
  assert.ok(line0.words);
  assert.equal(line0.words.length, 2);
  assert.equal(line0.words[0].text, 'Hallo ');
  assert.equal(Math.round(line0.words[0].timeSec * 100), 980);
  assert.equal(Math.round((line0.words[0].endTimeSec ?? 0) * 100), 1030);
  assert.equal(line0.words[1].text, 'Welt');
  assert.equal(Math.round(line0.words[1].timeSec * 100), 1030);
  assert.equal(Math.round((line0.words[1].endTimeSec ?? 0) * 100), 1090);

  // Syllable-level line preserves exact word join without stray spaces
  const line1 = parsed.lines[1];
  assert.equal(line1.text, 'Winternacht');
  assert.deepEqual(
    line1.words?.map((w) => w.text),
    ['Win', 'ter', 'nacht']
  );
  assert.equal(Math.round((line1.words?.[0].timeSec ?? 0) * 100), 1980);
  assert.equal(Math.round((line1.words?.[1].timeSec ?? 0) * 100), 2010);
  assert.equal(Math.round((line1.words?.[2].timeSec ?? 0) * 100), 2040);

  // Second occurrence of multi-timestamp chorus shifts A2 word timestamps by +60s
  const line2 = parsed.lines[2];
  assert.equal(line2.text, 'Hallo Welt');
  assert.equal(Math.round((line2.words?.[0].timeSec ?? 0) * 100), 6980);
  assert.equal(Math.round((line2.words?.[1].timeSec ?? 0) * 100), 7030);

  // Active word lookup with and without user timing shift
  assert.equal(getActiveWordIndex(line0.words, 9.5), -1);
  assert.equal(getActiveWordIndex(line0.words, 9.9), 0);
  assert.equal(getActiveWordIndex(line0.words, 10.4), 1);
  assert.equal(getActiveWordIndex(line0.words, 10.4, 0.5), 0);
});




