import React, { useMemo } from 'react';
import { AudioLines, Disc3, Heart, MessageSquareQuote, Play, X } from 'lucide-react';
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
        className="hidden xl:flex flex-col w-[290px] 2xl:w-[320px] shrink-0 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] dark:border-transparent p-4 justify-between"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-[var(--md-on-surface)]">
            Aktuelle Wiedergabe
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Seitenleiste schließen"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)] hover:text-[var(--md-on-surface)]"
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
  const upcomingSongs: Song[] = [];
  if (queue.length > 1) {
    const startIdx = currentIdx >= 0 ? currentIdx : 0;
    for (let offset = 1; offset <= Math.min(2, queue.length - 1); offset++) {
      upcomingSongs.push(queue[(startIdx + offset) % queue.length]);
    }
  }

  const previewLines = parsedLyrics.lines.slice(
    Math.max(0, activeLyricIdx > 0 ? activeLyricIdx - 1 : 0),
    Math.max(3, activeLyricIdx + 3)
  );

  return (
    <aside
      aria-label="Aktuelle Wiedergabe Details"
      className="hidden xl:flex flex-col w-[290px] 2xl:w-[320px] shrink-0 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] dark:border-transparent overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--md-outline)] dark:border-white/[0.06]">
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
          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)] hover:text-[var(--md-on-surface)] shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto spotify-scroll p-4 space-y-4">
        <div className="shadow-[0_12px_32px_rgba(0,0,0,0.45)] rounded-lg overflow-hidden">
          <ArtworkCover
            src={coverSrc}
            alt={song.title}
            title={song.title}
            accentHue={album?.accentHue}
            size="lg"
          />
        </div>

        <div className="flex items-start justify-between gap-2 pt-0.5">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onOpenFullSheet}
              className="font-display text-lg font-bold text-[var(--md-on-surface)] hover:underline truncate block max-w-full text-left"
            >
              {song.title}
            </button>
            <p className="text-sm text-[var(--md-on-surface-variant)] truncate">{song.artist}</p>
          </div>
          <button
            type="button"
            onClick={() => onToggleFavorite(song)}
            aria-label={isFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
            aria-pressed={isFavorite}
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full shrink-0 transition-transform active:scale-90 ${
              isFavorite
                ? 'text-[var(--md-primary-text)]'
                : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
            }`}
          >
            <Heart className={`w-5 h-5 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Audio Quality & Studio Metadata Card */}
        <div className="p-3.5 rounded-lg bg-[var(--md-surface-container-low)] space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--md-on-surface)] whitespace-nowrap">
              <AudioLines className="w-3.5 h-3.5 text-[var(--md-primary-text)] shrink-0" aria-hidden="true" />
              <span>Audio-Qualität</span>
            </span>
            <span className="text-[11px] font-mono-tabular font-semibold text-[var(--md-primary-text)] whitespace-nowrap">
              {song.audioFormat || 'FLAC'}
            </span>
          </div>
          <p className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)] truncate">
            {[
              formatAudioSpec(song, true),
              song.bpm > 0 ? `${song.bpm} BPM` : '',
              song.musicalKey && song.musicalKey !== '—' ? song.musicalKey : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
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

        {/* Next in Queue Card (2 upcoming tracks) */}
        {upcomingSongs.length > 0 && (
          <div className="p-4 rounded-lg bg-[var(--md-surface-container-low)] space-y-3">
            <p className="text-xs font-bold text-[var(--md-on-surface)]">
              Als Nächstes in der Warteschlange
            </p>
            <div className="space-y-2.5">
              {upcomingSongs.map((upcoming) => {
                const upcomingAlbum = albumById.get(upcoming.albumId);
                return (
                  <button
                    key={upcoming.id}
                    type="button"
                    onClick={() => onPlaySong(upcoming, queue)}
                    className="group w-full flex items-center gap-3 text-left rounded-md p-1.5 -m-1.5 hover:bg-[var(--md-surface-container)] transition-colors"
                  >
                    <div className="relative shrink-0">
                      <ArtworkCover
                        src={upcoming.coverUrl || upcomingAlbum?.coverUrl}
                        alt={upcoming.title}
                        accentHue={upcomingAlbum?.accentHue}
                        size="xs"
                      />
                      <span className="absolute inset-0 flex items-center justify-center rounded bg-black/55 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[var(--md-on-surface)] truncate">
                        {upcoming.title}
                      </p>
                      <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                        {upcoming.artist}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
