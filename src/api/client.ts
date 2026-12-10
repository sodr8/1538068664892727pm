import type {
  Album,
  AuthSessionResponse,
  BootstrapPayload,
  Collection,
  MusicLibrary,
  Song,
  SongRequest,
  SongRequestStatus,
  SystemStatusResponse,
  SystemUpdateApplyResponse,
  SystemUpdateCheckResponse,
  User,
  UserRole,
  UserSettings,
  UserStatus,
} from '../types';

// Keep auth & media tokens strictly in JS memory (never in localStorage or sessionStorage)
let memoryAuthToken: string | null = null;
let memoryMediaToken: string | null = null;

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token && token.trim() ? token.trim() : null;
}

export function setMediaToken(token: string | null | undefined): void {
  memoryMediaToken = token && token.trim() ? token.trim() : null;
}

export function clearAuthToken(): void {
  memoryAuthToken = null;
  memoryMediaToken = null;
}

export function resolveMediaUrl(url?: string): string | undefined {
  if (!url) return url;
  if (!url.startsWith('/media/') || !memoryMediaToken) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}mt=${encodeURIComponent(memoryMediaToken)}`;
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }
  return headers;
}

function syncMediaTokenFromResponse(data: unknown): void {
  if (!data || typeof data !== 'object') return;
  const record = data as { mediaToken?: unknown; bootstrap?: { mediaToken?: unknown } };
  if (typeof record.mediaToken === 'string') {
    setMediaToken(record.mediaToken);
  } else if (record.bootstrap && typeof record.bootstrap.mediaToken === 'string') {
    setMediaToken(record.bootstrap.mediaToken);
  }
}

async function handleJsonResponse<T>(res: Response, clearTokenOn401 = true): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && clearTokenOn401) {
      clearAuthToken();
    }
    const message = typeof data?.error === 'string' ? data.error : `Anfrage fehlgeschlagen (${res.status})`;
    throw new Error(message);
  }
  syncMediaTokenFromResponse(data);
  return data as T;
}

export async function fetchBootstrap(): Promise<BootstrapPayload> {
  const res = await fetch('/api/bootstrap', {
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function setupAdminAccount(payload: {
  username: string;
  email?: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/setup-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await handleJsonResponse<AuthSessionResponse>(res, false);
  setAuthToken(data.token);
  setMediaToken(data.bootstrap.mediaToken);
  return data;
}

export async function loginAccount(payload: {
  identifier: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await handleJsonResponse<AuthSessionResponse>(res, false);
  setAuthToken(data.token);
  setMediaToken(data.bootstrap.mediaToken);
  return data;
}

export async function logoutAccount(): Promise<BootstrapPayload> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: buildAuthHeaders(),
    });
  } finally {
    clearAuthToken();
  }
  return fetchBootstrap();
}

export async function toggleFavoriteSong(userId: string, songId: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}/favorites/toggle`, {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ songId }),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function recordSongPlay(userId: string, songId: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}/play`, {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ songId }),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function updateUserSettings(
  userId: string,
  payload: {
    name?: string;
    currentPassword?: string;
    newPassword?: string;
    settings?: Partial<UserSettings>;
  }
): Promise<BootstrapPayload> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}/settings`, {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function createCollection(payload: {
  ownerId?: string;
  name: string;
  description?: string;
  songIds?: string[];
}): Promise<{ collection: Collection; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/collections', {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ collection: Collection; bootstrap: BootstrapPayload }>(res);
}

export async function updateCollection(
  collectionId: string,
  payload: {
    name?: string;
    description?: string;
    addSongId?: string;
    removeSongId?: string;
    songIds?: string[];
  }
): Promise<{ collection: Collection; bootstrap: BootstrapPayload }> {
  const res = await fetch(`/api/collections/${encodeURIComponent(collectionId)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ collection: Collection; bootstrap: BootstrapPayload }>(res);
}

export async function deleteCollection(collectionId: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/collections/${encodeURIComponent(collectionId)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function uploadSong(formData: FormData): Promise<{ song: Song; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/songs/upload', {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: formData,
  });
  return handleJsonResponse<{ song: Song; bootstrap: BootstrapPayload }>(res);
}

export async function updateSong(
  songId: string,
  payload: Partial<Song> & { actorId?: string }
): Promise<{ song: Song; bootstrap: BootstrapPayload }> {
  const res = await fetch(`/api/songs/${encodeURIComponent(songId)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ song: Song; bootstrap: BootstrapPayload }>(res);
}

export async function updateSongLyrics(
  songId: string,
  lyrics: string,
  actorId?: string
): Promise<{ song: Song; bootstrap: BootstrapPayload }> {
  const res = await fetch(`/api/songs/${encodeURIComponent(songId)}/lyrics`, {
    method: 'PUT',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ lyrics, actorId }),
  });
  return handleJsonResponse<{ song: Song; bootstrap: BootstrapPayload }>(res);
}

export async function uploadSongLyricsFile(
  songId: string,
  lrcFile: File
): Promise<{ song: Song; bootstrap: BootstrapPayload }> {
  const fd = new FormData();
  fd.append('lrcFile', lrcFile);
  const res = await fetch(`/api/songs/${encodeURIComponent(songId)}/lyrics`, {
    method: 'PUT',
    headers: buildAuthHeaders(),
    body: fd,
  });
  return handleJsonResponse<{ song: Song; bootstrap: BootstrapPayload }>(res);
}

