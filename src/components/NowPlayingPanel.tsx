import React, { useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  Disc3,
  Heart,
  ListMusic,
  MessageSquareQuote,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type { Album, Song } from '../types';
import { formatAudioSpec } from '../utils/audioMetadata';
import { formatDuration } from '../utils/format';
import { getActiveLyricIndex, getActiveWordIndex, parseLyrics } from '../utils/lyrics';
import { ArtworkCover } from './ArtworkCover';

interface NowPlayingPanelProps {
  song: Song | null;
  album?: Album;
  queue: Song[];
  albums: Album[];
  activeTab: 'now' | 'queue';
  currentTime: number;
  isFavorite: boolean;
  onChangeTab: (tab: 'now' | 'queue') => void;
  onClose: () => void;
  onToggleFavorite: (song: Song) => void;
  onPlaySong: (song: Song, queue?: Song[]) => void;
  onSeek: (timeSec: number) => void;
  onMoveQueueItem: (fromIndex: number, toIndex: number) => void;
  onRemoveQueueItem: (index: number) => void;
  onClearUpcomingQueue: () => void;
  onOpenFullSheet: () => void;
  onOpenAlbum: (albumId: string) => void;
  onOpenArtist?: (artistName: string) => void;
}

export const NowPlayingPanel: React.FC<NowPlayingPanelProps> = ({
  song,
  album,
  queue,
  albums,
  activeTab,
  currentTime,
  isFavorite,
  onChangeTab,
  onClose,
  onToggleFavorite,
  onPlaySong,
  onSeek,
  onMoveQueueItem,
  onRemoveQueueItem,
  onClearUpcomingQueue,
  onOpenFullSheet,
  onOpenAlbum,
  onOpenArtist,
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
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)] hover:text-[var(--md-on-surface)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="py-12 text-center space-y-3">
          <Disc3 className="w-10 h-10 mx-auto text-[var(--md-on-surface-variant)] opacity-50" />
          <p className="text-xs text-[var(--md-on-surface-variant)] leading-relaxed">
            Spiele einen Titel ab, um Cover, Audioqualität, Live-Songtext und Warteschlange hier zu steuern.
          </p>
        </div>
        <div />
      </aside>
    );
  }

  const coverSrc = song.coverUrl || album?.coverUrl;
  const currentIdx = queue.findIndex((s) => s.id === song.id);
  const upcomingEntries =
    currentIdx >= 0
      ? queue.slice(currentIdx + 1).map((item, offset) => ({
          song: item,
          queueIndex: currentIdx + 1 + offset,
        }))
      : queue
          .map((item, idx) => ({ song: item, queueIndex: idx }))
          .filter((entry) => entry.song.id !== song.id);

  const previewUpcoming = upcomingEntries.slice(0, 2);

  const previewLines = parsedLyrics.lines.slice(
    Math.max(0, activeLyricIdx > 0 ? activeLyricIdx - 1 : 0),
    Math.max(3, activeLyricIdx + 3)
  );

  return (
    <aside
      aria-label="Aktuelle Wiedergabe und Warteschlange"
      className="hidden xl:flex flex-col w-[290px] 2xl:w-[320px] shrink-0 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] dark:border-transparent overflow-hidden"
    >
      {/* Header with Aktuell / Warteschlange tabs */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-[var(--md-outline)] dark:border-white/[0.06]">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => onChangeTab('now')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'now'
                ? 'bg-[var(--md-surface-container)] text-[var(--md-on-surface)]'
                : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
            }`}
          >
            Aktuell
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('queue')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'queue'
                ? 'bg-[var(--md-surface-container)] text-[var(--md-on-surface)]'
                : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>Warteschlange</span>
            {upcomingEntries.length > 0 && (
              <span className="font-mono-tabular text-[11px] opacity-75">
                {upcomingEntries.length}
              </span>
            )}
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Seitenleiste schließen"
          className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)] hover:text-[var(--md-on-surface)] shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {activeTab === 'now' ? (
        <div className="flex-1 overflow-y-auto spotify-scroll p-4 space-y-4">
          {album && (
            <button
              type="button"
              onClick={() => onOpenAlbum(album.id)}
              className="text-xs font-semibold text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] hover:underline truncate block max-w-full text-left cursor-pointer"
            >
              {album.title}
            </button>
          )}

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
                className="font-display text-lg font-bold text-[var(--md-on-surface)] hover:underline truncate block max-w-full text-left cursor-pointer"
              >
                {song.title}
              </button>
              {onOpenArtist ? (
                <button
                  type="button"
                  onClick={() => onOpenArtist(song.artist)}
                  className="text-sm text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] hover:underline truncate block max-w-full text-left cursor-pointer"
                >
                  {song.artist}
                </button>
              ) : (
                <p className="text-sm text-[var(--md-on-surface-variant)] truncate">{song.artist}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onToggleFavorite(song)}
              aria-label={isFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
              aria-pressed={isFavorite}
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full shrink-0 transition-transform active:scale-90 cursor-pointer ${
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
                song.musicalKey && song.musicalKey !== '—' ? song.musicalKey : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>

          {/* Live Lyrics Snapshot Card (clickable lines to seek) */}
          <div className="p-4 rounded-lg bg-[var(--md-surface-container-low)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--md-on-surface)]">Songtext</span>
              <button
                type="button"
                onClick={onOpenFullSheet}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--md-primary-text)] hover:underline cursor-pointer"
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
                  const clickable = line.timeSec !== null;
                  const content = line.isInstrumental ? (
                    <span className="tracking-widest opacity-60" aria-label="Instrumentalpause">
                      ♪ · · ·
                    </span>
                  ) : (
                    <>
                      {active && line.words && line.words.length > 0 ? (
                        <span className="block break-words">
                          {(() => {
                            const activeWordIdx = getActiveWordIndex(line.words, currentTime);
                            return line.words.map((word, wIdx) => (
                              <span
                                key={`${wIdx}-${word.timeSec}`}
                                className={
                                  wIdx === activeWordIdx
                                    ? 'text-[var(--md-primary-text)]'
                                    : wIdx < activeWordIdx
                                      ? 'text-[var(--md-on-surface)]'
                                      : 'opacity-45'
                                }
                              >
                                {word.text}
                              </span>
                            ));
                          })()}
                        </span>
                      ) : (
                        <span className="block break-words">{line.text}</span>
                      )}
                      {line.secondaryTexts && line.secondaryTexts.length > 0 && (
                        <span className="block text-xs opacity-75 font-normal break-words">
                          {line.secondaryTexts[0]}
                        </span>
                      )}
                    </>
                  );
                  return clickable ? (
                    <button
                      key={`${i}-${line.timeSec ?? 'plain'}-${line.text}`}
                      type="button"
                      onClick={() => line.timeSec !== null && onSeek(line.timeSec)}
                      className={`w-full text-left rounded px-1.5 py-0.5 -mx-1.5 hover:bg-[var(--md-surface-container)] transition-colors cursor-pointer ${
                        active
                          ? 'font-semibold text-[var(--md-on-surface)]'
                          : 'text-[var(--md-on-surface-variant)]'
                      }`}
                    >
                      {content}
                    </button>
                  ) : (
                    <div
                      key={`${i}-${line.text}`}
                      className={
                        active
                          ? 'font-semibold text-[var(--md-on-surface)]'
                          : 'text-[var(--md-on-surface-variant)]'
                      }
                    >
                      {content}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Next in Queue Preview Card */}
          {previewUpcoming.length > 0 && (
            <div className="p-4 rounded-lg bg-[var(--md-surface-container-low)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[var(--md-on-surface)]">
                  Als Nächstes
                </p>
                <button
                  type="button"
                  onClick={() => onChangeTab('queue')}
                  className="text-xs font-medium text-[var(--md-primary-text)] hover:underline cursor-pointer"
                >
                  Alle ({upcomingEntries.length})
                </button>
              </div>
              <div className="space-y-2.5">
                {previewUpcoming.map(({ song: upcoming }) => {
                  const upcomingAlbum = albumById.get(upcoming.albumId);
                  return (
                    <button
                      key={upcoming.id}
                      type="button"
                      onClick={() => onPlaySong(upcoming, queue)}
                      className="group w-full flex items-center gap-3 text-left rounded-md p-1.5 -m-1.5 hover:bg-[var(--md-surface-container)] transition-colors cursor-pointer"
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
      ) : (
        /* Interactive Queue Tab */
        <div className="flex-1 overflow-y-auto spotify-scroll p-4 space-y-4">
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--md-on-surface-variant)]">
              Läuft gerade
            </p>
            <div className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--md-primary-container)]/50 border border-[var(--md-outline)]">
              <ArtworkCover
                src={coverSrc}
                alt={song.title}
                accentHue={album?.accentHue}
                size="xs"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--md-primary-text)] truncate">
                  {song.title}
                </p>
                <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                  {song.artist}
                </p>
              </div>
              <span className="text-[11px] font-mono-tabular text-[var(--md-on-surface-variant)] shrink-0">
                {formatDuration(song.durationSec)}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--md-on-surface-variant)]">
                Als Nächstes ({upcomingEntries.length})
              </p>
              {upcomingEntries.length > 0 && (
                <button
                  type="button"
                  onClick={onClearUpcomingQueue}
                  className="text-xs font-medium text-[var(--md-on-surface-variant)] hover:text-rose-500 transition-colors cursor-pointer"
                >
                  Leeren
                </button>
              )}
            </div>

            {upcomingEntries.length === 0 ? (
              <p className="text-xs text-[var(--md-on-surface-variant)] py-8 text-center">
                Keine weiteren Titel in der Warteschlange. Nutze die Warteschlangen-Symbole bei jedem Song.
              </p>
            ) : (
              <div className="space-y-1">
                {upcomingEntries.map(({ song: item, queueIndex }, offset) => {
                  const itemAlbum = albumById.get(item.albumId);
                  const canMoveUp = offset > 0;
                  const canMoveDown = offset < upcomingEntries.length - 1;
                  return (
                    <div
                      key={`${item.id}-${queueIndex}`}
                      className="group flex items-center gap-2 p-1.5 rounded-lg hover:bg-[var(--md-surface-container-low)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onPlaySong(item, queue)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="relative shrink-0">
                          <ArtworkCover
                            src={item.coverUrl || itemAlbum?.coverUrl}
                            alt={item.title}
                            accentHue={itemAlbum?.accentHue}
                            size="xs"
                          />
                          <span className="absolute inset-0 flex items-center justify-center rounded bg-black/55 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-[var(--md-on-surface)] truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-[var(--md-on-surface-variant)] truncate">
                            {item.artist}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 opacity-60 group-hover:opacity-100 shrink-0">
                        <button
                          type="button"
                          disabled={!canMoveUp}
                          onClick={() => onMoveQueueItem(queueIndex, queueIndex - 1)}
                          aria-label={`${item.title} nach oben`}
                          className="w-6 h-6 rounded flex items-center justify-center text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!canMoveDown}
                          onClick={() => onMoveQueueItem(queueIndex, queueIndex + 1)}
                          aria-label={`${item.title} nach unten`}
                          className="w-6 h-6 rounded flex items-center justify-center text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveQueueItem(queueIndex)}
                          aria-label={`${item.title} aus Warteschlange entfernen`}
                          className="w-6 h-6 rounded flex items-center justify-center text-[var(--md-on-surface-variant)] hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
