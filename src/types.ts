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

export interface UpdateHistoryItem {
  timestamp: string;
  action: 'install' | 'rollback';
  fromVersion: string;
  toVersion: string;
  source: string;
  status: 'success' | 'rolled_back' | 'failed';
  message?: string;
}

export interface SystemUpdateState {
  status: 'idle' | 'restarting' | 'updated' | 'rolled_back' | 'failed';
  lastCheckedAt?: string;
  lastUpdatedAt?: string;
  targetVersion?: string;
  previousVersion?: string;
  rolledBackFrom?: string;
  errorMessage?: string;
  history: UpdateHistoryItem[];
}

export interface SystemStatusResponse {
  version: string;
  commit: string;
  isHotUpdated: boolean;
  installedAt?: string;
  updateSource?: string;
  uptimeSec: number;
  nodeVersion: string;
  managedRestart: boolean;
  backupAvailable: boolean;
  githubRepo: string;
  githubRepoLocked: boolean;
  hasGithubToken: boolean;
  updateState: SystemUpdateState;
}

export interface GithubReleaseEntry {
  tagName: string;
  version: string;
  name: string;
  publishedAt: string;
  prerelease: boolean;
  body: string;
  htmlUrl: string;
  hasBundleAsset: boolean;
  bundleName?: string;
  bundleSizeBytes?: number;
  hasChecksumAsset: boolean;
  isNewer: boolean;
  isCurrent: boolean;
}

export interface SystemUpdateCheckResponse {
  repo: string;
  currentVersion: string;
  hasUpdate: boolean;
  latestInstallable: GithubReleaseEntry | null;
  releases: GithubReleaseEntry[];
  checkedAt: string;
}

export interface SystemUpdateApplyResponse {
  ok: boolean;
  targetVersion: string;
  restarting: boolean;
  managedRestart: boolean;
  backupAvailable: boolean;
  message: string;
}

