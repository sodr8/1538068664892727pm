import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Clock, Disc3, Play, PlusCircle, Search, X } from 'lucide-react';
import type { Album, Song } from '../types';
import { detectAudioFormat, formatAudioSpec } from '../utils/audioMetadata';
import {
  type TrackSortOption,
  getUniqueArtists,
  sortSongs,
} from '../utils/playbackQueue';
import { ArtworkCover } from './ArtworkCover';
import { TrackRow } from './TrackRow';

interface SearchCatalogViewProps {
  query: string;
  onQueryChange: (next: string) => void;
  songs: Song[];
  albums: Album[];
  favoriteSongIds: string[];
  currentSongId: string | null;
  isPlaying: boolean;
  compactMode?: boolean;
  showAudioSpecs?: boolean;
  onPlaySong: (song: Song, queue?: Song[]) => void;
  onPlayNext: (song: Song) => void;
  onAddToQueue: (song: Song) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToCollection: (song: Song) => void;
  onOpenAlbum: (albumId: string) => void;
  onOpenArtist: (artistName: string) => void;
  onOpenSongRequest: (initialQuery?: string) => void;
}

export const SearchCatalogView: React.FC<SearchCatalogViewProps> = ({
  query,
  onQueryChange,
  songs,
  albums,
  favoriteSongIds,
  currentSongId,
  isPlaying,
  compactMode = false,
  showAudioSpecs = true,
  onPlaySong,
  onPlayNext,
  onAddToQueue,
  onToggleFavorite,
  onAddToCollection,
  onOpenAlbum,
  onOpenArtist,
  onOpenSongRequest,
}) => {
  const [sortBy, setSortBy] = useState<TrackSortOption>('popular');

  const albumById = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums]);
  const favoriteSet = useMemo(() => new Set(favoriteSongIds), [favoriteSongIds]);
  const allArtists = useMemo(() => getUniqueArtists(songs, albums), [songs, albums]);

  const availableFormats = useMemo(() => {
    const set = new Set<string>();
    for (const s of songs) {
      set.add((s.audioFormat || detectAudioFormat(s.audioUrl)).toUpperCase());
    }
    return Array.from(set).sort();
  }, [songs]);

  const normalizedQuery = query.trim().toLowerCase();

  const matchingSongs = useMemo(() => {
    const filtered = !normalizedQuery
      ? songs
      : songs.filter((song) => {
          const alb = albumById.get(song.albumId);
          const fmt = (song.audioFormat || detectAudioFormat(song.audioUrl)).toLowerCase();
          return (
            song.title.toLowerCase().includes(normalizedQuery) ||
            song.artist.toLowerCase().includes(normalizedQuery) ||
            song.lyrics.toLowerCase().includes(normalizedQuery) ||
            fmt.includes(normalizedQuery) ||
            (alb?.title.toLowerCase().includes(normalizedQuery) ?? false)
          );
        });
    return sortSongs(filtered, sortBy);
  }, [songs, normalizedQuery, albumById, sortBy]);

  const matchingArtists = useMemo(() => {
    if (!normalizedQuery) return allArtists.slice(0, 10);
    return allArtists.filter((a) => a.name.toLowerCase().includes(normalizedQuery));
  }, [allArtists, normalizedQuery]);

  const matchingAlbums = useMemo(() => {
    if (!normalizedQuery) return albums;
    return albums.filter(
      (a) =>
        a.title.toLowerCase().includes(normalizedQuery) ||
        a.artist.toLowerCase().includes(normalizedQuery)
    );
  }, [albums, normalizedQuery]);

  const topSong = matchingSongs[0] ?? null;
  const topSongAlbum = topSong ? albumById.get(topSong.albumId) : undefined;

  return (
    <div className="space-y-8 pt-4 sm:pt-6">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--md-on-surface)]">
            Suchen &amp; Durchstöbern
          </h1>
          <button
            type="button"
            onClick={() => onOpenSongRequest(query.trim())}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-[var(--md-surface-container)] hover:bg-[var(--md-surface-container-high)] text-xs sm:text-sm font-medium text-[var(--md-on-surface)] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <PlusCircle className="w-4 h-4 text-[var(--md-primary-text)]" />
            <span>Song anfragen</span>
          </button>
        </div>

        {/* Inline search input (mobile/iPad) */}
        <div className="relative max-w-xl md:hidden">
          <Search
            className="w-5 h-5 text-[var(--md-on-surface-variant)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Titel, Interpret, Album oder Liedtext..."
            aria-label="Katalog durchsuchen"
            className="w-full min-h-[48px] pl-11 pr-11 rounded-full bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] placeholder:text-[var(--md-on-surface-variant)] focus:outline-none focus:border-[var(--md-primary)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="Suche leeren"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Audio Format Quick Filter Buttons when multiple formats exist */}
        {availableFormats.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => onQueryChange('')}
              className={`min-h-[36px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !normalizedQuery
                  ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)]'
                  : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)]'
              }`}
            >
              Alle
            </button>
            {availableFormats.map((fmt) => {
              const active = normalizedQuery === fmt.toLowerCase();
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => onQueryChange(active ? '' : fmt)}
                  className={`min-h-[36px] px-3.5 rounded-full text-xs font-mono-tabular font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)]'
                      : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)]'
                  }`}
                >
                  {fmt}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Top Result + Songs Split (when query is active and has matches) */}
      {normalizedQuery && topSong && (
        <section className="grid grid-cols-1 lg:grid-cols-[minmax(240px,300px)_1fr] gap-6 items-start">
          <div className="space-y-3">
            <h2 className="font-display text-lg font-bold text-[var(--md-on-surface)]">
              Top-Ergebnis
            </h2>
            <div className="group relative p-5 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container-high)] transition-colors space-y-4">
              <ArtworkCover
                src={topSong.coverUrl || topSongAlbum?.coverUrl}
                alt={topSong.title}
                accentHue={topSongAlbum?.accentHue}
                size="md"
                className="w-24 h-24 rounded-md shadow-lg"
              />
              <div className="space-y-1 min-w-0">
                <h3 className="font-display text-2xl font-bold text-[var(--md-on-surface)] truncate">
                  {topSong.title}
                </h3>
                <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                  Titel ·{' '}
                  <button
                    type="button"
                    onClick={() => onOpenArtist(topSong.artist)}
                    className="hover:text-[var(--md-on-surface)] hover:underline cursor-pointer"
                  >
                    {topSong.artist}
                  </button>
                  {showAudioSpecs ? ` · ${formatAudioSpec(topSong, false)}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onPlaySong(topSong, matchingSongs)}
                aria-label={`Top-Ergebnis abspielen: ${topSong.title}`}
                className="absolute right-5 bottom-5 w-12 h-12 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white shadow-xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 hover:scale-105 transition-all cursor-pointer"
              >
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </button>
            </div>
          </div>

          <div className="space-y-3 min-w-0">
            <h2 className="font-display text-lg font-bold text-[var(--md-on-surface)]">
              Titel
            </h2>
            <div className="space-y-0.5">
              {matchingSongs.slice(0, 4).map((song, idx) => (
                <TrackRow
                  key={song.id}
                  song={song}
                  album={albumById.get(song.albumId)}
                  index={idx}
                  compact={true}
                  showAudioSpecs={showAudioSpecs}
                  isCurrent={currentSongId === song.id}
                  isPlaying={isPlaying}
                  isFavorite={favoriteSet.has(song.id)}
                  onPlayToggle={(s) => onPlaySong(s, matchingSongs)}
                  onPlayNext={onPlayNext}
                  onAddToQueue={onAddToQueue}
                  onToggleFavorite={onToggleFavorite}
                  onAddToCollection={onAddToCollection}
                  onOpenAlbum={onOpenAlbum}
                  onOpenArtist={onOpenArtist}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Matching Artists */}
      {matchingArtists.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-[var(--md-on-surface)]">
            Interpreten ({matchingArtists.length})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {matchingArtists.map((artist) => (
              <button
                key={artist.name}
                type="button"
                onClick={() => onOpenArtist(artist.name)}
                className="flex flex-col items-center text-center p-3 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container-high)] transition-colors space-y-2.5 cursor-pointer"
              >
                <div className="w-full max-w-[128px] rounded-full overflow-hidden shadow-md">
                  <ArtworkCover
                    src={artist.coverUrl}
                    alt={artist.name}
                    title={artist.name}
                    accentHue={artist.accentHue}
                    size="lg"
                    className="rounded-full"
                  />
                </div>
                <div className="min-w-0 w-full">
                  <p className="font-medium text-sm text-[var(--md-on-surface)] truncate">
                    {artist.name}
                  </p>
                  <p className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)] truncate">
                    {artist.songCount} Titel
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {matchingAlbums.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-[var(--md-on-surface)]">
            Alben ({matchingAlbums.length})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {matchingAlbums.map((album) => (
              <button
                key={album.id}
                type="button"
                onClick={() => onOpenAlbum(album.id)}
                className="text-left p-3 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container-high)] transition-colors space-y-2.5 cursor-pointer"
              >
                <ArtworkCover
                  src={album.coverUrl}
                  alt={album.title}
                  title={album.title}
                  accentHue={album.accentHue}
                  size="lg"
                />
                <div className="min-w-0">
                  <p className="font-medium text-sm text-[var(--md-on-surface)] truncate">
                    {album.title}
                  </p>
                  <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                    {album.artist}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-[var(--md-on-surface)]">
            {normalizedQuery ? `Passende Titel (${matchingSongs.length})` : `Alle Titel (${matchingSongs.length})`}
          </h2>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[var(--md-surface-container)] text-xs text-[var(--md-on-surface)]">
              <ArrowUpDown className="w-3.5 h-3.5 text-[var(--md-on-surface-variant)]" aria-hidden="true" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as TrackSortOption)}
                aria-label="Suchergebnisse sortieren"
                className="bg-transparent text-xs font-medium text-[var(--md-on-surface)] focus:outline-none cursor-pointer"
              >
                <option value="popular" className="bg-[var(--md-surface)] text-[var(--md-on-surface)]">
                  Meistgehört
                </option>
                <option value="newest" className="bg-[var(--md-surface)] text-[var(--md-on-surface)]">
                  Neueste zuerst
                </option>
                <option value="title" className="bg-[var(--md-surface)] text-[var(--md-on-surface)]">
                  Titel A–Z
                </option>
                <option value="artist" className="bg-[var(--md-surface)] text-[var(--md-on-surface)]">
                  Interpret A–Z
                </option>
                <option value="duration" className="bg-[var(--md-surface)] text-[var(--md-on-surface)]">
                  Längste zuerst
                </option>
              </select>
            </label>
            {normalizedQuery && (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                className="text-xs font-medium text-[var(--md-primary-text)] hover:underline cursor-pointer"
              >
                Zurücksetzen
              </button>
            )}
          </div>
        </div>

        {matchingSongs.length === 0 ? (
          <div className="py-12 px-6 text-center rounded-lg bg-[var(--md-surface-container-low)] space-y-4">
            <Disc3 className="w-8 h-8 mx-auto text-[var(--md-on-surface-variant)] opacity-50" />
            <p className="text-sm text-[var(--md-on-surface-variant)]">
              {query.trim()
                ? `Keine passenden Titel für „${query.trim()}“ gefunden.`
                : 'Der Katalog enthält aktuell noch keine Titel.'}
            </p>
            <button
              type="button"
              onClick={() => onOpenSongRequest(query.trim())}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Diesen Song zum Hochladen anfragen</span>
            </button>
          </div>
        ) : (
          <div>
            {!compactMode && (
              <div className="hidden md:grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.9fr)_auto] items-center gap-3 px-4 pb-2 mb-1 border-b border-[var(--md-outline)] text-xs font-medium text-[var(--md-on-surface-variant)]">
                <span># &nbsp;&nbsp; Titel</span>
                <span>Album</span>
                <span className="pr-2 inline-flex items-center justify-end gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dauer</span>
                </span>
              </div>
            )}
            <div className="space-y-0.5">
              {matchingSongs.map((song, idx) => (
                <TrackRow
                  key={song.id}
                  song={song}
                  album={albumById.get(song.albumId)}
                  index={idx}
                  compact={compactMode}
                  showAudioSpecs={showAudioSpecs}
                  isCurrent={currentSongId === song.id}
                  isPlaying={isPlaying}
                  isFavorite={favoriteSet.has(song.id)}
                  onPlayToggle={(s) => onPlaySong(s, matchingSongs)}
                  onPlayNext={onPlayNext}
                  onAddToQueue={onAddToQueue}
                  onToggleFavorite={onToggleFavorite}
                  onAddToCollection={onAddToCollection}
                  onOpenAlbum={onOpenAlbum}
                  onOpenArtist={onOpenArtist}
                />
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
