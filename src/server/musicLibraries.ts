import type { Album, MusicLibrary, Song, User, UserSettings } from '../types';
import type { DatabaseState } from './seedData';

export const DEFAULT_USER_SETTINGS: UserSettings = {
  theme: 'dark',
  autoplay: true,
  defaultVolume: 0.85,
  defaultShuffle: false,
  defaultRepeat: false,
  compactMode: false,
  showAudioSpecs: true,
};

export function normalizeUserSettings(
  input?: Partial<UserSettings> | null,
  fallback: UserSettings = DEFAULT_USER_SETTINGS
): UserSettings {
  const theme = input?.theme === 'light' || input?.theme === 'dark' ? input.theme : fallback.theme;
  const autoplay = typeof input?.autoplay === 'boolean' ? input.autoplay : fallback.autoplay;
  const rawVolume =
    typeof input?.defaultVolume === 'number' && Number.isFinite(input.defaultVolume)
      ? input.defaultVolume
      : fallback.defaultVolume;
  const defaultVolume = Math.round(Math.min(1, Math.max(0.05, rawVolume)) * 100) / 100;
  const defaultShuffle =
    typeof input?.defaultShuffle === 'boolean' ? input.defaultShuffle : fallback.defaultShuffle;
  const defaultRepeat =
    typeof input?.defaultRepeat === 'boolean' ? input.defaultRepeat : fallback.defaultRepeat;
  const compactMode =
    typeof input?.compactMode === 'boolean' ? input.compactMode : fallback.compactMode;
  const showAudioSpecs =
    typeof input?.showAudioSpecs === 'boolean' ? input.showAudioSpecs : fallback.showAudioSpecs;

  return {
    theme,
    autoplay,
    defaultVolume,
    defaultShuffle,
    defaultRepeat,
    compactMode,
    showAudioSpecs,
  };
}

/**
 * Determines whether a user can see/play a song based on Admin-only Musiksammlungen.
 * - Admins can access all songs.
 * - Songs with no active assigned Musiksammlungen belong to Hauptspeicher (Standard) and are visible to all authenticated users.
 * - Songs assigned to 1+ Musiksammlungen are visible to a listener if at least one assigned library grants access.
 */
export function canUserAccessSong(
  user: Pick<User, 'id' | 'role'>,
  song: Pick<Song, 'libraryIds'>,
  libraries: MusicLibrary[]
): boolean {
  if (user.role === 'admin') return true;
  const assignedIds = Array.isArray(song.libraryIds) ? song.libraryIds : [];
  if (assignedIds.length === 0) return true;

  const libMap = new Map<string, MusicLibrary>();
  for (const lib of libraries) {
    libMap.set(lib.id, lib);
  }

  const activeLibraries = assignedIds
    .map((id) => libMap.get(id))
    .filter((lib): lib is MusicLibrary => Boolean(lib));

  // If all referenced libraries were deleted, fall back cleanly to Hauptspeicher (Standard)
  if (activeLibraries.length === 0) return true;

  return activeLibraries.some(
    (lib) => lib.visibility === 'all' || lib.allowedUserIds.includes(user.id)
  );
}

/**
 * Returns songs visible to the given user.
 * For non-admin users, `libraryIds` is completely stripped so Musiksammlungen never manifest for listeners.
 */
export function filterSongsForUser(
  user: Pick<User, 'id' | 'role'>,
  songs: Song[],
  libraries: MusicLibrary[],
  includeLibraryIdsForAdmin: boolean
): Song[] {
  const validLibIds = new Set(libraries.map((l) => l.id));
  const out: Song[] = [];

  for (const song of songs) {
    if (!canUserAccessSong(user, song, libraries)) continue;
    const { libraryIds, ...rest } = song;
    if (includeLibraryIdsForAdmin && user.role === 'admin') {
      const cleanedIds = Array.isArray(libraryIds)
        ? Array.from(new Set(libraryIds.filter((id) => validLibIds.has(id))))
        : [];
      out.push({ ...rest, libraryIds: cleanedIds });
    } else {
      out.push({ ...rest });
    }
  }

  return out;
}

/**
 * Filters albums for the given user:
 * - Admins see all albums.
 * - Listeners see albums that either have 0 songs in the entire catalog (empty album) or have at least 1 visible song.
 * - `trackOrder` is filtered to only visible song IDs.
 */
export function filterAlbumsForUser(
  user: Pick<User, 'id' | 'role'>,
  albums: Album[],
  allSongs: Song[],
  libraries: MusicLibrary[]
): Album[] {
  if (user.role === 'admin') return albums;

  const visibleSongIds = new Set(
    allSongs.filter((s) => canUserAccessSong(user, s, libraries)).map((s) => s.id)
  );
  const songsByAlbumTotal = new Map<string, number>();
  const songsByAlbumVisible = new Map<string, number>();

  for (const song of allSongs) {
    if (!song.albumId) continue;
    songsByAlbumTotal.set(song.albumId, (songsByAlbumTotal.get(song.albumId) ?? 0) + 1);
    if (visibleSongIds.has(song.id)) {
      songsByAlbumVisible.set(song.albumId, (songsByAlbumVisible.get(song.albumId) ?? 0) + 1);
    }
  }

  return albums
    .filter((album) => {
      const total = songsByAlbumTotal.get(album.id) ?? 0;
      if (total === 0) return true;
      return (songsByAlbumVisible.get(album.id) ?? 0) > 0;
    })
    .map((album) => ({
      ...album,
      trackOrder: album.trackOrder.filter((id) => visibleSongIds.has(id)),
    }));
}

/**
 * Authorizes access to a `/media/<filename>` asset for authenticated users.
 * Enforces Musiksammlung user restrictions on both audio tracks and extracted cover art.
 */
export function canUserAccessMediaFilename(
  user: Pick<User, 'id' | 'role'>,
  filename: string,
  state: Pick<DatabaseState, 'songs' | 'albums' | 'musicLibraries'>
): boolean {
  if (user.role === 'admin') return true;
  const normalizedName = filename.split('?')[0].replace(/^\/+/, '');
  const targetMediaUrl = `/media/${normalizedName}`;

  const matchingSongs = state.songs.filter(
    (s) => s.audioUrl === targetMediaUrl || s.coverUrl === targetMediaUrl
  );
  if (matchingSongs.length > 0) {
    return matchingSongs.some((song) => canUserAccessSong(user, song, state.musicLibraries));
  }

  const matchingAlbums = state.albums.filter((a) => a.coverUrl === targetMediaUrl);
  if (matchingAlbums.length > 0) {
    const visibleAlbums = filterAlbumsForUser(
      user,
      matchingAlbums,
      state.songs,
      state.musicLibraries
    );
    return visibleAlbums.length > 0;
  }

  return true;
}
