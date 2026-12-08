import React, { useRef } from 'react';
import {
  ChevronUp,
  FolderPlus,
  Heart,
  ListMusic,
  Maximize2,
  MessageSquareQuote,
  PanelRight,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Album, Song } from '../types';
import { detectAudioFormat, formatAudioSpec } from '../utils/audioMetadata';
import { formatDuration } from '../utils/format';
import { ArtworkCover } from './ArtworkCover';

interface PlayerBarProps {
  song: Song | null;
  album?: Album;
  isPlaying: boolean;
  isFavorite: boolean;
  shuffle: boolean;
  repeat: boolean;
  rightPanelOpen: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onToggleFavorite: (song: Song) => void;
  onAddToCollection: (song: Song) => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onOpenSheet: () => void;
  onToggleRightPanel: () => void;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({
  song,
  album,
  isPlaying,
  isFavorite,
  shuffle,
  repeat,
  rightPanelOpen,
  currentTime,
  duration,
  volume,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleShuffle,
  onToggleRepeat,
  onToggleFavorite,
  onAddToCollection,
  onSeek,
  onVolumeChange,
  onOpenSheet,
  onToggleRightPanel,
}) => {
  const prevVolumeRef = useRef(0.85);

  if (!song) {
    return (
      <aside
        aria-label="Aktuelle Wiedergabe"
        className="hidden md:grid md:grid-cols-3 fixed bottom-0 left-0 right-0 h-[84px] bg-[var(--md-canvas)] px-4 items-center gap-6 z-30 border-t border-[var(--md-outline)]"
      >
        <div className="flex items-center gap-3 text-xs text-[var(--md-on-surface-variant)]">
          <span>Wähle einen Titel aus, um die Wiedergabe zu starten.</span>
        </div>
        <div className="flex items-center justify-center gap-3 text-[var(--md-on-surface-variant)] opacity-50">
          <SkipBack className="w-4 h-4" />
          <span className="w-8 h-8 rounded-full bg-[var(--md-surface-container-high)] flex items-center justify-center">
            <Play className="w-4 h-4 ml-0.5" />
          </span>
          <SkipForward className="w-4 h-4" />
        </div>
        <div aria-hidden="true" />
      </aside>
    );
  }

  const effectiveDuration = duration > 0 ? duration : song.durationSec;
  const progressPct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const coverSrc = song.coverUrl || album?.coverUrl;
  const audioFormat = song.audioFormat || detectAudioFormat(song.audioUrl);
  const detailedSpec = formatAudioSpec(song, true);

  const handleToggleMute = () => {
    if (volume > 0) {
      prevVolumeRef.current = volume;
      onVolumeChange(0);
    } else {
      onVolumeChange(prevVolumeRef.current > 0 ? prevVolumeRef.current : 0.75);
    }
  };

  return (
    <aside
      aria-label="Aktuelle Wiedergabe"
      className="fixed left-2 right-2 bottom-[62px] md:left-0 md:right-0 md:bottom-0 z-30"
    >
      {/* Mobile Compact Floating Spotify Mini-Bar */}
      <div className="md:hidden glass-panel rounded-xl border border-[var(--md-outline)] overflow-hidden shadow-xl">
        <div className="h-[56px] px-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenSheet}
            aria-label={`Vollbild-Player und Songtext öffnen: ${song.title}`}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left min-h-[44px]"
          >
            <ArtworkCover
              src={coverSrc}
              alt={song.title}
              accentHue={album?.accentHue}
              size="xs"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--md-on-surface)] truncate">
                {song.title}
              </p>
              <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                {song.artist} · {audioFormat}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onToggleFavorite(song)}
              aria-label={
                isFavorite ? `Aus Favoriten entfernen: ${song.title}` : `Zu Favoriten hinzufügen: ${song.title}`
              }
              aria-pressed={isFavorite}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full ${
                isFavorite ? 'text-[var(--md-primary-text)]' : 'text-[var(--md-on-surface-variant)]'
              }`}
            >
              <Heart className={`w-5 h-5 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Wiedergabe pausieren' : 'Wiedergabe starten'}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--md-on-surface)]"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </button>
          </div>
        </div>
        <div className="h-[2px] w-full bg-[var(--md-outline)]">
          <div className="h-full bg-[var(--md-primary-text)]" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {/* Desktop / iPad Authentic 3-Column Spotify Web Bar */}
      <div className="hidden md:grid grid-cols-[minmax(0,1fr)_minmax(340px,1.35fr)_minmax(0,1fr)] items-center gap-4 h-[84px] px-4 bg-[var(--md-canvas)]">
        {/* Left: Artwork + Title/Artist + Favorite/Playlist */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenSheet}
            aria-label={`Vollbild-Player und Songtext öffnen: ${song.title}`}
            className="group/art flex items-center gap-3 min-w-0 text-left pr-2 transition-colors min-h-[56px]"
          >
            <div className="relative shrink-0">
              <ArtworkCover
                src={coverSrc}
                alt={song.title}
                accentHue={album?.accentHue}
                size="md"
              />
              <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 group-hover/art:opacity-100 transition-opacity">
                <ChevronUp className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--md-on-surface)] hover:underline truncate max-w-[180px] xl:max-w-[240px]">
                {song.title}
              </p>
              <p className="text-xs text-[var(--md-on-surface-variant)] truncate max-w-[180px] xl:max-w-[240px]">
                {song.artist}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onToggleFavorite(song)}
            aria-label={isFavorite ? `Aus Favoriten entfernen: ${song.title}` : `Zu Favoriten hinzufügen: ${song.title}`}
            aria-pressed={isFavorite}
            className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full transition-colors shrink-0 ${
              isFavorite
                ? 'text-[var(--md-primary-text)]'
                : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
            }`}
          >
            <Heart className={`w-[18px] h-[18px] ${isFavorite ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => onAddToCollection(song)}
            aria-label={`Zu Playlist hinzufügen: ${song.title}`}
            className="hidden lg:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] transition-colors shrink-0"
          >
            <FolderPlus className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Center: Spotify Transport Buttons + Thin Scrubber */}
        <div className="flex flex-col items-center justify-center gap-1 max-w-[600px] w-full mx-auto">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="Zufallswiedergabe"
              aria-pressed={shuffle}
              className={`relative min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full transition-colors ${
                shuffle ? 'text-[var(--md-primary-text)]' : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
              }`}
            >
              <Shuffle className="w-4 h-4" />
              {shuffle && (
                <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[var(--md-primary-text)]" />
              )}
            </button>

            <button
              type="button"
              onClick={onPrev}
              aria-label="Vorheriger Titel"
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] transition-colors"
            >
              <SkipBack className="w-[18px] h-[18px] fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Wiedergabe pausieren' : 'Wiedergabe starten'}
              className="w-8 h-8 flex items-center justify-center rounded-full bg-[var(--md-on-surface)] text-[var(--md-canvas)] hover:scale-106 active:scale-95 transition-transform"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Nächster Titel"
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] transition-colors"
            >
              <SkipForward className="w-[18px] h-[18px] fill-current" />
            </button>

            <button
              type="button"
              onClick={onToggleRepeat}
              aria-label="Wiederholen"
              aria-pressed={repeat}
              className={`relative min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full transition-colors ${
                repeat ? 'text-[var(--md-primary-text)]' : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
              }`}
            >
              <Repeat className="w-4 h-4" />
              {repeat && (
                <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[var(--md-primary-text)]" />
              )}
            </button>
          </div>

          <div className="group/scrub flex items-center gap-2.5 w-full">
            <span className="font-mono-tabular text-[11px] text-[var(--md-on-surface-variant)] w-9 text-right shrink-0">
              {formatDuration(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={effectiveDuration}
              step={0.1}
              value={Math.min(currentTime, effectiveDuration)}
              onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
              aria-label="Wiedergabeposition"
              className="md-slider flex-1"
              style={{
                background: `linear-gradient(to right, var(--md-primary-text) ${progressPct}%, rgba(150,150,160,0.3) ${progressPct}%)`,
                height: '4px',
                borderRadius: '9999px',
              }}
            />
            <span className="font-mono-tabular text-[11px] text-[var(--md-on-surface-variant)] w-9 shrink-0">
              {formatDuration(effectiveDuration)}
            </span>
          </div>
        </div>

        {/* Right: Lossless Spec + Now Playing Panel + Lyrics + Queue + Mute/Volume + Fullscreen */}
        <div className="flex items-center justify-end gap-1 min-w-0">
          <span
            className={`hidden 2xl:inline font-mono-tabular text-[11px] mr-1.5 whitespace-nowrap ${
              audioFormat === 'FLAC' ? 'text-[var(--md-primary-text)]' : 'text-[var(--md-on-surface-variant)]'
            }`}
          >
            {detailedSpec}
          </span>

          <button
            type="button"
            onClick={onToggleRightPanel}
            aria-label="Aktuelle Wiedergabe Seitenleiste umschalten"
            aria-pressed={rightPanelOpen}
            className={`hidden xl:flex relative min-w-[34px] min-h-[34px] items-center justify-center rounded-full transition-colors ${
              rightPanelOpen
                ? 'text-[var(--md-primary-text)]'
                : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
            }`}
          >
            <PanelRight className="w-4 h-4" />
            {rightPanelOpen && (
              <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[var(--md-primary-text)]" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSheet}
            aria-label="Songtext und Warteschlange öffnen"
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] transition-colors"
          >
            <MessageSquareQuote className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleRightPanel}
            aria-label="Warteschlange anzeigen"
            className="hidden xl:flex min-w-[34px] min-h-[34px] items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] transition-colors"
          >
            <ListMusic className="w-4 h-4" />
          </button>

          <div className="hidden lg:flex items-center gap-1.5 ml-1">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={volume === 0 ? 'Ton einschalten' : 'Ton stummschalten'}
              className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] transition-colors shrink-0"
            >
              {volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={volume}
              onChange={(e) => onVolumeChange(Number.parseFloat(e.target.value))}
              aria-label="Lautstärke"
              className="md-slider w-20"
              style={{
                background: `linear-gradient(to right, var(--md-on-surface) ${volume * 100}%, rgba(150,150,160,0.3) ${volume * 100}%)`,
                height: '4px',
                borderRadius: '9999px',
              }}
            />
          </div>

          <button
            type="button"
            onClick={onOpenSheet}
            aria-label="Vollbild-Player öffnen"
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
