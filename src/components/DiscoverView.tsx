import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Music2,
  Play,
  PlusCircle,
  Settings,
  Shuffle,
} from 'lucide-react';
import type { Album, Song } from '../types';
import { formatTotalRuntime } from '../utils/format';
import { ArtworkCover } from './ArtworkCover';
import { TrackRow } from './TrackRow';

type HomeFilter = 'all' | 'albums';

interface DiscoverViewProps {
  userName: string;
  albums: Album[];
  songs: Song[];
  favoriteSongIds: string[];
  currentSongId: string | null;
  isPlaying: boolean;
  selectedAlbumId: string | null;
  compactMode?: boolean;
  showAudioSpecs?: boolean;
  onSelectAlbum: (albumId: string | null) => void;
  onPlaySong: (song: Song, queue?: Song[]) => void;
  onShufflePlay?: (songs: Song[]) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToCollection: (song: Song) => void;
  onOpenSettings: () => void;
  onOpenSongRequest: () => void;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  userName,
  albums,
  songs,
  favoriteSongIds,
  currentSongId,
  isPlaying,
  selectedAlbumId,
  compactMode = false,
  showAudioSpecs = true,
  onSelectAlbum,
  onPlaySong,
  onShufflePlay,
  onToggleFavorite,
  onAddToCollection,
  onOpenSettings,
  onOpenSongRequest,
}) => {
  const [homeFilter, setHomeFilter] = useState<HomeFilter>('all');
  const [hoveredHue, setHoveredHue] = useState<string | null>(null);

  const albumById = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums]);
  const favoriteSet = useMemo(() => new Set(favoriteSongIds), [favoriteSongIds]);

  const orderedSongs = useMemo(
    () => [...songs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [songs]
  );

  const selectedAlbum = selectedAlbumId ? albumById.get(selectedAlbumId) ?? null : null;

  // Album Detail View
  if (selectedAlbum) {
    const albumSongs = songs
      .filter((s) => s.albumId === selectedAlbum.id)
      .sort((a, b) => a.trackNumber - b.trackNumber);
    const totalSec = albumSongs.reduce((sum, s) => sum + s.durationSec, 0);

    return (
      <div className="-mx-4 sm:-mx-6">
        <section
          className="px-4 sm:px-8 pt-5 pb-8 space-y-6"
          style={{
            background: `linear-gradient(180deg, ${selectedAlbum.accentHue || '#2563EB'}55 0%, var(--md-surface) 100%)`,
          }}
        >
          <button
            type="button"
            onClick={() => onSelectAlbum(null)}
            className="inline-flex items-center gap-2 min-h-[40px] px-3 -ml-3 rounded-full bg-black/25 text-white text-xs font-medium hover:bg-black/40 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Zurück zur Übersicht</span>
          </button>

          <div className="flex flex-col md:flex-row md:items-end gap-6">
            <div className="w-[180px] sm:w-[220px] shrink-0">
              <ArtworkCover
                src={selectedAlbum.coverUrl}
                alt={`Albumcover ${selectedAlbum.title}`}
                title={selectedAlbum.title}
                accentHue={selectedAlbum.accentHue}
                size="xl"
              />
            </div>
            <div className="space-y-3 min-w-0">
              <p className="text-xs font-semibold text-[var(--md-on-surface)]">Album</p>
              <h1 className="font-display text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-[var(--md-on-surface)] [text-wrap:balance]">
                {selectedAlbum.title}
              </h1>
              {selectedAlbum.description && (
                <p className="text-sm text-[var(--md-on-surface-variant)] max-w-2xl leading-relaxed">
                  {selectedAlbum.description}
                </p>
              )}
              <p className="text-sm font-medium text-[var(--md-on-surface)]">
                {selectedAlbum.artist}
                <span className="text-[var(--md-on-surface-variant)] font-normal font-mono-tabular">
                  {' '}
                  · {selectedAlbum.releaseYear} · {albumSongs.length} Titel · {formatTotalRuntime(totalSec)}
                </span>
              </p>
            </div>
          </div>
        </section>

        <div className="px-4 sm:px-8 pb-8 space-y-4">
          <div className="flex items-center gap-4 py-2">
            <button
              type="button"
              disabled={albumSongs.length === 0}
              onClick={() => albumSongs[0] && onPlaySong(albumSongs[0], albumSongs)}
              aria-label={`Album abspielen: ${selectedAlbum.title}`}
              className="w-14 h-14 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white hover:scale-105 active:scale-95 transition-transform shadow-lg disabled:opacity-40 shrink-0"
            >
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </button>
            {onShufflePlay && (
              <button
                type="button"
                disabled={albumSongs.length === 0}
                onClick={() => onShufflePlay(albumSongs)}
                aria-label="Zufallswiedergabe starten"
                className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] hover:scale-105 transition-all disabled:opacity-40"
              >
                <Shuffle className="w-6 h-6" />
              </button>
            )}
          </div>

          {albumSongs.length === 0 ? (
            <div className="py-12 px-6 text-center rounded-lg bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
              Diesem Album wurden noch keine Titel zugeordnet.
            </div>
          ) : (
            <div>
              {!compactMode && (
                <div className="hidden md:grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.9fr)_auto] items-center gap-3 px-4 pb-2 mb-1 border-b border-[var(--md-outline)] dark:border-white/[0.08] text-xs font-medium text-[var(--md-on-surface-variant)]">
                  <span># &nbsp;&nbsp; Titel</span>
                  <span>Album</span>
                  <span className="pr-2 inline-flex items-center justify-end gap-1">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Dauer</span>
                  </span>
                </div>
              )}
              <div className="space-y-0.5">
                {albumSongs.map((song, idx) => (
                  <TrackRow
                    key={song.id}
                    song={song}
                    album={selectedAlbum}
                    index={idx}
                    compact={compactMode}
                    showAudioSpecs={showAudioSpecs}
                    isCurrent={currentSongId === song.id}
                    isPlaying={isPlaying}
                    isFavorite={favoriteSet.has(song.id)}
                    onPlayToggle={(s) => onPlaySong(s, albumSongs)}
                    onToggleFavorite={onToggleFavorite}
                    onAddToCollection={onAddToCollection}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const quickAlbums = albums.slice(0, 6);
  const ambientTint = hoveredHue || '#2563EB';

  return (
    <div
      className="-mx-4 sm:-mx-6 px-4 sm:px-6 pb-8 space-y-6 transition-colors duration-300"
      style={{
        backgroundImage: `linear-gradient(180deg, ${ambientTint}38 0%, transparent 290px)`,
      }}
    >
      {/* Top Sticky Frosted Filter Chips */}
      <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 backdrop-blur-md bg-[var(--md-surface)]/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
          {(
            [
              { id: 'all', label: 'Alle' },
              { id: 'albums', label: 'Alben' },
            ] as const
          ).map((item) => {
            const active = homeFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setHomeFilter(item.id)}
                className={`min-h-[32px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)]'
                    : 'bg-white/10 dark:bg-white/[0.08] text-[var(--md-on-surface)] hover:bg-white/20 dark:hover:bg-white/[0.15]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-white/10 dark:bg-white/[0.08] hover:bg-white/20 dark:hover:bg-white/[0.15] text-xs font-medium text-[var(--md-on-surface)] whitespace-nowrap shrink-0"
          >
            <Settings className="w-3.5 h-3.5 text-[var(--md-primary-text)]" />
            <span>Einstellungen</span>
          </button>
          <button
            type="button"
            onClick={onOpenSongRequest}
            className="md:hidden inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-white/10 dark:bg-white/[0.08] hover:bg-white/20 dark:hover:bg-white/[0.15] text-xs font-medium text-[var(--md-on-surface)] whitespace-nowrap shrink-0"
          >
            <PlusCircle className="w-3.5 h-3.5 text-[var(--md-primary-text)]" />
            <span>Anfragen</span>
          </button>
        </div>
      </div>

      {/* Empty Catalog Welcome */}
      {songs.length === 0 && albums.length === 0 && (
        <section className="rounded-xl border border-[var(--md-outline)] bg-[var(--md-surface-container-low)] p-8 sm:p-10 text-center space-y-4">
          <Music2 className="w-10 h-10 mx-auto text-[var(--md-primary-text)] opacity-85" />
          <div className="space-y-1.5 max-w-md mx-auto">
            <h1 className="font-display text-2xl font-bold text-[var(--md-on-surface)]">
              Hallo {userName.split(' ')[0]}
            </h1>
            <p className="text-sm text-[var(--md-on-surface-variant)] leading-relaxed">
              Im Katalog sind für dich aktuell noch keine Titel freigegeben oder hochgeladen. Du kannst jederzeit einen gewünschten Song anfragen.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSongRequest}
            className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Song anfragen</span>
          </button>
        </section>
      )}

      {/* Quick-Pick Album Shortcut Tiles */}
      {(homeFilter === 'all' || homeFilter === 'albums') && quickAlbums.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--md-on-surface)]">
              Hallo {userName.split(' ')[0]}
            </h1>
            <span className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)]">
              {songs.length} Titel · {albums.length} Alben
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {quickAlbums.map((album) => {
              const albumTracks = songs
                .filter((s) => s.albumId === album.id)
                .sort((a, b) => a.trackNumber - b.trackNumber);
              return (
                <div
                  key={album.id}
                  onMouseEnter={() => setHoveredHue(album.accentHue)}
                  onMouseLeave={() => setHoveredHue(null)}
                  className="group relative flex items-center rounded-[4px] overflow-hidden bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onSelectAlbum(album.id)}
                    className="flex items-center gap-3 min-w-0 flex-1 pr-3 group-hover:pr-12 text-left h-[52px] sm:h-[60px] transition-[padding] focus-visible:outline-2 focus-visible:outline-[var(--md-primary)]"
                  >
                    <ArtworkCover
                      src={album.coverUrl}
                      alt={album.title}
                      title={album.title}
                      accentHue={album.accentHue}
                      size="sm"
                      className="w-[52px] sm:w-[60px] h-full rounded-none shadow-[4px_0_12px_rgba(0,0,0,0.3)]"
                    />
                    <span className="min-w-0">
                      <span className="block font-display text-[13px] sm:text-sm font-semibold text-[var(--md-on-surface)] truncate">
                        {album.title}
                      </span>
                      <span className="block text-xs text-[var(--md-on-surface-variant)] truncate">
                        {album.artist}
                      </span>
                    </span>
                  </button>

                  {albumTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onPlaySong(albumTracks[0], albumTracks)}
                      aria-label={`Album abspielen: ${album.title}`}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white shadow-lg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:scale-105 active:scale-95 transition-all"
                    >
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Albums Shelf */}
      {(homeFilter === 'all' || homeFilter === 'albums') && albums.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--md-on-surface)]">
              Alben im Katalog
            </h2>
            <button
              type="button"
              onClick={() => setHomeFilter(homeFilter === 'albums' ? 'all' : 'albums')}
              className="text-xs font-bold text-[var(--md-on-surface-variant)] hover:underline whitespace-nowrap shrink-0"
            >
              {homeFilter === 'albums' ? 'Alle Bereiche' : 'Alle anzeigen'}
            </button>
          </div>

          <div className="flex lg:grid lg:grid-cols-5 gap-2 overflow-x-auto no-scrollbar pb-2 -mx-2 px-0 snap-x">
            {albums.map((album) => {
              const albumTracks = songs
                .filter((s) => s.albumId === album.id)
                .sort((a, b) => a.trackNumber - b.trackNumber);
              return (
                <div
                  key={album.id}
                  className="group snap-start shrink-0 w-[170px] sm:w-[190px] lg:w-auto flex flex-col p-3 rounded-md bg-transparent hover:bg-[var(--md-surface-container-low)] transition-colors"
                >
                  <div className="relative mb-3">
                    <button
                      type="button"
                      onClick={() => onSelectAlbum(album.id)}
                      className="block w-full text-left rounded-md overflow-hidden shadow-[0_8px_24px_rgba(0,0,0,0.45)] focus-visible:outline-2 focus-visible:outline-[var(--md-primary)]"
                    >
                      <ArtworkCover
                        src={album.coverUrl}
                        alt={`Cover ${album.title}`}
                        title={album.title}
                        accentHue={album.accentHue}
                        size="lg"
                      />
                    </button>
                    {albumTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onPlaySong(albumTracks[0], albumTracks)}
                        aria-label={`Album abspielen: ${album.title}`}
                        className="absolute right-2 bottom-2 w-11 h-11 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white shadow-xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 focus-visible:translate-y-0 hover:scale-105 active:scale-95 transition-all duration-200"
                      >
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectAlbum(album.id)}
                    className="text-left space-y-0.5 min-w-0"
                  >
                    <p className="font-display font-semibold text-sm text-[var(--md-on-surface)] truncate">
                      {album.title}
                    </p>
                    <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                      {album.artist} · {album.releaseYear}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Catalog Track Table */}
      {orderedSongs.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--md-on-surface)]">
              Alle Titel ({orderedSongs.length})
            </h2>
            {onShufflePlay && (
              <button
                type="button"
                onClick={() => onShufflePlay(orderedSongs)}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full bg-[var(--md-surface-container)] hover:bg-[var(--md-surface-container-high)] text-xs font-medium text-[var(--md-on-surface)]"
              >
                <Shuffle className="w-3.5 h-3.5 text-[var(--md-primary-text)]" />
                <span>Zufallsmix</span>
              </button>
            )}
          </div>

          <div>
            {!compactMode && (
              <div className="hidden md:grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.9fr)_auto] items-center gap-3 px-4 pb-2 mb-1 border-b border-[var(--md-outline)] dark:border-white/[0.08] text-xs font-medium text-[var(--md-on-surface-variant)]">
                <span># &nbsp;&nbsp; Titel</span>
                <span>Album</span>
                <span className="pr-2 inline-flex items-center justify-end gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dauer</span>
                </span>
              </div>
            )}
            <div className="space-y-0.5">
              {orderedSongs.map((song, idx) => (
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
                  onPlayToggle={(s) => onPlaySong(s, orderedSongs)}
                  onToggleFavorite={onToggleFavorite}
                  onAddToCollection={onAddToCollection}
                  onOpenAlbum={onSelectAlbum}
                />
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
