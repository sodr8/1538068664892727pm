import type { Album, Collection, MusicLibrary, Song, SongRequest } from '../types';
import type { SynthTrackSpec } from './audioSynth';
import type { StoredUser } from './auth';

export interface DatabaseState {
  users: StoredUser[];
  albums: Album[];
  songs: Song[];
  collections: Collection[];
  songRequests: SongRequest[];
  musicLibraries: MusicLibrary[];
  systemSettings?: {
    githubRepo?: string;
  };
}

// No demo audio tracks shipped by default; library starts completely clean
export const SEED_AUDIO_SPECS: SynthTrackSpec[] = [];

export const LEGACY_DEMO_ALBUM_IDS = new Set([
  'alb-nachtschicht',
  'alb-kaltes-licht',
  'alb-analog-herz',
  'alb-stadtregen',
  'alb-sommerstudio',
]);

export const LEGACY_DEMO_SONG_IDS = new Set([
  's-1',
  's-2',
  's-3',
  's-4',
  's-5',
  's-6',
  's-7',
  's-8',
  's-9',
  's-10',
]);

export const LEGACY_DEMO_COLLECTION_IDS = new Set(['col-admin-1']);

export interface AdminSeedOptions {
  name?: string;
  email?: string;
  passwordHash?: string;
}

export function createInitialDatabaseState(adminSeed?: AdminSeedOptions): DatabaseState {
  const users: StoredUser[] = [
    {
      id: 'u-admin',
      name: adminSeed?.name?.trim() || 'admin',
      email: adminSeed?.email?.trim().toLowerCase() || 'admin@pizzaschleppa.local',
      role: 'admin',
      status: 'active',
      settings: {
        theme: 'dark',
        autoplay: true,
        defaultVolume: 0.85,
        defaultShuffle: false,
        defaultRepeat: false,
        compactMode: false,
        showAudioSpecs: true,
      },
      favoriteSongIds: [],
      playHistory: [],
      createdAt: new Date().toISOString(),
      passwordHash: adminSeed?.passwordHash,
    },
  ];

  const albums: Album[] = [];
  const songs: Song[] = [];
  const collections: Collection[] = [];
  const songRequests: SongRequest[] = [];
  const musicLibraries: MusicLibrary[] = [];

  return { users, albums, songs, collections, songRequests, musicLibraries };
}
