import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  FolderPlus,
  Heart,
  ListMusic,
  Maximize2,
  MessageSquareQuote,
  Minimize2,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { Album, Song } from '../types';
import { formatAudioSpec } from '../utils/audioMetadata';
import { formatDuration } from '../utils/format';
import { getActiveLyricIndex, getActiveWordIndex, parseLyrics, type LyricLine } from '../utils/lyrics';
import type { RepeatMode } from '../utils/playbackQueue';
import { ArtworkCover } from './ArtworkCover';
import type { AudioToolsTab, SleepTimerMode } from './AudioToolsModal';

interface NowPlayingSheetProps {
  open: boolean;
  song: Song | null;
  album?: Album;
  queue: Song[];
  albums: Album[];
  isPlaying: boolean;
  isFavorite: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  equalizerActive: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  currentTime: number;
  duration: number;
  volume: number;
  showAudioSpecs?: boolean;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToCollection: (song: Song) => void;
  onPlayFromQueue: (song: Song) => void;
  onMoveQueueItem: (fromIndex: number, toIndex: number) => void;
  onRemoveQueueItem: (index: number) => void;
  onClearUpcomingQueue: () => void;
  onOpenAudioTools: (tab?: AudioToolsTab) => void;
  onOpenArtist?: (artistName: string) => void;
}

