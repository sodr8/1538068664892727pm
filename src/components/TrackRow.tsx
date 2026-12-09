import React from 'react';
import { FolderPlus, Heart, Pause, Play, Trash2 } from 'lucide-react';
import type { Album, Song } from '../types';
import { detectAudioFormat } from '../utils/audioMetadata';
import { formatDuration } from '../utils/format';
import { ArtworkCover } from './ArtworkCover';

interface TrackRowProps {
  song: Song;
  album?: Album;
  index?: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isFavorite: boolean;
  onPlayToggle: (song: Song) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToCollection?: (song: Song) => void;
  onRemoveFromCollection?: (song: Song) => void;
  onOpenAlbum?: (albumId: string) => void;
  compact?: boolean;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  song,
  album,
  index,
  isCurrent,
  isPlaying,
  isFavorite,
  onPlayToggle,
  onToggleFavorite,
  onAddToCollection,
  onRemoveFromCollection,
  onOpenAlbum,
  compact = false,
}) => {
  const coverSrc = song.coverUrl || album?.coverUrl;
  const hasSyncedLyrics = song.lyrics.trim().length > 0;
  const audioFormat = song.audioFormat || detectAudioFormat(song.audioUrl);

  return (
    <div
      className={`group grid grid-cols-[1fr_auto] ${
        compact ? '' : 'md:grid-cols-[minmax(0,2.4fr)_minmax(0,0.9fr)_auto]'
      } items-center gap-3 px-2 sm:px-3 py-1.5 rounded-[4px] transition-colors duration-100 ${
        isCurrent
          ? 'bg-black/5 dark:bg-white/[0.12]'
          : 'hover:bg-black/5 dark:hover:bg-white/[0.08]'
      }`}
    >
      {/* Left: Index (swaps to Play/Pause on hover like Spotify Web) + Artwork + Title & Artist */}
      <div className="flex items-center gap-3 min-w-0">
        {!compact && typeof index === 'number' && (
          <button
            type="button"
            onClick={() => onPlayToggle(song)}
            aria-label={
              isCurrent && isPlaying ? `Pausieren: ${song.title}` : `Abspielen: ${song.title}`
            }
            className="hidden sm:flex w-7 h-7 items-center justify-center shrink-0 text-xs font-mono-tabular focus-visible:outline-2 focus-visible:outline-[var(--md-primary)] rounded"
          >
            <span
              className={`group-hover:hidden ${
                isCurrent ? 'text-[var(--md-primary-text)] font-bold' : 'text-[var(--md-on-surface-variant)]'
              }`}
            >
              {isCurrent && isPlaying ? '▶' : index + 1}
            </span>
            <span className="hidden group-hover:flex items-center justify-center text-[var(--md-on-surface)]">
              {isCurrent && isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onPlayToggle(song)}
          aria-label={
            isCurrent && isPlaying ? `Pausieren: ${song.title}` : `Abspielen: ${song.title}`
          }
          className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-[4px] shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--md-primary)] active:scale-95 transition-transform"
        >
          <ArtworkCover
            src={coverSrc}
            alt={`Cover zu ${song.title}`}
            title={song.title}
            accentHue={album?.accentHue}
            size="xs"
          />
          <span
            className={`sm:hidden absolute inset-0 flex items-center justify-center rounded-[4px] bg-black/55 text-white transition-opacity ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onPlayToggle(song)}
              className={`text-left font-medium text-[15px] truncate hover:underline focus-visible:outline-2 focus-visible:outline-[var(--md-primary)] ${
                isCurrent ? 'text-[var(--md-primary-text)]' : 'text-[var(--md-on-surface)]'
              }`}
            >
              {song.title}
            </button>
            {song.explicit && (
              <span className="text-[11px] font-mono-tabular text-[var(--md-on-surface-variant)] shrink-0">
                E
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-[var(--md-on-surface-variant)] truncate mt-0.5">
            <span className="truncate">{song.artist}</span>
            {!compact && (
              <>
                <span className="hidden sm:inline" aria-hidden="true">
                  ·
                </span>
                <span className="hidden sm:inline shrink-0">{song.genre}</span>
              </>
            )}
            {audioFormat === 'FLAC' && (
              <>
                <span className="hidden sm:inline" aria-hidden="true">
                  ·
                </span>
                <span className="hidden sm:inline font-mono-tabular text-[var(--md-primary-text)] shrink-0">
                  FLAC
                </span>
              </>
            )}
            {!compact && hasSyncedLyrics && (
              <>
                <span className="hidden lg:inline" aria-hidden="true">
                  ·
                </span>
                <span className="hidden lg:inline shrink-0">Lyrics</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Middle (Desktop): Album column */}
      {!compact && (
        <div className="hidden md:flex items-center min-w-0 text-xs text-[var(--md-on-surface-variant)]">
          {album ? (
            onOpenAlbum ? (
              <button
                type="button"
                onClick={() => onOpenAlbum(album.id)}
                className="truncate hover:text-[var(--md-on-surface)] hover:underline text-left"
              >
                {album.title}
              </button>
            ) : (
              <span className="truncate">{album.title}</span>
            )
          ) : (
            <span>—</span>
          )}
        </div>
      )}

      {/* Right: Telemetry + Actions + Duration */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        {!compact && (
          <div className="hidden xl:flex items-center gap-3 text-xs font-mono-tabular text-[var(--md-on-surface-variant)] mr-2">
            <span className={audioFormat === 'FLAC' ? 'text-[var(--md-primary-text)]' : ''}>
              {audioFormat}
            </span>
            {song.bpm > 0 && <span>{song.bpm} BPM</span>}
            <span>{song.playCount}×</span>
          </div>
        )}

        <button
          type="button"
          onClick={() => onToggleFavorite(song)}
          aria-label={
            isFavorite
              ? `Aus Favoriten entfernen: ${song.title}`
              : `Zu Favoriten hinzufügen: ${song.title}`
          }
          aria-pressed={isFavorite}
          className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-[var(--md-primary)] ${
            isFavorite
              ? 'text-[var(--md-primary-text)]'
              : 'text-[var(--md-on-surface-variant)] md:opacity-60 md:group-hover:opacity-100 hover:text-[var(--md-on-surface)]'
          }`}
        >
          <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
        </button>

        {onAddToCollection && (
          <button
            type="button"
            onClick={() => onAddToCollection(song)}
            aria-label={`Zu Playlist hinzufügen: ${song.title}`}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] md:opacity-60 md:group-hover:opacity-100 hover:text-[var(--md-on-surface)] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--md-primary)]"
          >
            <FolderPlus className="w-4 h-4" />
          </button>
        )}

        {onRemoveFromCollection && (
          <button
            type="button"
            onClick={() => onRemoveFromCollection(song)}
            aria-label={`Aus Playlist entfernen: ${song.title}`}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-red-500/10 hover:text-red-500 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--md-primary)]"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}

        <span className="w-11 text-right font-mono-tabular text-xs text-[var(--md-on-surface-variant)] pr-1">
          {formatDuration(song.durationSec)}
        </span>
      </div>
    </div>
  );
};
