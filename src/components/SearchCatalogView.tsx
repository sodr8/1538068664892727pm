import React, { useMemo, useState } from 'react';
import { Clock, Play, PlusCircle, Search, X } from 'lucide-react';
import type { Album, Song } from '../types';
import { resolveMediaUrl } from '../api/client';
import { detectAudioFormat, formatAudioSpec } from '../utils/audioMetadata';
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
  onPlaySong: (song: Song, queue?: Song[]) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToCollection: (song: Song) => void;
  onOpenAlbum: (albumId: string) => void;
  onOpenSongRequest: (initialQuery?: string) => void;
}

const BROWSE_CATEGORIES = [
  { label: 'Ambient', query: 'Ambient', gradient: 'from-blue-700 to-slate-900' },
  { label: 'Neo-Klassik', query: 'Neo-Klassik', gradient: 'from-slate-600 to-zinc-900' },
  { label: 'Electronic', query: 'Electronic', gradient: 'from-indigo-600 to-slate-950' },
  { label: 'Indie', query: 'Indie', gradient: 'from-sky-700 to-slate-900' },
  { label: 'Acoustic', query: 'Acoustic', gradient: 'from-amber-700 to-stone-900' },
  { label: 'Lossless FLAC', query: 'FLAC', gradient: 'from-blue-600 to-indigo-950' },
];