export const NowPlayingSheet: React.FC<NowPlayingSheetProps> = ({
  open,
  song,
  album,
  queue,
  albums,
  isPlaying,
  isFavorite,
  shuffle,
  repeatMode,
  equalizerActive,
  sleepTimerMode,
  sleepTimerRemainingSec,
  currentTime,
  duration,
  volume,
  showAudioSpecs = true,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
  onSeek,
  onVolumeChange,
  onToggleFavorite,
  onAddToCollection,
  onPlayFromQueue,
  onMoveQueueItem,
  onRemoveQueueItem,
  onClearUpcomingQueue,
  onOpenAudioTools,
  onOpenArtist,
}) => {
  const [rightTab, setRightTab] = useState<'lyrics' | 'queue'>('lyrics');
  const [lyricsFullscreen, setLyricsFullscreen] = useState(false);
  const [autoScrollPaused, setAutoScrollPaused] = useState(false);
  const [lyricShiftSec, setLyricShiftSec] = useState(0);
  const [smoothTime, setSmoothTime] = useState(currentTime);

  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const programmaticScrollRef = useRef(false);
  const pauseTimerRef = useRef<number | null>(null);
  const clockSyncRef = useRef<{ baseTime: number; capturedAtMs: number }>({
    baseTime: currentTime,
    capturedAtMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  const albumById = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums]);

  const parsedLyrics = useMemo(() => parseLyrics(song?.lyrics ?? ''), [song?.lyrics]);

  useEffect(() => {
    clockSyncRef.current = {
      baseTime: currentTime,
      capturedAtMs: performance.now(),
    };
    setSmoothTime(currentTime);
  }, [currentTime, song?.id]);

  useEffect(() => {
    if (!open || !isPlaying || !parsedLyrics.isEnhanced || rightTab !== 'lyrics') {
      return;
    }
    let rafId = 0;
    const tick = () => {
      const elapsedSec = (performance.now() - clockSyncRef.current.capturedAtMs) / 1000;
      const interpolated = clockSyncRef.current.baseTime + Math.min(0.35, Math.max(0, elapsedSec));
      setSmoothTime(interpolated);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, isPlaying, parsedLyrics.isEnhanced, rightTab]);

  const lyricClockSec = parsedLyrics.isEnhanced ? smoothTime : currentTime;

  const activeLyricIdx = useMemo(() => {
    if (!parsedLyrics.isSynced) return -1;
    return getActiveLyricIndex(parsedLyrics.lines, lyricClockSec, lyricShiftSec);
  }, [parsedLyrics, lyricClockSec, lyricShiftSec]);

  const renderLyricPrimaryText = (line: LyricLine, isActive: boolean) => {
    if (!isActive || !line.words || line.words.length === 0) {
      return <span className="block">{line.text}</span>;
    }
    const activeWordIdx = getActiveWordIndex(line.words, lyricClockSec, lyricShiftSec);
    const effectivePlayhead = lyricClockSec - lyricShiftSec;
    return (
      <span className="block">
        {line.words.map((word, wIdx) => {
          const isCurrentWord =
            wIdx === activeWordIdx &&
            (word.endTimeSec === null || effectivePlayhead <= word.endTimeSec + 0.08);
          const isSung =
            wIdx < activeWordIdx ||
            (wIdx === activeWordIdx && word.endTimeSec !== null && effectivePlayhead > word.endTimeSec + 0.08);
          return (
            <span
              key={`${wIdx}-${word.timeSec}`}
              className={`transition-colors duration-150 ${
                isCurrentWord
                  ? 'text-[var(--md-primary-text)]'
                  : isSung
                    ? 'text-[var(--md-on-surface)]'
                    : 'text-[var(--md-on-surface)] opacity-45'
              }`}
            >
              {word.text}
            </span>
          );
        })}
      </span>
    );
  };

  const adjustLyricShift = (deltaSec: number) => {
    setLyricShiftSec((prev) => {
      const next = Math.round((prev + deltaSec) * 100) / 100;
      return Math.max(-10, Math.min(10, next));
    });
  };

  const formattedLyricShift =
    lyricShiftSec === 0
      ? 'Sync'
      : `${lyricShiftSec > 0 ? '+' : ''}${lyricShiftSec.toFixed(2).replace('.', ',').replace(/,00$/, '')}s`;

  const pauseAutoScrollTemporarily = () => {
    setAutoScrollPaused(true);
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
    }
    pauseTimerRef.current = window.setTimeout(() => {
      setAutoScrollPaused(false);
      pauseTimerRef.current = null;
    }, 4500);
  };

  const resumeAutoScroll = () => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    setAutoScrollPaused(false);
  };

  const scrollActiveLineToCenter = (behavior: ScrollBehavior = 'smooth') => {
    const container = lyricsContainerRef.current;
    if (!container || activeLyricIdx < 0) return;
    const activeEl = lineRefs.current.get(activeLyricIdx);
    if (!activeEl) return;

    const containerRect = container.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    const currentScrollTop = container.scrollTop;
    const offsetInContainer = activeRect.top - containerRect.top + currentScrollTop;
    const targetTop = Math.max(
      0,
      offsetInContainer - container.clientHeight / 2 + activeEl.clientHeight / 2
    );

    programmaticScrollRef.current = true;
    container.scrollTo({ top: targetTop, behavior });
    window.setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 350);
  };

  useEffect(() => {
    return () => {
      if (pauseTimerRef.current !== null) {
        window.clearTimeout(pauseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    resumeAutoScroll();
    setLyricShiftSec(0);
    if (lyricsContainerRef.current) {
      lyricsContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [song?.id, open]);

  useEffect(() => {
    if (!open || rightTab !== 'lyrics' || !parsedLyrics.isSynced) return;
    if (activeLyricIdx < 0 || autoScrollPaused) return;
    scrollActiveLineToCenter('smooth');
  }, [activeLyricIdx, open, rightTab, parsedLyrics.isSynced, autoScrollPaused]);

  useEffect(() => {
    if (!open || rightTab !== 'lyrics') return;
    const timer = window.setTimeout(() => {
      if (activeLyricIdx >= 0) {
        scrollActiveLineToCenter('auto');
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [lyricsFullscreen, rightTab, open]);

  useEffect(() => {
    if (!open) {
      setLyricsFullscreen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !lyricsFullscreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLyricsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, lyricsFullscreen]);

  if (!open || !song) return null;

  const effectiveDuration = duration > 0 ? duration : song.durationSec;
  const progressPct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const coverSrc = song.coverUrl || album?.coverUrl;
  const currentIdx = queue.findIndex((item) => item.id === song.id);
  const hasUpcoming = currentIdx >= 0 ? currentIdx < queue.length - 1 : queue.length > 1;

  const repeatLabel =
    repeatMode === 'one'
      ? 'Wiederholen: Titel'
      : repeatMode === 'all'
        ? 'Wiederholen: Warteschlange'
        : 'Wiederholen: Aus';

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--md-surface)] flex flex-col overflow-hidden"
      style={{
        backgroundImage:
          'linear-gradient(180deg, rgba(37, 99, 235, 0.34) 0%, var(--md-surface) 58%)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Vollbild-Player"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 sm:px-8 h-16 border-b border-[var(--md-outline)] shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Player schließen"
          className="inline-flex items-center gap-2 min-h-[44px] px-3 -ml-2 rounded-full text-sm font-medium text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-low)] cursor-pointer"
        >
          <ChevronDown className="w-5 h-5" />
          <span>Zurück</span>
        </button>

        <div className="text-center min-w-0 px-2">
          <p className="text-xs font-medium text-[var(--md-on-surface-variant)] truncate">
            {album ? `Aus dem Album „${album.title}“` : 'Aktuelle Wiedergabe'}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onOpenAudioTools(sleepTimerMode !== 'off' ? 'sleep' : 'equalizer')}
            title="Equalizer & Sleep-Timer"
            aria-label="Equalizer und Sleep-Timer öffnen"
            className={`min-w-[44px] min-h-[44px] px-2 flex items-center justify-center gap-1.5 rounded-full transition-colors cursor-pointer ${
              equalizerActive || sleepTimerMode !== 'off'
                ? 'text-[var(--md-primary-text)] bg-[var(--md-primary-container)]/60'
                : 'text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-low)]'
            }`}
          >
            {sleepTimerMode !== 'off' ? (
              <>
                <Moon className="w-4 h-4" />
                <span className="hidden sm:inline text-xs font-mono-tabular font-semibold">
                  {sleepTimerMode === 'end-of-track'
                    ? 'Titelende'
                    : sleepTimerRemainingSec !== null
                      ? formatDuration(sleepTimerRemainingSec)
                      : 'Timer'}
                </span>
              </>
            ) : (
              <Sliders className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onAddToCollection(song)}
            aria-label={`Zu Playlist hinzufügen: ${song.title}`}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-low)] cursor-pointer"
          >
            <FolderPlus className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Content: Fullscreen Lyrics OR Split Player + Lyrics Window */}
      {lyricsFullscreen ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 max-w-4xl w-full mx-auto px-4 sm:px-8 py-4 sm:py-6 flex flex-col">
            <div className="flex items-center justify-between gap-4 pb-3 shrink-0">
              <div className="min-w-0">
                <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--md-on-surface)] truncate">
                  {song.title}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--md-on-surface-variant)] truncate">
                  {song.artist}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {parsedLyrics.isSynced && (
                  <div
                    className="inline-flex items-center rounded-full bg-[var(--md-surface-container)] p-0.5 text-xs"
                    aria-label="Songtext-Timing feinjustieren"
                  >
                    <button
                      type="button"
                      onClick={() => adjustLyricShift(-0.25)}
                      title="Songtext 0,25 s früher"
                      aria-label="Songtext 0,25 Sekunden früher"
                      className="min-w-[28px] min-h-[28px] px-1.5 rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)] font-mono-tabular cursor-pointer"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() => setLyricShiftSec(0)}
                      title="Timing-Versatz zurücksetzen"
                      className={`min-h-[28px] px-2 rounded-full font-mono-tabular text-[11px] font-medium cursor-pointer ${
                        lyricShiftSec !== 0
                          ? 'text-[var(--md-primary-text)]'
                          : 'text-[var(--md-on-surface-variant)]'
                      }`}
                    >
                      {formattedLyricShift}
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustLyricShift(0.25)}
                      title="Songtext 0,25 s später"
                      aria-label="Songtext 0,25 Sekunden später"
                      className="min-w-[28px] min-h-[28px] px-1.5 rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)] font-mono-tabular cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                )}
                {parsedLyrics.isSynced && autoScrollPaused && activeLyricIdx >= 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      resumeAutoScroll();
                      scrollActiveLineToCenter('smooth');
                    }}
                    className="min-h-[36px] px-3 rounded-full bg-[var(--md-primary-container)] text-[var(--md-primary-text)] text-xs font-medium cursor-pointer"
                  >
                    Synchronisieren
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLyricsFullscreen(false)}
                  aria-label="Songtext-Vollbild beenden"
                  title="Zurück zum geteilten Player"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-[var(--md-surface-container)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-high)] transition-colors cursor-pointer"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              ref={lyricsContainerRef}
              onWheel={() => {
                if (!programmaticScrollRef.current) {
                  pauseAutoScrollTemporarily();
                }
              }}
              onTouchStart={() => {
                pauseAutoScrollTemporarily();
              }}
              className="relative flex-1 min-h-0 overflow-y-auto spotify-scroll px-1 sm:px-3"
            >
              {parsedLyrics.lines.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center text-sm text-[var(--md-on-surface-variant)]">
                  Für diesen Titel wurden noch keine Lyrics hinterlegt.
                </div>
              ) : (
                <div className="space-y-3 py-16 sm:py-24">
                  {parsedLyrics.lines.map((line, idx) => {
                    const isActive = parsedLyrics.isSynced && idx === activeLyricIdx;
                    const isPast = parsedLyrics.isSynced && activeLyricIdx >= 0 && idx < activeLyricIdx;
                    const clickable = line.timeSec !== null;
                    const displayTime =
                      line.timeSec !== null ? Math.max(0, line.timeSec + lyricShiftSec) : null;
                    return (
                      <button
                        key={`${idx}-${line.timeSec ?? 'plain'}-${line.text}`}
                        ref={(el) => {
                          if (el) lineRefs.current.set(idx, el);
                          else lineRefs.current.delete(idx);
                        }}
                        type="button"
                        disabled={!clickable}
                        onClick={() => {
                          if (displayTime !== null) {
                            resumeAutoScroll();
                            onSeek(displayTime);
                          }
                        }}
                        className={`w-full text-left px-4 py-3 rounded-2xl transition-all duration-300 flex items-baseline gap-3 ${
                          clickable ? 'cursor-pointer hover:bg-[var(--md-surface-container-low)]' : 'cursor-default'
                        } ${
                          line.isInstrumental
                            ? isActive
                              ? 'bg-[var(--md-surface-container)]/70 text-[var(--md-primary-text)] text-lg sm:text-xl font-medium'
                              : 'text-[var(--md-on-surface-variant)] opacity-45 text-base sm:text-lg'
                            : isActive
                              ? 'bg-[var(--md-primary-container)]/75 text-[var(--md-on-surface)] font-display text-2xl sm:text-3xl font-bold scale-[1.01]'
                              : isPast
                                ? 'text-[var(--md-on-surface-variant)] opacity-55 text-lg sm:text-2xl font-medium'
                                : 'text-[var(--md-on-surface-variant)] opacity-80 text-lg sm:text-2xl font-medium'
                        }`}
                      >
                        {displayTime !== null && (
                          <span className="font-mono-tabular text-xs opacity-60 shrink-0 w-10">
                            {formatDuration(displayTime)}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-snug">
                          {line.isInstrumental ? (
                            <span className="tracking-widest" aria-label="Instrumentalpause">
                              ♪ · · ·
                            </span>
                          ) : (
                            <>
                              {renderLyricPrimaryText(line, isActive)}
                              {line.secondaryTexts && line.secondaryTexts.length > 0 && (
                                <span className="block mt-1 space-y-0.5">
                                  {line.secondaryTexts.map((sub, subIdx) => (
                                    <span
                                      key={subIdx}
                                      className="block text-sm sm:text-lg font-sans font-normal opacity-80"
                                    >
                                      {sub}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Compact Bottom Transport in Lyrics Fullscreen */}
          <div className="shrink-0 border-t border-[var(--md-outline)] bg-[var(--md-surface)]/80 backdrop-blur-md px-4 sm:px-8 py-3">
            <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center gap-3 sm:gap-6">
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Vorheriger Titel"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-low)] cursor-pointer"
                >
                  <SkipBack className="w-5 h-5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pausieren' : 'Abspielen'}
                  className="w-11 h-11 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white shadow hover:opacity-92 cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="w-5 h-5 fill-current" />
                  ) : (
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Nächster Titel"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-low)] cursor-pointer"
                >
                  <SkipForward className="w-5 h-5 fill-current" />
                </button>
              </div>
              <div className="flex-1 w-full flex items-center gap-3">
                <span className="font-mono-tabular text-xs text-[var(--md-on-surface-variant)] w-10 text-right">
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
                    background: `linear-gradient(to right, var(--md-primary) ${progressPct}%, var(--md-outline) ${progressPct}%)`,
                    height: '4px',
                    borderRadius: '9999px',
                  }}
                />
                <span className="font-mono-tabular text-xs text-[var(--md-on-surface-variant)] w-10">
                  {formatDuration(effectiveDuration)}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 lg:py-10 grid grid-cols-1 lg:grid-cols-[420px_1fr] gap-8 lg:gap-12 items-start">
            {/* Left: Artwork & Transport */}
            <div className="space-y-6">
              <div className="max-w-[340px] sm:max-w-[380px] mx-auto lg:max-w-none">
                <ArtworkCover
                  src={coverSrc}
                  alt={`Cover ${song.title}`}
                  title={song.title}
                  accentHue={album?.accentHue}
                  size="xl"
                />
              </div>

              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--md-on-surface)] truncate">
                    {song.title}
                  </h2>
                  {onOpenArtist ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenArtist(song.artist);
                      }}
                      className="text-base text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] hover:underline truncate mt-0.5 block max-w-full text-left cursor-pointer"
                    >
                      {song.artist}
                    </button>
                  ) : (
                    <p className="text-base text-[var(--md-on-surface-variant)] truncate mt-0.5">
                      {song.artist}
                    </p>
                  )}
                  {(song.musicalKey || showAudioSpecs) && (
                    <p className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)] mt-2">
                      {[
                        song.musicalKey && song.musicalKey !== '—' ? song.musicalKey : '',
                        showAudioSpecs ? formatAudioSpec(song, true) : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onToggleFavorite(song)}
                  aria-label={isFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
                  aria-pressed={isFavorite}
                  className={`min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full transition-colors shrink-0 cursor-pointer ${
                    isFavorite
                      ? 'bg-[var(--md-primary-container)] text-[var(--md-primary-text)]'
                      : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]'
                  }`}
                >
                  <Heart className={`w-6 h-6 ${isFavorite ? 'fill-current' : ''}`} />
                </button>
              </div>

              {/* Scrubber */}
              <div className="space-y-2">
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration}
                  step={0.1}
                  value={Math.min(currentTime, effectiveDuration)}
                  onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
                  aria-label="Wiedergabeposition"
                  className="md-slider w-full"
                  style={{
                    background: `linear-gradient(to right, var(--md-primary) ${progressPct}%, var(--md-outline) ${progressPct}%)`,
                    height: '4px',
                    borderRadius: '9999px',
                  }}
                />
                <div className="flex items-center justify-between font-mono-tabular text-xs text-[var(--md-on-surface-variant)]">
                  <span>{formatDuration(currentTime)}</span>
                  <span>{formatDuration(effectiveDuration)}</span>
                </div>
              </div>

              {/* Tactile Transport Row */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  aria-label="Zufallswiedergabe"
                  aria-pressed={shuffle}
                  className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                    shuffle
                      ? 'bg-[var(--md-primary-container)] text-[var(--md-primary-text)]'
                      : 'text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)]'
                  }`}
                >
                  <Shuffle className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Vorheriger Titel"
                  className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-low)] active:scale-95 transition-transform cursor-pointer"
                >
                  <SkipBack className="w-6 h-6 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pausieren' : 'Abspielen'}
                  className="w-16 h-16 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white shadow-lg hover:opacity-92 active:scale-95 transition-transform cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="w-7 h-7 fill-current" />
                  ) : (
                    <Play className="w-7 h-7 fill-current ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Nächster Titel"
                  className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-low)] active:scale-95 transition-transform cursor-pointer"
                >
                  <SkipForward className="w-6 h-6 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={onCycleRepeat}
                  title={repeatLabel}
                  aria-label={repeatLabel}
                  aria-pressed={repeatMode !== 'off'}
                  className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                    repeatMode !== 'off'
                      ? 'bg-[var(--md-primary-container)] text-[var(--md-primary-text)]'
                      : 'text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)]'
                  }`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="w-5 h-5" />
                  ) : (
                    <Repeat className="w-5 h-5" />
                  )}
                </button>
              </div>

              {/* Volume Control */}
              <div className="flex items-center gap-3 pt-1">
                <Volume2 className="w-4 h-4 text-[var(--md-on-surface-variant)] shrink-0" aria-hidden="true" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={volume}
                  onChange={(e) => onVolumeChange(Number.parseFloat(e.target.value))}
                  aria-label="Lautstärke"
                  className="md-slider flex-1"
                  style={{
                    background: `linear-gradient(to right, var(--md-on-surface) ${volume * 100}%, var(--md-outline) ${volume * 100}%)`,
                    height: '4px',
                    borderRadius: '9999px',
                  }}
                />
              </div>
            </div>

            {/* Right: Bounded Auto-Scrolling Lyrics Window & Interactive Queue */}
            <div className="glass-panel border border-[var(--md-outline)] rounded-3xl p-5 sm:p-6 space-y-4 h-[400px] sm:h-[460px] lg:h-[540px] max-h-[68vh] flex flex-col">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 p-1 bg-[var(--md-surface-container)] rounded-full">
                  <button
                    type="button"
                    onClick={() => setRightTab('lyrics')}
                    className={`inline-flex items-center gap-2 min-h-[38px] px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      rightTab === 'lyrics'
                        ? 'bg-[var(--md-surface)] text-[var(--md-on-surface)] shadow-sm'
                        : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
                    }`}
                  >
                    <MessageSquareQuote className="w-4 h-4" />
                    <span>Songtext</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('queue')}
                    className={`inline-flex items-center gap-2 min-h-[38px] px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      rightTab === 'queue'
                        ? 'bg-[var(--md-surface)] text-[var(--md-on-surface)] shadow-sm'
                        : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
                    }`}
                  >
                    <ListMusic className="w-4 h-4" />
                    <span>Warteschlange ({queue.length})</span>
                  </button>
                </div>

                {rightTab === 'lyrics' ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {parsedLyrics.isSynced && (
                      <div
                        className="hidden sm:inline-flex items-center rounded-full bg-[var(--md-surface-container)] p-0.5 text-xs"
                        aria-label="Songtext-Timing feinjustieren"
                      >
                        <button
                          type="button"
                          onClick={() => adjustLyricShift(-0.25)}
                          title="Songtext 0,25 s früher"
                          aria-label="Songtext 0,25 Sekunden früher"
                          className="min-w-[26px] min-h-[26px] px-1 rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)] font-mono-tabular cursor-pointer"
                        >
                          −
                        </button>
                        <button
                          type="button"
                          onClick={() => setLyricShiftSec(0)}
                          title="Timing-Versatz zurücksetzen"
                          className={`min-h-[26px] px-1.5 rounded-full font-mono-tabular text-[11px] font-medium cursor-pointer ${
                            lyricShiftSec !== 0
                              ? 'text-[var(--md-primary-text)]'
                              : 'text-[var(--md-on-surface-variant)]'
                          }`}
                        >
                          {formattedLyricShift}
                        </button>
                        <button
                          type="button"
                          onClick={() => adjustLyricShift(0.25)}
                          title="Songtext 0,25 s später"
                          aria-label="Songtext 0,25 Sekunden später"
                          className="min-w-[26px] min-h-[26px] px-1 rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)] font-mono-tabular cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    )}
                    {parsedLyrics.isSynced && autoScrollPaused && activeLyricIdx >= 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          resumeAutoScroll();
                          scrollActiveLineToCenter('smooth');
                        }}
                        className="min-h-[34px] px-2.5 rounded-full bg-[var(--md-primary-container)] text-[var(--md-primary-text)] text-[11px] font-medium cursor-pointer"
                      >
                        Auto-Scroll
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLyricsFullscreen(true)}
                      aria-label="Songtext im Vollbild anzeigen"
                      title="Songtext im Vollbild anzeigen"
                      className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full bg-[var(--md-surface-container)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)] transition-colors cursor-pointer"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  hasUpcoming && (
                    <button
                      type="button"
                      onClick={onClearUpcomingQueue}
                      className="text-xs font-medium text-[var(--md-on-surface-variant)] hover:text-rose-500 px-2 py-1 cursor-pointer"
                    >
                      Kommende leeren
                    </button>
                  )
                )}
              </div>

              {rightTab === 'lyrics' ? (
                <div
                  ref={lyricsContainerRef}
                  onWheel={() => {
                    if (!programmaticScrollRef.current) {
                      pauseAutoScrollTemporarily();
                    }
                  }}
                  onTouchStart={() => {
                    pauseAutoScrollTemporarily();
                  }}
                  className="relative flex-1 min-h-0 overflow-y-auto spotify-scroll pr-1"
                >
                  {parsedLyrics.lines.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center text-sm text-[var(--md-on-surface-variant)] px-4">
                      Für diesen Titel wurden noch keine Lyrics hinterlegt. Administratoren können Songtexte im Admin-Panel ergänzen.
                    </div>
                  ) : (
                    <div className="space-y-2 py-8">
                      {parsedLyrics.isSynced && (
                        <p className="text-xs text-[var(--md-on-surface-variant)] px-3 pb-1">
                          Tippe auf eine Zeile, um direkt zu dieser Stelle zu springen.
                        </p>
                      )}
                      {parsedLyrics.lines.map((line, idx) => {
                        const isActive = parsedLyrics.isSynced && idx === activeLyricIdx;
                        const isPast = parsedLyrics.isSynced && activeLyricIdx >= 0 && idx < activeLyricIdx;
                        const clickable = line.timeSec !== null;
                        const displayTime =
                          line.timeSec !== null ? Math.max(0, line.timeSec + lyricShiftSec) : null;
                        return (
                          <button
                            key={`${idx}-${line.timeSec ?? 'plain'}-${line.text}`}
                            ref={(el) => {
                              if (el) lineRefs.current.set(idx, el);
                              else lineRefs.current.delete(idx);
                            }}
                            type="button"
                            disabled={!clickable}
                            onClick={() => {
                              if (displayTime !== null) {
                                resumeAutoScroll();
                                onSeek(displayTime);
                              }
                            }}
                            className={`w-full text-left px-3 py-2 rounded-2xl transition-all duration-300 flex items-baseline gap-3 ${
                              clickable ? 'cursor-pointer hover:bg-[var(--md-surface-container)]' : 'cursor-default'
                            } ${
                              line.isInstrumental
                                ? isActive
                                  ? 'bg-[var(--md-surface-container)]/70 text-[var(--md-primary-text)] text-base font-medium'
                                  : 'text-[var(--md-on-surface-variant)] opacity-45 text-sm'
                                : isActive
                                  ? 'bg-[var(--md-primary-container)]/75 text-[var(--md-on-surface)] font-display text-lg sm:text-xl font-semibold'
                                  : isPast
                                    ? 'text-[var(--md-on-surface-variant)] opacity-60 text-base sm:text-lg'
                                    : 'text-[var(--md-on-surface-variant)] text-base sm:text-lg'
                            }`}
                          >
                            {displayTime !== null && (
                              <span className="font-mono-tabular text-xs opacity-60 shrink-0 w-10">
                                {formatDuration(displayTime)}
                              </span>
                            )}
                            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-snug">
                              {line.isInstrumental ? (
                                <span className="tracking-widest" aria-label="Instrumentalpause">
                                  ♪ · · ·
                                </span>
                              ) : (
                                <>
                                  {renderLyricPrimaryText(line, isActive)}
                                  {line.secondaryTexts && line.secondaryTexts.length > 0 && (
                                    <span className="block mt-0.5 space-y-0.5">
                                      {line.secondaryTexts.map((sub, subIdx) => (
                                        <span
                                          key={subIdx}
                                          className="block text-xs sm:text-sm font-sans font-normal opacity-80"
                                        >
                                          {sub}
                                        </span>
                                      ))}
                                    </span>
                                  )}
                                </>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 min-h-0 space-y-1.5 overflow-y-auto spotify-scroll pr-1">
                  {queue.length === 0 ? (
                    <p className="py-12 text-center text-sm text-[var(--md-on-surface-variant)]">
                      Warteschlange ist leer.
                    </p>
                  ) : (
                    queue.map((item, idx) => {
                      const isCurrent = item.id === song.id;
                      const itemAlbum = albumById.get(item.albumId);
                      return (
                        <div
                          key={`${item.id}-${idx}`}
                          className={`group flex items-center gap-2 p-2 rounded-2xl min-h-[56px] transition-colors ${
                            isCurrent
                              ? 'bg-[var(--md-primary-container)]/75'
                              : 'hover:bg-[var(--md-surface-container)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onPlayFromQueue(item)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <ArtworkCover
                              src={item.coverUrl || itemAlbum?.coverUrl}
                              alt={item.title}
                              accentHue={itemAlbum?.accentHue}
                              size="xs"
                            />
                            <div className="min-w-0 flex-1">
                              <p
                                className={`text-sm font-medium truncate ${
                                  isCurrent ? 'text-[var(--md-primary-text)]' : 'text-[var(--md-on-surface)]'
                                }`}
                              >
                                {item.title}
                              </p>
                              <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                                {item.artist}
                              </p>
                            </div>
                          </button>

                          {!isCurrent && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => onMoveQueueItem(idx, idx - 1)}
                                aria-label={`${item.title} nach oben`}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === queue.length - 1}
                                onClick={() => onMoveQueueItem(idx, idx + 1)}
                                aria-label={`${item.title} nach unten`}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onRemoveQueueItem(idx)}
                                aria-label={`${item.title} entfernen`}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--md-on-surface-variant)] hover:text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          <span className="font-mono-tabular text-xs text-[var(--md-on-surface-variant)] pl-1">
                            {formatDuration(item.durationSec)}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