export async function deleteSong(songId: string, _actorId?: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/songs/${encodeURIComponent(songId)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function createAlbum(formData: FormData): Promise<{ album: Album; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/albums', {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: formData,
  });
  return handleJsonResponse<{ album: Album; bootstrap: BootstrapPayload }>(res);
}

export async function updateAlbum(
  albumId: string,
  payload: Partial<Album> & { actorId?: string }
): Promise<{ album: Album; bootstrap: BootstrapPayload }> {
  const res = await fetch(`/api/albums/${encodeURIComponent(albumId)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ album: Album; bootstrap: BootstrapPayload }>(res);
}

export async function deleteAlbum(albumId: string, _actorId?: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/albums/${encodeURIComponent(albumId)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function createMusicLibrary(payload: {
  name: string;
  description?: string;
  visibility?: 'all' | 'restricted';
  allowedUserIds?: string[];
  songIds?: string[];
}): Promise<{ library: MusicLibrary; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/libraries', {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ library: MusicLibrary; bootstrap: BootstrapPayload }>(res);
}

export async function updateMusicLibrary(
  libraryId: string,
  payload: {
    name?: string;
    description?: string;
    visibility?: 'all' | 'restricted';
    allowedUserIds?: string[];
    addSongId?: string;
    removeSongId?: string;
    songIds?: string[];
  }
): Promise<{ library: MusicLibrary; bootstrap: BootstrapPayload }> {
  const res = await fetch(`/api/libraries/${encodeURIComponent(libraryId)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ library: MusicLibrary; bootstrap: BootstrapPayload }>(res);
}

export async function deleteMusicLibrary(libraryId: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/libraries/${encodeURIComponent(libraryId)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function createUser(payload: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  actorId?: string;
}): Promise<{ user: User; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/users', {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ user: User; bootstrap: BootstrapPayload }>(res);
}

export async function updateUser(
  userId: string,
  payload: {
    name?: string;
    email?: string;
    password?: string;
    role?: UserRole;
    status?: UserStatus;
    actorId?: string;
  }
): Promise<{ user: User; bootstrap: BootstrapPayload }> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ user: User; bootstrap: BootstrapPayload }>(res);
}

export async function deleteUser(userId: string, _actorId?: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function createSongRequest(payload: {
  requestedById?: string;
  title: string;
  artist: string;
  albumHint?: string;
  referenceUrl?: string;
  note?: string;
}): Promise<{ songRequest: SongRequest; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/song-requests', {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ songRequest: SongRequest; bootstrap: BootstrapPayload }>(res);
}

export async function updateSongRequest(
  requestId: string,
  payload: { status?: SongRequestStatus; adminNote?: string; actorId?: string }
): Promise<{ songRequest: SongRequest; bootstrap: BootstrapPayload }> {
  const res = await fetch(`/api/song-requests/${encodeURIComponent(requestId)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ songRequest: SongRequest; bootstrap: BootstrapPayload }>(res);
}

export async function deleteSongRequest(requestId: string, _actorId?: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/song-requests/${encodeURIComponent(requestId)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function fetchSystemStatus(): Promise<SystemStatusResponse> {
  const res = await fetch('/api/system/status', {
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<SystemStatusResponse>(res);
}

export async function saveSystemSettings(payload: { githubRepo: string }): Promise<SystemStatusResponse> {
  const res = await fetch('/api/system/settings', {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<SystemStatusResponse>(res);
}

export async function checkSystemUpdates(): Promise<SystemUpdateCheckResponse> {
  const res = await fetch('/api/system/updates/check', {
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<SystemUpdateCheckResponse>(res);
}

export async function installGithubRelease(tagName: string): Promise<SystemUpdateApplyResponse> {
  const res = await fetch('/api/system/updates/install-release', {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ tagName }),
  });
  return handleJsonResponse<SystemUpdateApplyResponse>(res);
}

export async function uploadUpdateBundle(file: File): Promise<SystemUpdateApplyResponse> {
  const fd = new FormData();
  fd.append('updateFile', file);
  const res = await fetch('/api/system/updates/upload', {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: fd,
  });
  return handleJsonResponse<SystemUpdateApplyResponse>(res);
}

export async function rollbackSystemUpdate(): Promise<SystemUpdateApplyResponse> {
  const res = await fetch('/api/system/updates/rollback', {
    method: 'POST',
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<SystemUpdateApplyResponse>(res);
}

export async function restartSystemService(): Promise<SystemUpdateApplyResponse> {
  const res = await fetch('/api/system/restart', {
    method: 'POST',
    headers: buildAuthHeaders(),
  });
  return handleJsonResponse<SystemUpdateApplyResponse>(res);
}

export async function pingServerHealth(): Promise<{ ok: boolean; version?: string; commit?: string } | null> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; version?: string; commit?: string };
    return data.ok ? { ok: true, version: data.version, commit: data.commit } : null;
  } catch {
    return null;
  }
}

