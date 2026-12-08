import React, { useMemo } from 'react';
import { Disc3, Heart, MessageSquareQuote, Play, X } from 'lucide-react';
import type { Album, Song } from '../types';
import { formatAudioSpec } from '../utils/audioMetadata';
import { getActiveLyricIndex, parseLyrics } from '../utils/lyrics';
import { ArtworkCover } from './ArtworkCover';

interface NowPlayingPanelProps {
  song: Song | null;
  album?: Album;
  queue: Song[];
  albums: Album[];
  currentTime: number;
  isFavorite: boolean;
  onClose: () => void;
  onToggleFavorite: (song: Song) => void;
  onPlaySong: (song: Song, queue?: Song[]) => void;
  onOpenFullSheet: () => void;
  onOpenAlbum: (albumId: string) => void;
}

export const NowPlayingPanel: React.FC<NowPlayingPanelProps> = ({
  song,
  album,
  queue,
  albums,
  currentTime,
  isFavorite,
  onClose,
  onToggleFavorite,
  onPlaySong,
  onOpenFullSheet,
  onOpenAlbum,
}) => {
  const albumById = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums]);
  const parsedLyrics = useMemo(() => parseLyrics(song?.lyrics ?? ''), [song?.lyrics]);
  const activeLyricIdx = useMemo(() => {
    if (!parsedLyrics.isSynced) return -1;
    return getActiveLyricIndex(parsedLyrics.lines, currentTime);
  }, [parsedLyrics, currentTime]);

  if (!song) {
    return (
      <aside
        aria-label="Aktuelle Wiedergabe Details"
        className="hidden xl:flex flex-col w-[290px] 2xl:w-[320px] shrink-0 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] p-4 justify-between"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-[var(--md-on-surface)]">
            Aktuelle Wiedergabe
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Seitenleiste schließen"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="py-12 text-center space-y-3">
          <Disc3 className="w-10 h-10 mx-auto text-[var(--md-on-surface-variant)] opacity-50" />
          <p className="text-xs text-[var(--md-on-surface-variant)] leading-relaxed">
            Spiele einen Titel ab, um Cover, Audioqualität und Live-Songtext hier zu sehen.
          </p>
        </div>
        <div />
      </aside>
    );
  }

  const coverSrc = song.coverUrl || album?.coverUrl;
  const currentIdx = queue.findIndex((s) => s.id === song.id);
  const nextSong = queue.length > 1 ? queue[(currentIdx + 1) % queue.length] : null;
  const nextAlbum = nextSong ? albumById.get(nextSong.albumId) : undefined;
  const previewLines = parsedLyrics.lines.slice(
    Math.max(0, activeLyricIdx > 0 ? activeLyricIdx - 1 : 0),
    Math.max(3, activeLyricIdx + 3)
  );

  return (
    <aside
      aria-label="Aktuelle Wiedergabe Details"
      className="hidden xl:flex flex-col w-[290px] 2xl:w-[320px] shrink-0 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--md-outline)]">
        <button
          type="button"
          onClick={() => album && onOpenAlbum(album.id)}
          className="text-xs font-bold text-[var(--md-on-surface)] hover:underline truncate text-left"
        >
          {album?.title ?? 'Aktuelle Wiedergabe'}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Seitenleiste schließen"
          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)] shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto spotify-scroll p-4 space-y-5">
        <ArtworkCover
          src={coverSrc}
          alt={song.title}
          title={song.title}
          accentHue={album?.accentHue}
          size="lg"
        />

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onOpenFullSheet}
              className="font-display text-lg font-bold text-[var(--md-on-surface)] hover:underline truncate block max-w-full text-left"
            >
              {song.title}
            </button>
            <p className="text-sm text-[var(--md-on-surface-variant)] truncate">{song.artist}</p>
            <p className="text-xs font-mono-tabular text-[var(--md-primary-text)] mt-1">
              {formatAudioSpec(song, true)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onToggleFavorite(song)}
            aria-label={isFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
            aria-pressed={isFavorite}
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full shrink-0 ${
              isFavorite
                ? 'text-[var(--md-primary-text)]'
                : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
            }`}
          >
            <Heart className={`w-5 h-5 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Live Lyrics Snapshot Card */}
        <div className="p-4 rounded-lg bg-[var(--md-surface-container-low)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--md-on-surface)]">Songtext</span>
            <button
              type="button"
              onClick={onOpenFullSheet}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--md-primary-text)] hover:underline"
            >
              <MessageSquareQuote className="w-3.5 h-3.5" />
              <span>Vollbild</span>
            </button>
          </div>
          {previewLines.length === 0 ? (
            <p className="text-xs text-[var(--md-on-surface-variant)]">
              Keine synchronen Lyrics hinterlegt.
            </p>
          ) : (
            <div className="space-y-1.5 text-sm leading-snug">
              {previewLines.map((line, i) => {
                const realIdx = parsedLyrics.lines.indexOf(line);
                const active = parsedLyrics.isSynced && realIdx === activeLyricIdx;
                return (
                  <p
                    key={`${i}-${line.text}`}
                    className={
                      active
                        ? 'font-semibold text-[var(--md-on-surface)]'
                        : 'text-[var(--md-on-surface-variant)]'
                    }
                  >
                    {line.text}
                  </p>
                );
              })}
            </div>
          )}
        </div>

        {/* Next in Queue Card */}
        {nextSong && (
          <div className="p-4 rounded-lg bg-[var(--md-surface-container-low)] space-y-3">
            <p className="text-xs font-bold text-[var(--md-on-surface)]">
              Als Nächstes in der Warteschlange
            </p>
            <button
              type="button"
              onClick={() => onPlaySong(nextSong, queue)}
              className="group w-full flex items-center gap-3 text-left rounded-md p-1.5 -m-1.5 hover:bg-[var(--md-surface-container)] transition-colors"
            >
              <div className="relative shrink-0">
                <ArtworkCover
                  src={nextSong.coverUrl || nextAlbum?.coverUrl}
                  alt={nextSong.title}
                  accentHue={nextAlbum?.accentHue}
                  size="xs"
                />
                <span className="absolute inset-0 flex items-center justify-center rounded bg-black/50 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--md-on-surface)] truncate">
                  {nextSong.title}
                </p>
                <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                  {nextSong.artist}
                </p>
              </div>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
