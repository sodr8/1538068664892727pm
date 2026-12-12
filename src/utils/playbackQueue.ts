import type { Album, Song } from '../types';

export type RepeatMode = 'off' | 'all' | 'one';
export type TrackSortOption = 'newest' | 'title' | 'artist' | 'popular' | 'duration';

export interface ArtistSummary {
  name: string;
  songCount: number;
  albumCount: number;
  totalPlayCount: number;
  totalDurationSec: number;
  coverUrl?: string;
  accentHue: string;
}

export function normalizeArtistKey(name: string): string {
  return name.trim().toLocaleLowerCase('de');
}

/**
 * Inserts a song directly after the currently playing track in the queue.
 * Removes any duplicate occurrence in the upcoming portion so the queue stays tidy.
 */
export function insertPlayNext(queue: Song[], currentSongId: string | null, song: Song): Song[] {
  if (queue.length === 0) {
    return [song];
  }
  const currentIndex = currentSongId ? queue.findIndex((item) => item.id === currentSongId) : -1;
  if (currentIndex < 0) {
    const filtered = queue.filter((item) => item.id !== song.id);
    return [song, ...filtered];
  }
  if (queue[currentIndex].id === song.id) {
    return queue;
  }

  const head = queue.slice(0, currentIndex + 1);
  const tail = queue.slice(currentIndex + 1).filter((item) => item.id !== song.id);
  return [...head, song, ...tail];
}

/**
 * Appends a song to the end of the queue (deduplicating upcoming copies).
 */
export function appendToQueue(queue: Song[], currentSongId: string | null, song: Song): Song[] {
  if (queue.length === 0) {
    return [song];
  }
  const currentIndex = currentSongId ? queue.findIndex((item) => item.id === currentSongId) : -1;
  if (currentIndex < 0) {
    const filtered = queue.filter((item) => item.id !== song.id);
    return [...filtered, song];
  }

  const head = queue.slice(0, currentIndex + 1);
  const tail = queue.slice(currentIndex + 1).filter((item) => item.id !== song.id);
  return [...head, ...tail, song];
}

export function removeFromQueue(queue: Song[], index: number): Song[] {
  if (index < 0 || index >= queue.length) return queue;
  return [...queue.slice(0, index), ...queue.slice(index + 1)];
}

