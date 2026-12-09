import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Disc3,
  Music2,
  Play,
  PlusCircle,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-react';
import type { Album, PersonalizedPlaylist, Song, TasteProfile } from '../types';
import { detectAudioFormat } from '../utils/audioMetadata';
import { formatTotalRuntime } from '../utils/format';
import { ArtworkCover } from './ArtworkCover';
import { TrackRow } from './TrackRow';

type HomeFilter = 'all' | 'playlists' | 'albums' | 'flac';

interface DiscoverViewProps {
  userName: string;
  albums: Album[];
  songs: Song[];
  personalizedPlaylists: PersonalizedPlaylist[];
  tasteProfile: TasteProfile;
  favoriteSongIds: string[];
  currentSongId: string | null;
  isPlaying: boolean;
  selectedAlbumId: string | null;
  selectedPlaylistId: string | null;
  onSelectAlbum: (albumId: string | null) => void;
  onSelectPlaylist: (playlistId: string | null) => void;
  onPlaySong: (song: Song, queue?: Song[]) => void;
  onShufflePlay?: (songs: Song[]) => void;
  onPlayPlaylist: (playlist: PersonalizedPlaylist) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToCollection: (song: Song) => void;
  onOpenTasteSettings: () => void;
  onOpenSongRequest: () => void;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  userName,
  albums,
  songs,
  personalizedPlaylists,
  tasteProfile,
  favoriteSongIds,
  currentSongId,
  isPlaying,
  selectedAlbumId,
  selectedPlaylistId,
  onSelectAlbum,
  onSelectPlaylist,
  onPlaySong,
  onShufflePlay,
  onPlayPlaylist,
  onToggleFavorite,
  onAddToCollection,
  onOpenTasteSettings,
  onOpenSongRequest,
}) => {
  const [homeFilter, setHomeFilter] = useState<HomeFilter>('all');
  const [genreFilter, setGenreFilter] = useState<string>('Alle');
  const [hoveredHue, setHoveredHue] = useState<string | null>(null);

  const albumById = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums]);
  const songById = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs]);
  const favoriteSet = useMemo(() => new Set(favoriteSongIds), [favoriteSongIds]);

  const genres = useMemo(() => {
    const set = new Set<string>(['Alle']);
    for (const song of songs) set.add(song.genre);
    return Array.from(set);
  }, [songs]);

  const filteredSongs = useMemo(() => {
    let base = genreFilter === 'Alle' ? songs : songs.filter((s) => s.genre === genreFilter);
    if (homeFilter === 'flac') {
      base = base.filter((s) => (s.audioFormat || detectAudioFormat(s.audioUrl)) === 'FLAC');
    }
    return [...base].sort((a, b) => b.playCount - a.playCount);
  }, [songs, genreFilter, homeFilter]);

  const selectedAlbum = selectedAlbumId ? albumById.get(selectedAlbumId) ?? null : null;
  const selectedPlaylist = selectedPlaylistId
    ? personalizedPlaylists.find((p) => p.id === selectedPlaylistId) ?? null
    : null;

  // Album Detail View (Spotify Web Gradient Header + Track Table)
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
              <p className="text-xs font-semibold text-[var(--md-on-surface)]">
                Album · {selectedAlbum.genre}
              </p>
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
              <div className="hidden md:grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.9fr)_auto] items-center gap-3 px-4 pb-2 mb-1 border-b border-[var(--md-outline)] dark:border-white/[0.08] text-xs font-medium text-[var(--md-on-surface-variant)]">
                <span># &nbsp;&nbsp; Titel</span>
                <span>Album</span>
                <span className="pr-2 inline-flex items-center justify-end gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dauer</span>
                </span>
              </div>
              <div className="space-y-0.5">
                {albumSongs.map((song, idx) => (
                  <TrackRow
                    key={song.id}
                    song={song}
                    album={selectedAlbum}
                    index={idx}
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

  // Personalized Playlist Detail View (Spotify Web Gradient Header + Track Table)
  if (selectedPlaylist) {
    const playlistSongs = selectedPlaylist.songIds
      .map((id) => songById.get(id))
      .filter((s): s is Song => Boolean(s));
    const totalSec = playlistSongs.reduce((sum, s) => sum + s.durationSec, 0);

    return (
      <div className="-mx-4 sm:-mx-6">
        <section
          className="px-4 sm:px-8 pt-5 pb-8 space-y-6"
          style={{
            background:
              'linear-gradient(180deg, rgba(37, 99, 235, 0.38) 0%, var(--md-surface) 100%)',
          }}
        >
          <button
            type="button"
            onClick={() => onSelectPlaylist(null)}
            className="inline-flex items-center gap-2 min-h-[40px] px-3 -ml-3 rounded-full bg-black/25 text-white text-xs font-medium hover:bg-black/40 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Zurück zu Entdecken</span>
          </button>

          <div className="flex flex-col md:flex-row md:items-end gap-6">
            <div className="w-[180px] sm:w-[220px] shrink-0">
              <ArtworkCover
                src={selectedPlaylist.coverUrl}
                alt={selectedPlaylist.title}
                title={selectedPlaylist.title}
                size="xl"
              />
            </div>
            <div className="space-y-3 min-w-0">
              <p className="text-xs font-semibold text-[var(--md-primary-text)]">
                Für dich erstellt · {selectedPlaylist.matchScore}% Passung
              </p>
              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[var(--md-on-surface)] [text-wrap:balance]">
                {selectedPlaylist.title}
              </h1>
              <p className="text-sm text-[var(--md-on-surface-variant)] max-w-2xl leading-relaxed">
                {selectedPlaylist.reason}
              </p>
              <p className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)]">
                pizzaschleppa Music · {playlistSongs.length} Titel · {formatTotalRuntime(totalSec)}
              </p>
            </div>
          </div>
        </section>

        <div className="px-4 sm:px-8 pb-8 space-y-4">
          <div className="flex items-center gap-4 py-2">
            <button
              type="button"
              disabled={playlistSongs.length === 0}
              onClick={() => onPlayPlaylist(selectedPlaylist)}
              aria-label={`Playlist abspielen: ${selectedPlaylist.title}`}
              className="w-14 h-14 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white hover:scale-105 active:scale-95 transition-transform shadow-lg shrink-0"
            >
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </button>
            {onShufflePlay && (
              <button
                type="button"
                disabled={playlistSongs.length === 0}
                onClick={() => onShufflePlay(playlistSongs)}
                aria-label="Zufallswiedergabe starten"
                className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] hover:scale-105 transition-all disabled:opacity-40"
              >
                <Shuffle className="w-6 h-6" />
              </button>
            )}
          </div>

          <div className="hidden md:grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.9fr)_auto] items-center gap-3 px-4 pb-2 mb-1 border-b border-[var(--md-outline)] dark:border-white/[0.08] text-xs font-medium text-[var(--md-on-surface-variant)]">
            <span># &nbsp;&nbsp; Titel</span>
            <span>Album</span>
            <span className="pr-2 inline-flex items-center justify-end gap-1">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Dauer</span>
            </span>
          </div>

          <div className="space-y-0.5">
            {playlistSongs.map((song, idx) => (
              <TrackRow
                key={song.id}
                song={song}
                album={albumById.get(song.albumId)}
                index={idx}
                isCurrent={currentSongId === song.id}
                isPlaying={isPlaying}
                isFavorite={favoriteSet.has(song.id)}
                onPlayToggle={(s) => onPlaySong(s, playlistSongs)}
                onToggleFavorite={onToggleFavorite}
                onAddToCollection={onAddToCollection}
                onOpenAlbum={(albumId) => {
                  onSelectPlaylist(null);
                  onSelectAlbum(albumId);
                }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const featuredMix = personalizedPlaylists[0];
  const topGenreSummary =
    tasteProfile.topGenres.length > 0
      ? tasteProfile.topGenres
          .slice(0, 3)
          .map((g) => g.genre)
          .join(' · ')
      : 'Offen';

  const quickShortcuts: (
    | { kind: 'playlist'; id: string; title: string; subtitle: string; coverUrl: string; hue: string; playlist: PersonalizedPlaylist }
    | { kind: 'album'; id: string; title: string; subtitle: string; coverUrl: string; hue: string; album: Album }
  )[] = [
    ...personalizedPlaylists.slice(0, 4).map((p) => ({
      kind: 'playlist' as const,
      id: p.id,
      title: p.title,
      subtitle: `${p.matchScore}% Passung`,
      coverUrl: p.coverUrl,
      hue: '#2563EB',
      playlist: p,
    })),
    ...albums.slice(0, 2).map((a) => ({
      kind: 'album' as const,
      id: a.id,
      title: a.title,
      subtitle: a.artist,
      coverUrl: a.coverUrl,
      hue: a.accentHue,
      album: a,
    })),
  ];

  const ambientTint = hoveredHue || '#2563EB';

  return (
    <div
      className="-mx-4 sm:-mx-6 px-4 sm:px-6 pb-8 space-y-6 transition-colors duration-300"
      style={{
        backgroundImage: `linear-gradient(180deg, ${ambientTint}38 0%, transparent 290px)`,
      }}
    >
      {/* Top Spotify Web Sticky Frosted Filter Chips */}
      <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 backdrop-blur-md bg-[var(--md-surface)]/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
          {(
            [
              { id: 'all', label: 'Alle' },
              { id: 'playlists', label: 'Playlists' },
              { id: 'albums', label: 'Alben' },
              { id: 'flac', label: 'Lossless FLAC' },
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
            onClick={onOpenTasteSettings}
            className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-white/10 dark:bg-white/[0.08] hover:bg-white/20 dark:hover:bg-white/[0.15] text-xs font-medium text-[var(--md-on-surface)] whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--md-primary-text)]" />
            <span>Hörgeschmack</span>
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
              Der Katalog ist noch leer. Lade im Admin-Studio Audio-Dateien hoch — Metadaten und .lrc-Lyrics werden automatisch übernommen — oder sende eine Song-Anfrage.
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

      {/* Spotify Web Quick-Pick 2x3 Shortcut Tiles */}
      {(homeFilter === 'all' || homeFilter === 'playlists') && quickShortcuts.length > 0 && (
        <section className="space-y-4">
          {featuredMix && (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--md-on-surface)]">
                Hallo {userName.split(' ')[0]}
              </h1>
              <span className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)]">
                Klangprofil: {topGenreSummary}
                {tasteProfile.averageBpm > 0 ? ` · Ø ${tasteProfile.averageBpm} BPM` : ''}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {quickShortcuts.map((item) => (
              <div
                key={item.id}
                onMouseEnter={() => setHoveredHue(item.hue)}
                onMouseLeave={() => setHoveredHue(null)}
                className="group relative flex items-center rounded-[4px] overflow-hidden bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] transition-colors"
              >
                <button
                  type="button"
                  onClick={() =>
                    item.kind === 'playlist'
                      ? onSelectPlaylist(item.id)
                      : onSelectAlbum(item.id)
                  }
                  className="flex items-center gap-3 min-w-0 flex-1 pr-3 group-hover:pr-12 text-left h-[52px] sm:h-[60px] transition-[padding] focus-visible:outline-2 focus-visible:outline-[var(--md-primary)]"
                >
                  <ArtworkCover
                    src={item.coverUrl}
                    alt={item.title}
                    title={item.title}
                    accentHue={item.hue}
                    size="sm"
                    className="w-[52px] sm:w-[60px] h-full rounded-none shadow-[4px_0_12px_rgba(0,0,0,0.3)]"
                  />
                  <span className="min-w-0">
                    <span className="block font-display text-[13px] sm:text-sm font-semibold text-[var(--md-on-surface)] truncate">
                      {item.title}
                    </span>
                    <span className="block text-xs text-[var(--md-on-surface-variant)] truncate">
                      {item.subtitle}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (item.kind === 'playlist') {
                      onPlayPlaylist(item.playlist);
                    } else {
                      const albumTracks = songs
                        .filter((s) => s.albumId === item.album.id)
                        .sort((a, b) => a.trackNumber - b.trackNumber);
                      if (albumTracks[0]) onPlaySong(albumTracks[0], albumTracks);
                    }
                  }}
                  aria-label={
                    item.kind === 'playlist'
                      ? `Tagesmix abspielen: ${item.title}`
                      : `Album abspielen: ${item.title}`
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white shadow-lg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:scale-105 active:scale-95 transition-all"
                >
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Spotify Card Shelf: Personalized Playlists */}
      {(homeFilter === 'all' || homeFilter === 'playlists') && personalizedPlaylists.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--md-on-surface)]">
              Für {userName} erstellt
            </h2>
            <button
              type="button"
              onClick={() => setHomeFilter(homeFilter === 'playlists' ? 'all' : 'playlists')}
              className="text-xs font-bold text-[var(--md-on-surface-variant)] hover:underline whitespace-nowrap shrink-0"
            >
              {homeFilter === 'playlists' ? 'Alle Bereiche' : 'Alle anzeigen'}
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 -mx-2">
            {personalizedPlaylists.map((playlist) => (
              <div
                key={playlist.id}
                className="group relative flex flex-col p-3 rounded-md bg-transparent hover:bg-[var(--md-surface-container-low)] transition-colors"
              >
                <div className="relative mb-3">
                  <button
                    type="button"
                    onClick={() => onSelectPlaylist(playlist.id)}
                    className="block w-full text-left rounded-md overflow-hidden shadow-[0_8px_24px_rgba(0,0,0,0.45)] focus-visible:outline-2 focus-visible:outline-[var(--md-primary)]"
                  >
                    <ArtworkCover
                      src={playlist.coverUrl}
                      alt={playlist.title}
                      title={playlist.title}
                      size="lg"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayPlaylist(playlist)}
                    aria-label={`Playlist abspielen: ${playlist.title}`}
                    className="absolute right-2 bottom-2 w-12 h-12 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white shadow-xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 focus-visible:opacity-100 focus-visible:translate-y-0 hover:scale-105 active:scale-95 transition-all duration-200"
                  >
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectPlaylist(playlist.id)}
                  className="text-left space-y-1 min-w-0"
                >
                  <h3 className="font-display font-semibold text-[15px] text-[var(--md-on-surface)] truncate">
                    {playlist.title}
                  </h3>
                  <p className="text-xs text-[var(--md-on-surface-variant)] line-clamp-2 leading-relaxed">
                    {playlist.matchScore}% Passung · {playlist.subtitle}
                  </p>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Spotify Card Shelf: Albums */}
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

      {/* Spotify Catalog Track Table */}
      {songs.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--md-on-surface)]">
              {homeFilter === 'flac' ? 'Studio-Master in FLAC' : 'Alle Titel'}
            </h2>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
              {genres.map((genre) => {
                const active = genreFilter === genre;
                return (
                  <button
                    key={genre}
                    type="button"
                    onClick={() => setGenreFilter(genre)}
                    className={`min-h-[36px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)]'
                        : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)]'
                    }`}
                  >
                    {genre}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredSongs.length === 0 ? (
            <div className="py-10 px-6 text-center rounded-lg bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
              <Disc3 className="w-8 h-8 mx-auto mb-2 opacity-50" />
              Keine Titel im gewählten Filter gefunden.
            </div>
          ) : (
            <div>
              <div className="hidden md:grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.9fr)_auto] items-center gap-3 px-4 pb-2 mb-1 border-b border-[var(--md-outline)] dark:border-white/[0.08] text-xs font-medium text-[var(--md-on-surface-variant)]">
                <span># &nbsp;&nbsp; Titel</span>
                <span>Album</span>
                <span className="pr-2 inline-flex items-center justify-end gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dauer</span>
                </span>
              </div>
              <div className="space-y-0.5">
                {filteredSongs.map((song, idx) => (
                  <TrackRow
                    key={song.id}
                    song={song}
                    album={albumById.get(song.albumId)}
                    index={idx}
                    isCurrent={currentSongId === song.id}
                    isPlaying={isPlaying}
                    isFavorite={favoriteSet.has(song.id)}
                    onPlayToggle={(s) => onPlaySong(s, filteredSongs)}
                    onToggleFavorite={onToggleFavorite}
                    onAddToCollection={onAddToCollection}
                    onOpenAlbum={onSelectAlbum}
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