export const SearchCatalogView: React.FC<SearchCatalogViewProps> = ({
  query,
  onQueryChange,
  songs,
  albums,
  favoriteSongIds,
  currentSongId,
  isPlaying,
  onPlaySong,
  onToggleFavorite,
  onAddToCollection,
  onOpenAlbum,
  onOpenSongRequest,
}) => {
  const [moodFilter, setMoodFilter] = useState<string>('Alle');

  const albumById = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums]);
  const favoriteSet = useMemo(() => new Set(favoriteSongIds), [favoriteSongIds]);

  const moods = useMemo(() => {
    const set = new Set<string>(['Alle']);
    for (const s of songs) {
      for (const m of s.moods) set.add(m);
    }
    return Array.from(set).slice(0, 8);
  }, [songs]);

  const normalizedQuery = query.trim().toLowerCase();

  const matchingSongs = useMemo(() => {
    return songs.filter((song) => {
      const moodOk = moodFilter === 'Alle' || song.moods.includes(moodFilter);
      if (!moodOk) return false;
      if (!normalizedQuery) return true;
      const alb = albumById.get(song.albumId);
      const fmt = (song.audioFormat || detectAudioFormat(song.audioUrl)).toLowerCase();
      return (
        song.title.toLowerCase().includes(normalizedQuery) ||
        song.artist.toLowerCase().includes(normalizedQuery) ||
        song.genre.toLowerCase().includes(normalizedQuery) ||
        song.lyrics.toLowerCase().includes(normalizedQuery) ||
        fmt.includes(normalizedQuery) ||
        (alb?.title.toLowerCase().includes(normalizedQuery) ?? false)
      );
    });
  }, [songs, moodFilter, normalizedQuery, albumById]);

  const matchingAlbums = useMemo(() => {
    if (!normalizedQuery) return albums;
    return albums.filter(
      (a) =>
        a.title.toLowerCase().includes(normalizedQuery) ||
        a.artist.toLowerCase().includes(normalizedQuery) ||
        a.genre.toLowerCase().includes(normalizedQuery)
    );
  }, [albums, normalizedQuery]);

  const topSong = matchingSongs[0] ?? null;
  const topSongAlbum = topSong ? albumById.get(topSong.albumId) : undefined;

  return (
    <div className="space-y-8 pt-4 sm:pt-6">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--md-on-surface)]">
            Suchen & Durchstöbern
          </h1>
          <button
            type="button"
            onClick={() => onOpenSongRequest(query.trim())}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-[var(--md-surface-container)] hover:bg-[var(--md-surface-container-high)] text-xs sm:text-sm font-medium text-[var(--md-on-surface)] whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <PlusCircle className="w-4 h-4 text-[var(--md-primary-text)]" />
            <span>Song anfragen</span>
          </button>
        </div>

        {/* Inline search input (helpful on mobile/iPad or direct focus) */}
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
            placeholder="Was möchtest du hören?"
            aria-label="Katalog durchsuchen"
            className="w-full min-h-[48px] pl-11 pr-11 rounded-full bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] placeholder:text-[var(--md-on-surface-variant)] focus:outline-none focus:border-[var(--md-primary)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="Suche leeren"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {moods.map((mood) => {
            const active = moodFilter === mood;
            return (
              <button
                key={mood}
                type="button"
                onClick={() => setMoodFilter(mood)}
                className={`min-h-[36px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)]'
                    : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)]'
                }`}
              >
                {mood}
              </button>
            );
          })}
        </div>
      </div>

      {/* Spotify Browse Category Cards (when query is empty) */}
      {!normalizedQuery && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-bold text-[var(--md-on-surface)]">
            Alle durchsuchen
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {BROWSE_CATEGORIES.map((cat, idx) => {
              const cover = albums.length > 0 ? albums[idx % albums.length]?.coverUrl : undefined;
              return (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => onQueryChange(cat.query)}
                  className={`group relative overflow-hidden h-[116px] rounded-lg p-3.5 text-left bg-gradient-to-br ${cat.gradient} text-white hover:brightness-110 transition-all`}
                >
                  <span className="font-display font-bold text-base relative z-10 block pr-8">
                    {cat.label}
                  </span>
                  {cover && (
                    <img
                      src={resolveMediaUrl(cover)}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="absolute -right-3 -bottom-3 w-16 h-16 rounded object-cover rotate-[22deg] shadow-lg opacity-85 group-hover:scale-105 transition-transform"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Spotify Web Top-Result + Songs Split (when query is active and has matches) */}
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
                  Titel · {topSong.artist} · {formatAudioSpec(topSong, false)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onPlaySong(topSong, matchingSongs)}
                aria-label={`Top-Ergebnis abspielen: ${topSong.title}`}
                className="absolute right-5 bottom-5 w-12 h-12 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white shadow-xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 hover:scale-105 transition-all"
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
                  isCurrent={currentSongId === song.id}
                  isPlaying={isPlaying}
                  isFavorite={favoriteSet.has(song.id)}
                  onPlayToggle={(s) => onPlaySong(s, matchingSongs)}
                  onToggleFavorite={onToggleFavorite}
                  onAddToCollection={onAddToCollection}
                  onOpenAlbum={onOpenAlbum}
                />
              ))}
            </div>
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
                className="text-left p-3 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container-high)] transition-colors space-y-2.5"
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
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-lg font-bold text-[var(--md-on-surface)]">
            Alle passenden Titel ({matchingSongs.length})
          </h2>
          {normalizedQuery && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              className="text-xs font-medium text-[var(--md-primary-text)] hover:underline"
            >
              Suchfilter zurücksetzen
            </button>
          )}
        </div>

        {matchingSongs.length === 0 ? (
          <div className="py-12 px-6 text-center rounded-lg bg-[var(--md-surface-container-low)] space-y-4">
            <p className="text-sm text-[var(--md-on-surface-variant)]">
              {query.trim()
                ? `Keine passenden Titel für „${query.trim()}“ gefunden.`
                : 'Der Katalog enthält aktuell noch keine Titel.'}
            </p>
            <button
              type="button"
              onClick={() => onOpenSongRequest(query.trim())}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Diesen Song zum Hochladen anfragen</span>
            </button>
          </div>
        ) : (
          <div>
            <div className="hidden md:grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] items-center gap-3 px-4 pb-2 mb-1 border-b border-[var(--md-outline)] text-xs font-medium text-[var(--md-on-surface-variant)]">
              <span># &nbsp;&nbsp; Titel</span>
              <span>Album</span>
              <span className="pr-2 inline-flex items-center justify-end gap-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Dauer</span>
              </span>
            </div>
            <div className="space-y-0.5">
              {matchingSongs.map((song, idx) => (
                <TrackRow
                  key={song.id}
                  song={song}
                  album={albumById.get(song.albumId)}
                  index={idx}
                  isCurrent={currentSongId === song.id}
                  isPlaying={isPlaying}
                  isFavorite={favoriteSet.has(song.id)}
                  onPlayToggle={(s) => onPlaySong(s, matchingSongs)}
                  onToggleFavorite={onToggleFavorite}
                  onAddToCollection={onAddToCollection}
                  onOpenAlbum={onOpenAlbum}
                />
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
