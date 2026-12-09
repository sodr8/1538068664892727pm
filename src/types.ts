export type UserRole = 'admin' | 'listener';
export type UserStatus = 'active' | 'suspended';
export type SongRequestStatus = 'pending' | 'approved' | 'uploaded' | 'rejected';

export interface PlayHistoryEntry {
  songId: string;
  playedAt: string;
  count: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  preferredGenres: string[];
  favoriteSongIds: string[];
  playHistory: PlayHistoryEntry[];
  createdAt: string;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  releaseYear: number;
  genre: string;
  coverUrl: string;
  accentHue: string;
  description: string;
  trackOrder: string[];
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  albumId: string;
  trackNumber: number;
  genre: string;
  moods: string[];
  bpm: number;
  musicalKey: string;
  durationSec: number;
  audioUrl: string;
  audioFormat?: string;
  sampleRateHz?: number;
  bitDepth?: number;
  coverUrl?: string;
  lyrics: string;
  explicit: boolean;
  playCount: number;
  uploadedBy: string;
  createdAt: string;
}

export interface Collection {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  isPrivate: boolean;
  songIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SongRequest {
  id: string;
  requestedById: string;
  requestedByName: string;
  title: string;
  artist: string;
  albumHint: string;
  genre: string;
  referenceUrl: string;
  note: string;
  status: SongRequestStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalizedPlaylist {
  id: string;
  title: string;
  subtitle: string;
  reason: string;
  matchScore: number;
  dominantGenres: string[];
  songIds: string[];
  coverUrl: string;
}

export interface TasteProfile {
  topGenres: { genre: string; weight: number }[];
  topMoods: { mood: string; weight: number }[];
  averageBpm: number;
  favoriteCount: number;
  totalPlays: number;
}

export interface BootstrapPayload {
  currentUser: User | null;
  requiresAdminSetup: boolean;
  mediaToken?: string;
  users: User[];
  albums: Album[];
  songs: Song[];
  collections: Collection[];
  songRequests: SongRequest[];
  personalizedPlaylists: PersonalizedPlaylist[];
  tasteProfile: TasteProfile;
}

export interface AuthSessionResponse {
  token: string;
  bootstrap: BootstrapPayload;
}