export function moveQueueItem(queue: Song[], fromIndex: number, toIndex: number): Song[] {
  if (
    fromIndex < 0 ||
    fromIndex >= queue.length ||
    toIndex < 0 ||
    toIndex >= queue.length ||
    fromIndex === toIndex
  ) {
    return queue;
  }
  const next = [...queue];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Clears all upcoming tracks after the currently playing song while keeping current playback intact.
 */
export function clearUpcomingQueue(queue: Song[], currentSongId: string | null): Song[] {
  if (!currentSongId) return [];
  const currentIndex = queue.findIndex((item) => item.id === currentSongId);
  if (currentIndex < 0) return [];
  return queue.slice(0, currentIndex + 1);
}

export interface PickNextOptions {
  shuffle: boolean;
  repeatMode: RepeatMode;
  recentHistoryIds?: string[];
  manualAdvance?: boolean;
  rng?: () => number;
}

/**
 * Resolves the next track to play considering repeat mode ('off' | 'all' | 'one'),
 * history-aware shuffle (avoids repeating tracks until pool is exhausted), and manual vs automatic advance.
 */
export function pickNextTrack(
  queue: Song[],
  currentSongId: string | null,
  options: PickNextOptions
): Song | null {
  if (queue.length === 0) return null;

  const { shuffle, repeatMode, recentHistoryIds = [], manualAdvance = false, rng = Math.random } = options;
  const currentIndex = currentSongId ? queue.findIndex((item) => item.id === currentSongId) : -1;
  const currentSong = currentIndex >= 0 ? queue[currentIndex] : null;

  if (!manualAdvance && repeatMode === 'one' && currentSong) {
    return currentSong;
  }

  if (shuffle) {
    if (queue.length === 1) {
      return repeatMode === 'off' && !manualAdvance ? null : queue[0];
    }

    const historySet = new Set(recentHistoryIds);
    const unplayedCandidates = queue.filter(
      (item) => item.id !== currentSongId && !historySet.has(item.id)
    );

    if (unplayedCandidates.length > 0) {
      const idx = Math.floor(rng() * unplayedCandidates.length);
      return unplayedCandidates[Math.min(idx, unplayedCandidates.length - 1)];
    }

    // All tracks in the queue have been heard in this shuffle cycle
    if (!manualAdvance && repeatMode === 'off') {
      return null;
    }

    const fallbackCandidates = queue.filter((item) => item.id !== currentSongId);
    const idx = Math.floor(rng() * fallbackCandidates.length);
    return fallbackCandidates[Math.min(idx, fallbackCandidates.length - 1)] ?? queue[0];
  }

  // Sequential mode
  if (currentIndex < 0) {
    return queue[0];
  }

  const nextIndex = currentIndex + 1;
  if (nextIndex < queue.length) {
    return queue[nextIndex];
  }

  // End of queue reached
  if (repeatMode === 'all' || (manualAdvance && queue.length > 1)) {
    return queue[0];
  }

  if (manualAdvance && queue.length === 1) {
    return queue[0];
  }

  return null;
}

export function cycleRepeatMode(mode: RepeatMode): RepeatMode {
  if (mode === 'off') return 'all';
  if (mode === 'all') return 'one';
  return 'off';
}

export function sortSongs(songs: Song[], sortBy: TrackSortOption): Song[] {
  const copy = [...songs];
  switch (sortBy) {
    case 'title':
      return copy.sort((a, b) => a.title.localeCompare(b.title, 'de', { sensitivity: 'base' }));
    case 'artist':
      return copy.sort((a, b) => {
        const artistCmp = a.artist.localeCompare(b.artist, 'de', { sensitivity: 'base' });
        if (artistCmp !== 0) return artistCmp;
        const albumCmp = a.albumId.localeCompare(b.albumId);
        if (albumCmp !== 0) return albumCmp;
        return (a.trackNumber || 0) - (b.trackNumber || 0);
      });
    case 'popular':
      return copy.sort((a, b) => {
        const diff = (b.playCount || 0) - (a.playCount || 0);
        if (diff !== 0) return diff;
        return a.title.localeCompare(b.title, 'de', { sensitivity: 'base' });
      });
    case 'duration':
      return copy.sort((a, b) => {
        const diff = (b.durationSec || 0) - (a.durationSec || 0);
        if (diff !== 0) return diff;
        return a.title.localeCompare(b.title, 'de', { sensitivity: 'base' });
      });
    case 'newest':
    default:
      return copy.sort((a, b) => {
        const timeDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        if (!Number.isNaN(timeDiff) && timeDiff !== 0) return timeDiff;
        return a.title.localeCompare(b.title, 'de', { sensitivity: 'base' });
      });
  }
}

export function getUniqueArtists(songs: Song[], albums: Album[]): ArtistSummary[] {
  const albumById = new Map(albums.map((a) => [a.id, a]));
  const map = new Map<
    string,
    {
      name: string;
      songCount: number;
      albumIds: Set<string>;
      totalPlayCount: number;
      totalDurationSec: number;
      coverUrl?: string;
      accentHue: string;
    }
  >();

  for (const song of songs) {
    const trimmed = song.artist.trim();
    if (!trimmed) continue;
    const key = normalizeArtistKey(trimmed);
    const album = albumById.get(song.albumId);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        name: trimmed,
        songCount: 1,
        albumIds: new Set(song.albumId ? [song.albumId] : []),
        totalPlayCount: song.playCount || 0,
        totalDurationSec: song.durationSec || 0,
        coverUrl: song.coverUrl || album?.coverUrl,
        accentHue: album?.accentHue || '#2563EB',
      });
    } else {
      existing.songCount += 1;
      if (song.albumId) existing.albumIds.add(song.albumId);
      existing.totalPlayCount += song.playCount || 0;
      existing.totalDurationSec += song.durationSec || 0;
      if (!existing.coverUrl) {
        existing.coverUrl = song.coverUrl || album?.coverUrl;
      }
    }
  }

  return Array.from(map.values())
    .map((item) => ({
      name: item.name,
      songCount: item.songCount,
      albumCount: item.albumIds.size,
      totalPlayCount: item.totalPlayCount,
      totalDurationSec: item.totalDurationSec,
      coverUrl: item.coverUrl,
      accentHue: item.accentHue,
    }))
    .sort((a, b) => {
      const plays = b.totalPlayCount - a.totalPlayCount;
      if (plays !== 0) return plays;
      return b.songCount - a.songCount || a.name.localeCompare(b.name, 'de', { sensitivity: 'base' });
    });
}
