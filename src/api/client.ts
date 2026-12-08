import type { Album, BootstrapPayload, Collection, Song, SongRequest, SongRequestStatus, User, UserRole, UserStatus } from '../types';

async function handleJsonResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = typeof data?.error === 'string' ? data.error : `Anfrage fehlgeschlagen (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function fetchBootstrap(userId?: string): Promise<BootstrapPayload> {
  const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  const res = await fetch(`/api/bootstrap${qs}`);
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function switchUserAccount(userId: string): Promise<BootstrapPayload> {
  const res = await fetch('/api/auth/switch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function toggleFavoriteSong(userId: string, songId: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}/favorites/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ songId }),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function recordSongPlay(userId: string, songId: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}/play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ songId }),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function updateUserPreferences(
  userId: string,
  preferredGenres: string[]
): Promise<BootstrapPayload> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}/preferences`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ preferredGenres }),
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function createCollection(payload: {
  ownerId: string;
  name: string;
  description?: string;
  songIds?: string[];
}): Promise<{ collection: Collection; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/collections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ collection: Collection; bootstrap: BootstrapPayload }>(res);
}

export async function deleteCollection(collectionId: string): Promise<BootstrapPayload> {
  const res = await fetch(`/api/collections/${encodeURIComponent(collectionId)}`, {
    method: 'DELETE',
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function uploadSong(formData: FormData): Promise<{ song: Song; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/songs/upload', {
    method: 'POST',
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
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lyrics, actorId }),
  });
  return handleJsonResponse<{ song: Song; bootstrap: BootstrapPayload }>(res);
}

export async function deleteSong(songId: string, actorId?: string): Promise<BootstrapPayload> {
  const qs = actorId ? `?actorId=${encodeURIComponent(actorId)}` : '';
  const res = await fetch(`/api/songs/${encodeURIComponent(songId)}${qs}`, {
    method: 'DELETE',
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function createAlbum(formData: FormData): Promise<{ album: Album; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/albums', {
    method: 'POST',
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ album: Album; bootstrap: BootstrapPayload }>(res);
}

export async function deleteAlbum(albumId: string, actorId?: string): Promise<BootstrapPayload> {
  const qs = actorId ? `?actorId=${encodeURIComponent(actorId)}` : '';
  const res = await fetch(`/api/albums/${encodeURIComponent(albumId)}${qs}`, {
    method: 'DELETE',
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function createUser(payload: {
  name: string;
  email: string;
  role: UserRole;
  preferredGenres: string[];
  actorId?: string;
}): Promise<{ user: User; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ user: User; bootstrap: BootstrapPayload }>(res);
}

export async function updateUser(
  userId: string,
  payload: {
    name?: string;
    email?: string;
    role?: UserRole;
    status?: UserStatus;
    preferredGenres?: string[];
    actorId?: string;
  }
): Promise<{ user: User; bootstrap: BootstrapPayload }> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ user: User; bootstrap: BootstrapPayload }>(res);
}

export async function deleteUser(userId: string, actorId?: string): Promise<BootstrapPayload> {
  const qs = actorId ? `?actorId=${encodeURIComponent(actorId)}` : '';
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}${qs}`, {
    method: 'DELETE',
  });
  return handleJsonResponse<BootstrapPayload>(res);
}

export async function createSongRequest(payload: {
  requestedById: string;
  title: string;
  artist: string;
  albumHint?: string;
  genre?: string;
  referenceUrl?: string;
  note?: string;
}): Promise<{ songRequest: SongRequest; bootstrap: BootstrapPayload }> {
  const res = await fetch('/api/song-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJsonResponse<{ songRequest: SongRequest; bootstrap: BootstrapPayload }>(res);
}

export async function deleteSongRequest(requestId: string, actorId?: string): Promise<BootstrapPayload> {
  const qs = actorId ? `?actorId=${encodeURIComponent(actorId)}` : '';
  const res = await fetch(`/api/song-requests/${encodeURIComponent(requestId)}${qs}`, {
    method: 'DELETE',
  });
  return handleJsonResponse<BootstrapPayload>(res);
}
