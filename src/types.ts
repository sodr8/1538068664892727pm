export type UserRole = 'admin' | 'listener';
export type UserStatus = 'active' | 'suspended';
export type SongRequestStatus = 'pending' | 'approved' | 'uploaded' | 'rejected';

export interface PlayHistoryEntry {
  songId: string;
  playedAt: string;
  count: number;
}

export interface UserSettings {
  theme: 'dark' | 'light';
  autoplay: boolean;
  defaultVolume: number; // 0.05 .. 1.0
  defaultShuffle: boolean;
  defaultRepeat: boolean;
  compactMode: boolean;
  showAudioSpecs: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  settings?: UserSettings;
  favoriteSongIds: string[];
  playHistory: PlayHistoryEntry[];
  createdAt: string;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  releaseYear: number;
  coverUrl: string;
  accentHue: string;
  description: string;
  trackOrder: string[];
}

export interface MusicLibrary {
  id: string;
  name: string;
  description: string;
  visibility: 'all' | 'restricted';
  allowedUserIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  albumId: string;
  trackNumber: number;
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
  /** Admin-only logical partition IDs; empty/omitted means Hauptspeicher (Standard) */
  libraryIds?: string[];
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
  referenceUrl: string;
  note: string;
  status: SongRequestStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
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
  /** Only populated for admin users; never exposed to listeners */
  musicLibraries?: MusicLibrary[];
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
