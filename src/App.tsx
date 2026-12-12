import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  FolderHeart,
  Heart,
  Home,
  Inbox,
  Library,
  Lock,
  Pin,
  Play,
  Plus,
  Search,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { BootstrapPayload, Collection, Song, UserSettings } from './types';
import * as api from './api/client';
import { BrandMark } from './components/BrandMark';
import { ArtworkCover } from './components/ArtworkCover';
import { DiscoverView } from './components/DiscoverView';
import { SearchCatalogView } from './components/SearchCatalogView';
import { CollectionsView } from './components/CollectionsView';
import { AdminPanel } from './components/AdminPanel';
import { PlayerBar } from './components/PlayerBar';
import { NowPlayingPanel } from './components/NowPlayingPanel';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { AddToCollectionModal } from './components/AddToCollectionModal';
import { AccountModal } from './components/AccountModal';
import { LoginPage } from './components/LoginPage';
import { SongRequestModal } from './components/SongRequestModal';
import { AudioToolsModal, type AudioToolsTab, type SleepTimerMode } from './components/AudioToolsModal';
import {
  AudioEqualizerController,
  type EqualizerState,
  loadEqualizerState,
  saveEqualizerState,
} from './utils/audioEqualizer';
import {
  type RepeatMode,
  appendToQueue,
  clearUpcomingQueue,
  cycleRepeatMode,
  insertPlayNext,
  moveQueueItem,
  pickNextTrack,
  removeFromQueue,
} from './utils/playbackQueue';

type AppTab = 'discover' | 'search' | 'collections' | 'admin';
type SidebarLibraryFilter = 'collections' | 'albums';

interface NavSnapshot {
  activeTab: AppTab;
  selectedAlbumId: string | null;
  selectedArtistName: string | null;
  selectedCollectionId: string | null;
  showFavoritesView: boolean;
}

const INITIAL_NAV: NavSnapshot = {
  activeTab: 'discover',
  selectedAlbumId: null,
  selectedArtistName: null,
  selectedCollectionId: null,
  showFavoritesView: false,
};

const STORAGE_THEME_KEY = 'pizzaschleppa_theme';
const SESSION_STORAGE_PREFIX = 'pizzaschleppa_session_v1_';

interface PersistedPlaybackSession {
  songId: string | null;
  queueIds: string[];
  currentTime: number;
  volume: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
}

export default function App() {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('discover');
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [selectedArtistName, setSelectedArtistName] = useState<string | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [showFavoritesView, setShowFavoritesView] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarFilter, setSidebarFilter] = useState<SidebarLibraryFilter>('collections');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [libraryFilterOpen, setLibraryFilterOpen] = useState(false);
  const [libraryFilterQuery, setLibraryFilterQuery] = useState('');
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState<'now' | 'queue'>('now');

  const [navHistory, setNavHistory] = useState<NavSnapshot[]>([INITIAL_NAV]);
  const [navIndex, setNavIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Modals & sheets
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [collectionModalSong, setCollectionModalSong] = useState<Song | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [songRequestModalOpen, setSongRequestModalOpen] = useState(false);
  const [songRequestInitialQuery, setSongRequestInitialQuery] = useState('');
  const [audioToolsOpen, setAudioToolsOpen] = useState(false);
  const [audioToolsTab, setAudioToolsTab] = useState<AudioToolsTab>('equalizer');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Dark mode defaults to dark for Spotify Web atmosphere unless user picked light
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem(STORAGE_THEME_KEY) !== 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem(STORAGE_THEME_KEY, 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem(STORAGE_THEME_KEY, 'light');
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', darkMode ? '#000000' : '#EEF1F6');
    }
  }, [darkMode]);

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const eqControllerRef = useRef<AudioEqualizerController | null>(null);
  const [queue, setQueue] = useState<Song[]>([]);
  const [currentSongId, setCurrentSongId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [equalizer, setEqualizer] = useState<EqualizerState>(() => loadEqualizerState());
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<number | null>(null);

  const syncedSettingsUserIdRef = useRef<string | null>(null);
  const restoredSessionUserIdRef = useRef<string | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const playHistoryStackRef = useRef<string[]>([]);
  const recentShuffleIdsRef = useRef<string[]>([]);
  const prevVolumeBeforeMuteRef = useRef(0.85);
  const lastSessionSaveRef = useRef(0);

  // Load initial catalog & optional session state
  useEffect(() => {
    let active = true;
    api
      .fetchBootstrap()
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Katalog konnte nicht geladen werden.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Initialize & dispose Web Audio 5-band Equalizer controller
  useEffect(() => {
    eqControllerRef.current = new AudioEqualizerController();
    return () => {
      eqControllerRef.current?.dispose();
      eqControllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    saveEqualizerState(equalizer);
    eqControllerRef.current?.apply(audioRef.current, equalizer);
  }, [equalizer]);

  // Apply persisted user playback & appearance settings when logging in or switching user
  useEffect(() => {
    const user = data?.currentUser;
    if (!user) {
      syncedSettingsUserIdRef.current = null;
      restoredSessionUserIdRef.current = null;
      return;
    }
    if (syncedSettingsUserIdRef.current === user.id) return;
    syncedSettingsUserIdRef.current = user.id;

    const settings = user.settings;
    if (settings) {
      setDarkMode(settings.theme !== 'light');
      setVolume(settings.defaultVolume);
      setShuffle(settings.defaultShuffle);
      setRepeatMode(settings.defaultRepeat ? 'one' : 'off');
      if (audioRef.current) {
        audioRef.current.volume = settings.defaultVolume;
      }
    }
  }, [data?.currentUser]);

  // Restore last playback session (track, position, queue) once per logged-in user
  useEffect(() => {
    const user = data?.currentUser;
    if (!user || !data?.songs || data.songs.length === 0) return;
    if (restoredSessionUserIdRef.current === user.id) return;
    restoredSessionUserIdRef.current = user.id;

    try {
      const raw = localStorage.getItem(`${SESSION_STORAGE_PREFIX}${user.id}`);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedPlaybackSession>;
      const catalogMap = new Map(data.songs.map((s) => [s.id, s]));

      const restoredQueue = Array.isArray(parsed.queueIds)
        ? parsed.queueIds
            .map((id) => catalogMap.get(id))
            .filter((s): s is Song => Boolean(s))
        : [];
      if (restoredQueue.length > 0) {
        setQueue(restoredQueue);
      }

      if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
        const clampedVol = Math.max(0, Math.min(1, parsed.volume));
        setVolume(clampedVol);
        if (audioRef.current) audioRef.current.volume = clampedVol;
      }
      if (typeof parsed.shuffle === 'boolean') {
        setShuffle(parsed.shuffle);
      }
      if (parsed.repeatMode === 'off' || parsed.repeatMode === 'all' || parsed.repeatMode === 'one') {
        setRepeatMode(parsed.repeatMode);
      }

      const restoredSong = parsed.songId ? catalogMap.get(parsed.songId) : null;
      if (restoredSong) {
        setCurrentSongId(restoredSong.id);
        setDuration(restoredSong.durationSec);
        const safeTime =
          typeof parsed.currentTime === 'number' &&
          Number.isFinite(parsed.currentTime) &&
          parsed.currentTime > 0 &&
          parsed.currentTime < Math.max(1, restoredSong.durationSec - 1)
            ? parsed.currentTime
            : 0;
        setCurrentTime(safeTime);
        pendingSeekRef.current = safeTime > 0 ? safeTime : null;

        const audio = audioRef.current;
        if (audio) {
          audio.src = api.resolveMediaUrl(restoredSong.audioUrl) || restoredSong.audioUrl;
          audio.load();
        }
      }
    } catch {
      // Ignore corrupt session storage
    }
  }, [data?.currentUser, data?.songs]);

  const songById = useMemo(
    () => new Map((data?.songs ?? []).map((s) => [s.id, s])),
    [data?.songs]
  );
  const albumById = useMemo(
    () => new Map((data?.albums ?? []).map((a) => [a.id, a])),
    [data?.albums]
  );

  const currentSong = currentSongId ? songById.get(currentSongId) ?? null : null;
  const currentAlbum = currentSong ? albumById.get(currentSong.albumId) : undefined;
  const userSettings = data?.currentUser?.settings;

  // Persist playback session for current user (throttled during playback)
  const persistPlaybackSession = useCallback(
    (force = false) => {
      const userId = data?.currentUser?.id;
      if (!userId) return;
      const now = Date.now();
      if (!force && now - lastSessionSaveRef.current < 4000) return;
      lastSessionSaveRef.current = now;
      try {
        const snapshot: PersistedPlaybackSession = {
          songId: currentSongId,
          queueIds: queue.slice(0, 200).map((s) => s.id),
          currentTime,
          volume,
          shuffle,
          repeatMode,
        };
        localStorage.setItem(`${SESSION_STORAGE_PREFIX}${userId}`, JSON.stringify(snapshot));
      } catch {
        // Ignore storage quota errors
      }
    },
    [currentSongId, currentTime, data?.currentUser?.id, queue, repeatMode, shuffle, volume]
  );

  useEffect(() => {
    persistPlaybackSession(true);
  }, [currentSongId, queue, shuffle, repeatMode, volume, isPlaying]);

  useEffect(() => {
    if (isPlaying) {
      persistPlaybackSession(false);
    }
  }, [currentTime, isPlaying, persistPlaybackSession]);

  const handlePlaySong = useCallback(
    async (song: Song, nextQueue?: Song[], options?: { skipHistoryPush?: boolean }) => {
      if (nextQueue && nextQueue.length > 0) {
        setQueue(nextQueue);
      } else if (queue.length === 0 && data) {
        setQueue(data.songs);
      }

      const audio = audioRef.current;
      if (!audio) return;

      if (currentSongId === song.id) {
        if (isPlaying) {
          audio.pause();
          setIsPlaying(false);
        } else {
          eqControllerRef.current?.apply(audio, equalizer);
          eqControllerRef.current?.resume();
          audio.play().catch(() => {});
          setIsPlaying(true);
        }
        return;
      }

      if (currentSongId && !options?.skipHistoryPush) {
        playHistoryStackRef.current = [...playHistoryStackRef.current.slice(-49), currentSongId];
      }
      recentShuffleIdsRef.current = [
        ...recentShuffleIdsRef.current.filter((id) => id !== song.id).slice(-39),
        song.id,
      ];

      pendingSeekRef.current = null;
      setCurrentSongId(song.id);
      setCurrentTime(0);
      setDuration(song.durationSec);
      setIsBuffering(true);
      audio.src = api.resolveMediaUrl(song.audioUrl) || song.audioUrl;
      audio.volume = volume;
      audio.load();
      eqControllerRef.current?.apply(audio, equalizer);
      eqControllerRef.current?.resume();
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setIsBuffering(false);
        })
        .catch(() => {
          setIsPlaying(false);
          setIsBuffering(false);
        });

      if (data?.currentUser) {
        api
          .recordSongPlay(data.currentUser.id, song.id)
          .then((updated) => setData(updated))
          .catch(() => {});
      }
    },
    [currentSongId, data, equalizer, isPlaying, queue.length, volume]
  );

  const handleTogglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      if (!audio.src) {
        audio.src = api.resolveMediaUrl(currentSong.audioUrl) || currentSong.audioUrl;
        audio.load();
      }
      audio.volume = volume;
      eqControllerRef.current?.apply(audio, equalizer);
      eqControllerRef.current?.resume();
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  }, [currentSong, equalizer, isPlaying, volume]);

  const handleNext = useCallback(
    (manualAdvance = true) => {
      const list = queue.length > 0 ? queue : data?.songs ?? [];
      if (list.length === 0) return;

      const nextSong = pickNextTrack(list, currentSongId, {
        shuffle,
        repeatMode,
        recentHistoryIds: recentShuffleIdsRef.current,
        manualAdvance,
      });

      if (!nextSong) {
        setIsPlaying(false);
        return;
      }

      if (nextSong.id === currentSongId && audioRef.current) {
        audioRef.current.currentTime = 0;
        setCurrentTime(0);
        audioRef.current.play().catch(() => {});
        setIsPlaying(true);
        return;
      }

      void handlePlaySong(nextSong, list);
    },
    [currentSongId, data?.songs, handlePlaySong, queue, repeatMode, shuffle]
  );

  const handlePrev = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }

    const list = queue.length > 0 ? queue : data?.songs ?? [];
    if (list.length === 0) return;

    // Pop playback history first (especially helpful during Shuffle)
    while (playHistoryStackRef.current.length > 0) {
      const prevId = playHistoryStackRef.current.pop();
      if (!prevId || prevId === currentSongId) continue;
      const found = songById.get(prevId);
      if (found) {
        void handlePlaySong(found, list, { skipHistoryPush: true });
        return;
      }
    }

    const idx = list.findIndex((s) => s.id === currentSongId);
    const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
    const prevSong = list[prevIdx];
    if (prevSong) {
      void handlePlaySong(prevSong, list, { skipHistoryPush: true });
    }
  }, [currentSongId, data?.songs, handlePlaySong, queue, songById]);

  const handleSeek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const safeMax = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
    const clamped = Math.max(0, Math.min(time, safeMax || time));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, [duration]);

  const handleVolumeChange = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    if (clamped > 0) {
      prevVolumeBeforeMuteRef.current = clamped;
    }
    setVolume(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
  }, []);

  const handleCycleRepeat = useCallback(() => {
    setRepeatMode((prev) => {
      const next = cycleRepeatMode(prev);
      showToast(
        next === 'all'
          ? 'Wiederholen: Warteschlange'
          : next === 'one'
            ? 'Wiederholen: Aktueller Titel'
            : 'Wiederholen: Aus'
      );
      return next;
    });
  }, [showToast]);

  const handleShufflePlay = useCallback(
    (list: Song[]) => {
      if (list.length === 0) return;
      setShuffle(true);
      recentShuffleIdsRef.current = [];
      const pick = list[Math.floor(Math.random() * list.length)] ?? list[0];
      void handlePlaySong(pick, list);
    },
    [handlePlaySong]
  );

  // Queue Manipulation Actions
  const handlePlayNext = useCallback(
    (song: Song) => {
      if (!currentSongId) {
        void handlePlaySong(song, [song]);
        return;
      }
      setQueue((prev) => {
        const base = prev.length > 0 ? prev : data?.songs ?? [];
        return insertPlayNext(base, currentSongId, song);
      });
      showToast(`Als Nächstes: ${song.title}`);
    },
    [currentSongId, data?.songs, handlePlaySong, showToast]
  );

  const handleAddToQueue = useCallback(
    (song: Song) => {
      if (!currentSongId) {
        void handlePlaySong(song, [song]);
        return;
      }
      setQueue((prev) => {
        const base = prev.length > 0 ? prev : data?.songs ?? [];
        return appendToQueue(base, currentSongId, song);
      });
      showToast(`In Warteschlange: ${song.title}`);
    },
    [currentSongId, data?.songs, handlePlaySong, showToast]
  );

  const handleMoveQueueItem = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => moveQueueItem(prev, fromIndex, toIndex));
  }, []);

  const handleRemoveQueueItem = useCallback((index: number) => {
    setQueue((prev) => removeFromQueue(prev, index));
  }, []);

  const handleClearUpcomingQueue = useCallback(() => {
    setQueue((prev) => clearUpcomingQueue(prev, currentSongId));
    showToast('Kommende Warteschlange geleert');
  }, [currentSongId, showToast]);

  // Sleep Timer Controls & Smooth Fade-Out
  const handleSetSleepTimerMinutes = useCallback(
    (minutes: number | null) => {
      if (minutes === null || minutes <= 0) {
        setSleepTimerMode('off');
        setSleepTimerEndsAt(null);
        setSleepTimerRemainingSec(null);
        if (audioRef.current) audioRef.current.volume = volume;
        showToast('Sleep-Timer deaktiviert');
        return;
      }
      const target = Date.now() + minutes * 60 * 1000;
      setSleepTimerMode('countdown');
      setSleepTimerEndsAt(target);
      setSleepTimerRemainingSec(minutes * 60);
      showToast(`Sleep-Timer: ${minutes} Minuten`);
    },
    [showToast, volume]
  );

  const handleSetSleepTimerEndOfTrack = useCallback(() => {
    setSleepTimerMode('end-of-track');
    setSleepTimerEndsAt(null);
    setSleepTimerRemainingSec(null);
    showToast('Sleep-Timer: Stoppt am Ende des Titels');
  }, [showToast]);

  useEffect(() => {
    if (sleepTimerMode !== 'countdown' || sleepTimerEndsAt === null) return;
    const interval = window.setInterval(() => {
      const remainingMs = sleepTimerEndsAt - Date.now();
      const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
      setSleepTimerRemainingSec(remainingSec);

      const audio = audioRef.current;
      if (remainingMs <= 5000 && remainingMs > 0 && audio && !audio.paused) {
        const factor = Math.max(0.05, remainingMs / 5000);
        audio.volume = volume * factor;
      }

      if (remainingMs <= 0) {
        window.clearInterval(interval);
        if (audio) {
          audio.pause();
          audio.volume = volume;
        }
        setIsPlaying(false);
        setSleepTimerMode('off');
        setSleepTimerEndsAt(null);
        setSleepTimerRemainingSec(null);
        showToast('Sleep-Timer abgelaufen – Wiedergabe pausiert');
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [showToast, sleepTimerEndsAt, sleepTimerMode, volume]);

  // OS Media Session API (Lock Screen, Hardware Media Keys, Bluetooth)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!currentSong) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }

    const coverUrl = api.resolveMediaUrl(currentSong.coverUrl || currentAlbum?.coverUrl);
    const artwork =
      coverUrl && typeof window !== 'undefined'
        ? [{ src: new URL(coverUrl, window.location.origin).href, sizes: '512x512' }]
        : [];

    try {
      ms.metadata = new MediaMetadata({
        title: currentSong.title,
        artist: currentSong.artist,
        album: currentAlbum?.title ?? 'pizzaschleppa Music',
        artwork,
      });
    } catch {
      // Ignore environments without MediaMetadata constructor
    }
    ms.playbackState = isPlaying ? 'playing' : 'paused';
  }, [currentAlbum?.coverUrl, currentAlbum?.title, currentSong, isPlaying]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeSetHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported media session action
      }
    };

    safeSetHandler('play', () => handleTogglePlay());
    safeSetHandler('pause', () => handleTogglePlay());
    safeSetHandler('previoustrack', () => handlePrev());
    safeSetHandler('nexttrack', () => handleNext(true));
    safeSetHandler('seekbackward', (details) => {
      const offset = details.seekOffset ?? 10;
      handleSeek(Math.max(0, (audioRef.current?.currentTime ?? currentTime) - offset));
    });
    safeSetHandler('seekforward', (details) => {
      const offset = details.seekOffset ?? 10;
      handleSeek((audioRef.current?.currentTime ?? currentTime) + offset);
    });
    safeSetHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        handleSeek(details.seekTime);
      }
    });

    return () => {
      safeSetHandler('play', null);
      safeSetHandler('pause', null);
      safeSetHandler('previoustrack', null);
      safeSetHandler('nexttrack', null);
      safeSetHandler('seekbackward', null);
      safeSetHandler('seekforward', null);
      safeSetHandler('seekto', null);
    };
  }, [currentTime, handleNext, handlePrev, handleSeek, handleTogglePlay]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!currentSong || duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState?.({
        duration: Math.max(duration, currentTime),
        playbackRate: 1,
        position: Math.min(currentTime, duration),
      });
    } catch {
      // Ignore position state errors on browsers with strict validation
    }
  }, [currentSong, currentTime, duration]);

  const handleToggleFavorite = useCallback(
    async (song: Song) => {
      if (!data?.currentUser) {
        setAccountModalOpen(true);
        return;
      }
      const updated = await api.toggleFavoriteSong(data.currentUser.id, song.id);
      setData(updated);
    },
    [data]
  );

  const handleLogin = async (identifier: string, password: string) => {
    const session = await api.loginAccount({ identifier, password });
    setData(session.bootstrap);
  };

  const handleSetupAdmin = async (username: string, email: string, password: string) => {
    const session = await api.setupAdminAccount({ username, email, password });
    setData(session.bootstrap);
  };

  const handleLogout = async () => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentSongId(null);
    setQueue([]);
    setCurrentTime(0);
    setDuration(0);
    setSleepTimerMode('off');
    setSleepTimerEndsAt(null);
    setSleepTimerRemainingSec(null);
    playHistoryStackRef.current = [];
    recentShuffleIdsRef.current = [];
    setAccountModalOpen(false);
    setNowPlayingOpen(false);
    setSongRequestModalOpen(false);
    setAudioToolsOpen(false);
    setCollectionModalSong(null);
    setRightPanelOpen(false);
    setNavHistory([INITIAL_NAV]);
    setNavIndex(0);
    applyNavSnapshot(INITIAL_NAV);
    const next = await api.logoutAccount();
    setData(next);
  };

  const handleSaveAccountSettings = async (payload: {
    name?: string;
    currentPassword?: string;
    newPassword?: string;
    settings?: Partial<UserSettings>;
  }) => {
    if (!data?.currentUser) return;
    const updated = await api.updateUserSettings(data.currentUser.id, payload);
    setData(updated);
    const nextSettings = updated.currentUser?.settings;
    if (payload.settings && nextSettings) {
      setDarkMode(nextSettings.theme !== 'light');
      setVolume(nextSettings.defaultVolume);
      setShuffle(nextSettings.defaultShuffle);
      setRepeatMode(nextSettings.defaultRepeat ? 'one' : 'off');
      if (audioRef.current) {
        audioRef.current.volume = nextSettings.defaultVolume;
      }
    }
  };

  const handleCreateCollection = async (name: string, description: string) => {
    if (!data?.currentUser) {
      setAccountModalOpen(true);
      return;
    }
    const res = await api.createCollection({
      ownerId: data.currentUser.id,
      name,
      description,
    });
    setData(res.bootstrap);
    showToast(`Playlist „${name}“ erstellt`);
  };

  const handleUpdateCollection = async (
    collectionId: string,
    payload: { name?: string; description?: string; songIds?: string[] }
  ) => {
    const res = await api.updateCollection(collectionId, payload);
    setData(res.bootstrap);
    if (payload.name) {
      showToast(`Playlist aktualisiert: ${payload.name}`);
    }
  };

  const handleToggleSongInCollection = async (collection: Collection, songId: string) => {
    const exists = collection.songIds.includes(songId);
    const res = await api.updateCollection(
      collection.id,
      exists ? { removeSongId: songId } : { addSongId: songId }
    );
    setData(res.bootstrap);
  };

  const handleCreateAndAdd = async (name: string, songId: string) => {
    if (!data?.currentUser) {
      setAccountModalOpen(true);
      return;
    }
    const res = await api.createCollection({
      ownerId: data.currentUser.id,
      name,
      songIds: [songId],
    });
    setData(res.bootstrap);
  };

  const handleRemoveSongFromCollection = async (collectionId: string, songId: string) => {
    const res = await api.updateCollection(collectionId, { removeSongId: songId });
    setData(res.bootstrap);
  };

  const handleDeleteCollection = async (collectionId: string) => {
    const updated = await api.deleteCollection(collectionId);
    setData(updated);
    showToast('Playlist gelöscht');
  };

  const openSongRequestModal = (initialQuery = '') => {
    if (!data?.currentUser) {
      setAccountModalOpen(true);
      return;
    }
    setSongRequestInitialQuery(initialQuery);
    setSongRequestModalOpen(true);
  };

  const openCollectionPicker = (song: Song) => {
    if (!data?.currentUser) {
      setAccountModalOpen(true);
      return;
    }
    setCollectionModalSong(song);
  };

  const handleSubmitSongRequest = async (payload: {
    title: string;
    artist: string;
    albumHint: string;
    referenceUrl: string;
    note: string;
  }) => {
    if (!data?.currentUser) {
      setAccountModalOpen(true);
      return;
    }
    const res = await api.createSongRequest({
      requestedById: data.currentUser.id,
      ...payload,
    });
    setData(res.bootstrap);
  };

  const handleCancelSongRequest = async (requestId: string) => {
    if (!data?.currentUser) return;
    const updated = await api.deleteSongRequest(requestId, data.currentUser.id);
    setData(updated);
  };

  const applyNavSnapshot = useCallback((snap: NavSnapshot) => {
    setActiveTab(snap.activeTab);
    setSelectedAlbumId(snap.selectedAlbumId);
    setSelectedArtistName(snap.selectedArtistName);
    setSelectedCollectionId(snap.selectedCollectionId);
    setShowFavoritesView(snap.showFavoritesView);
  }, []);

  const pushNav = useCallback(
    (next: NavSnapshot) => {
      const cur = navHistory[navIndex];
      if (
        cur &&
        cur.activeTab === next.activeTab &&
        cur.selectedAlbumId === next.selectedAlbumId &&
        cur.selectedArtistName === next.selectedArtistName &&
        cur.selectedCollectionId === next.selectedCollectionId &&
        cur.showFavoritesView === next.showFavoritesView
      ) {
        return;
      }
      applyNavSnapshot(next);
      const trimmed = navHistory.slice(0, navIndex + 1);
      setNavHistory([...trimmed, next]);
      setNavIndex(trimmed.length);
    },
    [applyNavSnapshot, navHistory, navIndex]
  );

  const canGoBack = navIndex > 0;
  const canGoForward = navIndex < navHistory.length - 1;

  const handleGoBack = useCallback(() => {
    if (!canGoBack) return;
    const prevIdx = navIndex - 1;
    setNavIndex(prevIdx);
    applyNavSnapshot(navHistory[prevIdx]);
  }, [applyNavSnapshot, canGoBack, navHistory, navIndex]);

  const handleGoForward = useCallback(() => {
    if (!canGoForward) return;
    const nextIdx = navIndex + 1;
    setNavIndex(nextIdx);
    applyNavSnapshot(navHistory[nextIdx]);
  }, [applyNavSnapshot, canGoForward, navHistory, navIndex]);

  const handleSelectRightPanelTab = useCallback(
    (tab: 'now' | 'queue') => {
      setRightPanelOpen((open) => {
        if (open && rightPanelTab === tab) {
          return false;
        }
        setRightPanelTab(tab);
        return true;
      });
    },
    [rightPanelTab]
  );

  const openAudioTools = useCallback((tab: AudioToolsTab = 'equalizer') => {
    setAudioToolsTab(tab);
    setAudioToolsOpen(true);
  }, []);

  // Global keyboard shortcuts (Search, Playback, Seeking, Volume, Queue, Lyrics, Help)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!data?.currentUser) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTyping =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (e.key === 'Escape' && audioToolsOpen) {
        e.preventDefault();
        setAudioToolsOpen(false);
        return;
      }

      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !isTyping)) {
        e.preventDefault();
        setActiveTab('search');
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }

      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;
      if (accountModalOpen || songRequestModalOpen || Boolean(collectionModalSong)) return;

      const lower = e.key.toLowerCase();
      if (e.key === '?') {
        e.preventDefault();
        openAudioTools('shortcuts');
        return;
      }

      if (audioToolsOpen) return;

      if (e.code === 'Space' && currentSong) {
        if (tag === 'BUTTON' || tag === 'A') return;
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowRight' && currentSong) {
        e.preventDefault();
        const step = e.shiftKey ? 15 : 5;
        handleSeek((audioRef.current?.currentTime ?? currentTime) + step);
      } else if (e.key === 'ArrowLeft' && currentSong) {
        e.preventDefault();
        const step = e.shiftKey ? 15 : 5;
        handleSeek(Math.max(0, (audioRef.current?.currentTime ?? currentTime) - step));
      } else if (e.key === 'ArrowUp' && currentSong && tag !== 'BUTTON') {
        e.preventDefault();
        handleVolumeChange(Math.min(1, Number((volume + 0.05).toFixed(2))));
      } else if (e.key === 'ArrowDown' && currentSong && tag !== 'BUTTON') {
        e.preventDefault();
        handleVolumeChange(Math.max(0, Number((volume - 0.05).toFixed(2))));
      } else if (lower === 'm' && currentSong) {
        e.preventDefault();
        if (volume > 0) {
          prevVolumeBeforeMuteRef.current = volume;
          handleVolumeChange(0);
        } else {
          handleVolumeChange(prevVolumeBeforeMuteRef.current > 0 ? prevVolumeBeforeMuteRef.current : 0.75);
        }
      } else if (lower === 's') {
        e.preventDefault();
        setShuffle((s) => {
          showToast(!s ? 'Zufallswiedergabe: An' : 'Zufallswiedergabe: Aus');
          return !s;
        });
      } else if (lower === 'r') {
        e.preventDefault();
        handleCycleRepeat();
      } else if (lower === 'l' && currentSong) {
        e.preventDefault();
        setNowPlayingOpen((o) => !o);
      } else if (lower === 'q') {
        e.preventDefault();
        handleSelectRightPanelTab('queue');
      } else if (lower === 'n' && currentSong) {
        e.preventDefault();
        handleNext(true);
      } else if (lower === 'p' && currentSong) {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    accountModalOpen,
    audioToolsOpen,
    collectionModalSong,
    currentSong,
    currentTime,
    data?.currentUser,
    handleCycleRepeat,
    handleNext,
    handlePrev,
    handleSeek,
    handleSelectRightPanelTab,
    handleTogglePlay,
    handleVolumeChange,
    openAudioTools,
    showToast,
    songRequestModalOpen,
    volume,
  ]);

  const navigateHome = () => {
    pushNav(INITIAL_NAV);
  };

  const navigateToAlbum = (albumId: string | null) => {
    pushNav({
      activeTab: 'discover',
      selectedAlbumId: albumId,
      selectedArtistName: null,
      selectedCollectionId: null,
      showFavoritesView: false,
    });
  };

  const navigateToArtist = (artistName: string | null) => {
    pushNav({
      activeTab: 'discover',
      selectedAlbumId: null,
      selectedArtistName: artistName,
      selectedCollectionId: null,
      showFavoritesView: false,
    });
  };

  const openLibraryCollection = (collectionId: string) => {
    pushNav({
      activeTab: 'collections',
      selectedAlbumId: null,
      selectedArtistName: null,
      selectedCollectionId: collectionId,
      showFavoritesView: false,
    });
  };

  const openLibraryFavorites = () => {
    pushNav({
      activeTab: 'collections',
      selectedAlbumId: null,
      selectedArtistName: null,
      selectedCollectionId: null,
      showFavoritesView: true,
    });
  };

  const navigateToTab = (tab: AppTab) => {
    pushNav({
      activeTab: tab,
      selectedAlbumId: null,
      selectedArtistName: null,
      selectedCollectionId: null,
      showFavoritesView: false,
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--md-canvas)] flex items-center justify-center p-6">
        <div className="space-y-4 text-center">
          <BrandMark />
          <p className="text-sm text-[var(--md-on-surface-variant)]">Bibliothek wird geladen...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[var(--md-canvas)] flex items-center justify-center p-6">
        <div className="max-w-md w-full p-6 rounded-2xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-center space-y-4">
          <BrandMark />
          <p className="text-sm text-red-600 dark:text-red-400">
            {error ?? 'Verbindung zum Server fehlgeschlagen.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium"
          >
            Erneut versuchen
          </button>
        </div>
      </div>
    );
  }

  if (!data.currentUser) {
    return (
      <LoginPage
        requiresAdminSetup={data.requiresAdminSetup}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onLogin={handleLogin}
        onSetupAdmin={handleSetupAdmin}
      />
    );
  }

  const currentUser = data.currentUser;
  const isAdmin = currentUser.role === 'admin';
  const displayName = currentUser.name;
  const favoriteSongIds = currentUser.favoriteSongIds ?? [];
  const totalPlays = (currentUser.playHistory ?? []).reduce((sum, entry) => sum + entry.count, 0);
  const myRequests = data.songRequests.filter((r) => r.requestedById === currentUser.id);
  const pendingAdminRequests = data.songRequests.filter((r) => r.status === 'pending').length;

  const mobileNavItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'discover', label: 'Entdecken', icon: Compass },
    { id: 'search', label: 'Suche', icon: Search },
    { id: 'collections', label: 'Bibliothek', icon: FolderHeart },
    ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin', icon: ShieldCheck }] : []),
  ];

  const mainMobileBottomPadding = currentSong ? 'pb-36 md:pb-6' : 'pb-20 md:pb-6';
  const userInitial = currentUser.name.trim().charAt(0).toUpperCase() || 'A';

  return (
    <div className="min-h-screen md:h-screen md:flex md:flex-col md:overflow-hidden bg-[var(--md-canvas)] text-[var(--md-on-surface)]">
      {/* Hidden Real HTML5 Audio Element */}
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        preload="metadata"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) {
            setDuration(e.currentTarget.duration);
          }
          if (pendingSeekRef.current !== null && pendingSeekRef.current > 0) {
            const targetTime = Math.min(
              pendingSeekRef.current,
              Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : pendingSeekRef.current
            );
            e.currentTarget.currentTime = targetTime;
            setCurrentTime(targetTime);
            pendingSeekRef.current = null;
          }
        }}
        onWaiting={() => setIsBuffering(true)}
        onCanPlay={() => setIsBuffering(false)}
        onPlaying={() => {
          setIsPlaying(true);
          setIsBuffering(false);
        }}
        onEnded={() => {
          if (sleepTimerMode === 'end-of-track') {
            setIsPlaying(false);
            setSleepTimerMode('off');
            setSleepTimerEndsAt(null);
            setSleepTimerRemainingSec(null);
            showToast('Sleep-Timer: Wiedergabe am Titelende beendet');
            return;
          }
          if (repeatMode === 'one' && audioRef.current) {
            audioRef.current.currentTime = 0;
            audioRef.current.play().catch(() => {});
          } else if (userSettings?.autoplay ?? true) {
            handleNext(false);
          } else {
            setIsPlaying(false);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => {
          setIsPlaying(false);
          setIsBuffering(false);
        }}
        onError={() => {
          setIsPlaying(false);
          setIsBuffering(false);
        }}
      />

      {/* SPOTIFY WEB DESKTOP / iPAD TOP BAR */}
      <header className="hidden md:grid grid-cols-[minmax(0,1fr)_minmax(340px,520px)_minmax(0,1fr)] items-center gap-4 h-16 px-4 bg-[var(--md-canvas)] shrink-0 z-40">
        {/* Zone 1: Brand Wordmark + Back/Forward History Arrows */}
        <div className="flex items-center gap-3 min-w-0">
          <a
            href="#discover"
            onClick={(e) => {
              e.preventDefault();
              navigateHome();
            }}
            aria-label="pizzaschleppa Music Startseite"
            className="focus-visible:outline-2 focus-visible:outline-[var(--md-primary)] rounded-lg py-1 shrink-0"
          >
            <BrandMark />
          </a>
          <div className="hidden lg:flex items-center gap-1 ml-1">
            <button
              type="button"
              onClick={handleGoBack}
              disabled={!canGoBack}
              aria-label="Zurück"
              className="w-8 h-8 flex items-center justify-center rounded-full bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] disabled:opacity-35 hover:bg-[var(--md-surface-container)] transition-opacity"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleGoForward}
              disabled={!canGoForward}
              aria-label="Vorwärts"
              className="w-8 h-8 flex items-center justify-center rounded-full bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] disabled:opacity-35 hover:bg-[var(--md-surface-container)] transition-opacity"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Zone 2: Circular Home Button + Global Spotify Search Bar */}
        <div className="flex items-center gap-2 w-full">
          <button
            type="button"
            onClick={navigateHome}
            aria-label="Startseite (Entdecken)"
            aria-current={activeTab === 'discover' && !selectedAlbumId ? 'page' : undefined}
            className={`w-11 h-11 flex items-center justify-center rounded-full transition-transform hover:scale-105 shrink-0 ${
              activeTab === 'discover'
                ? 'bg-[var(--md-surface-container-high)] text-[var(--md-on-surface)]'
                : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
            }`}
          >
            <Home className="w-5 h-5" />
          </button>

          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-[var(--md-on-surface-variant)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              inputMode="search"
              value={searchQuery}
              onFocus={() => {
                if (activeTab !== 'search') navigateToTab('search');
              }}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeTab !== 'search') navigateToTab('search');
              }}
              placeholder="Was möchtest du hören?"
              aria-label="Globalen Katalog durchsuchen"
              className="w-full h-11 pl-10 pr-24 rounded-full bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] focus:bg-[var(--md-surface-container)] border border-transparent focus:border-[var(--md-primary)] text-sm text-[var(--md-on-surface)] placeholder:text-[var(--md-on-surface-variant)] focus:outline-none transition-colors"
            />
            {!searchQuery && (
              <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--md-surface-container)] text-[10px] font-mono-tabular text-[var(--md-on-surface-variant)] absolute right-11 top-1/2 -translate-y-1/2 pointer-events-none">
                Ctrl K
              </kbd>
            )}
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Suche leeren"
                className="absolute right-10 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateToTab('search')}
              aria-label="Katalog durchsuchen"
              className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full border-l border-[var(--md-outline)] transition-colors ${
                activeTab === 'search'
                  ? 'text-[var(--md-primary-text)]'
                  : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
              }`}
            >
              <Compass className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Zone 3: Song anfragen + Admin + Spotify Avatar Ring */}
        <div className="flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openSongRequestModal()}
            aria-label="Song zum Hochladen anfragen"
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container-high)] text-xs font-medium text-[var(--md-on-surface)] transition-colors whitespace-nowrap shrink-0"
          >
            <Inbox className="w-3.5 h-3.5 text-[var(--md-primary-text)]" />
            <span className="hidden lg:inline">Song anfragen</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => navigateToTab('admin')}
              aria-current={activeTab === 'admin' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'admin'
                  ? 'bg-[var(--md-primary)] text-white'
                  : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-high)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Admin</span>
              {pendingAdminRequests > 0 && (
                <span className="font-mono-tabular opacity-85">({pendingAdminRequests})</span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            aria-label={`Konto & Einstellungen: ${displayName}`}
            className="w-11 h-11 p-1.5 rounded-full bg-[var(--md-surface-container-low)] hover:scale-105 transition-transform shrink-0 flex items-center justify-center"
          >
            <span className="w-full h-full rounded-full bg-[var(--md-primary)] text-white flex items-center justify-center text-xs font-bold">
              {userInitial}
            </span>
          </button>
        </div>
      </header>

      {/* MOBILE TOP HEADER (< md) */}
      <header className="md:hidden flex items-center justify-between gap-4 px-4 h-14 border-b border-[var(--md-outline)] bg-[var(--md-surface)]">
        <BrandMark />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openSongRequestModal()}
            aria-label="Song zum Hochladen anfragen"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-[var(--md-surface-container-low)] text-[var(--md-primary-text)] shrink-0"
          >
            <Inbox className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            aria-label={currentUser ? `Konto öffnen: ${displayName}` : 'Anmelden'}
            className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-full bg-[var(--md-surface-container-low)] text-xs font-medium text-[var(--md-on-surface)] whitespace-nowrap shrink-0"
          >
            {isAdmin ? (
              <ShieldCheck className="w-4 h-4 text-[var(--md-primary-text)]" />
            ) : (
              <UserIcon className="w-4 h-4" />
            )}
            <span className="max-w-[96px] truncate">
              {currentUser ? displayName.split(' ')[0] : 'Anmelden'}
            </span>
          </button>
        </div>
      </header>

      {/* SPOTIFY WEB MULTI-PANEL BODY */}
      <div className="md:flex-1 md:min-h-0 md:flex md:gap-2 md:px-2 md:pb-[92px]">
        {/* LEFT SIDEBAR: DEINE BIBLIOTHEK (md+) */}
        <aside
          aria-label="Deine Bibliothek"
          className={`hidden md:flex flex-col shrink-0 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] dark:border-transparent overflow-hidden transition-[width] duration-200 ${
            sidebarCollapsed ? 'w-[74px]' : 'w-[78px] lg:w-[272px] xl:w-[300px]'
          }`}
        >
          {/* Library Header */}
          <div className="px-3 lg:px-4 pt-3.5 pb-2.5 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Bibliothek erweitern' : 'Bibliothek einklappen'}
              title={sidebarCollapsed ? 'Bibliothek erweitern' : 'Bibliothek einklappen'}
              className="flex items-center justify-center lg:justify-start gap-2.5 min-h-[38px] flex-1 lg:flex-initial text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] transition-colors"
            >
              <Library className="w-5 h-5 shrink-0" />
              {!sidebarCollapsed && (
                <span className="hidden lg:inline font-display text-sm font-bold tracking-tight whitespace-nowrap">
                  Deine Bibliothek
                </span>
              )}
            </button>

            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => navigateToTab('collections')}
                aria-label="Neue Playlist erstellen oder Bibliothek verwalten"
                className="hidden lg:inline-flex items-center gap-1 min-h-[32px] px-3 rounded-full bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] text-xs font-semibold text-[var(--md-on-surface)] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Erstellen</span>
              </button>
            )}
          </div>

          {/* Library Filter Chips + Inline Filter Toggle */}
          {!sidebarCollapsed && (
            <div className="hidden lg:block px-4 pb-2.5 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSidebarFilter('collections')}
                    className={`min-h-[30px] px-3 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      sidebarFilter === 'collections'
                        ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)]'
                        : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)]'
                    }`}
                  >
                    Playlists
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarFilter('albums')}
                    className={`min-h-[30px] px-3 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      sidebarFilter === 'albums'
                        ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)]'
                        : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)]'
                    }`}
                  >
                    Alben
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setLibraryFilterOpen((open) => {
                      if (open) setLibraryFilterQuery('');
                      return !open;
                    });
                  }}
                  aria-label="In Bibliothek filtern"
                  className={`w-8 h-8 flex items-center justify-center rounded-full transition-colors ${
                    libraryFilterOpen
                      ? 'bg-[var(--md-surface-container)] text-[var(--md-on-surface)]'
                      : 'text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)] hover:text-[var(--md-on-surface)]'
                  }`}
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
              </div>

              {libraryFilterOpen && (
                <div className="relative">
                  <input
                    type="text"
                    value={libraryFilterQuery}
                    onChange={(e) => setLibraryFilterQuery(e.target.value)}
                    placeholder="In Bibliothek suchen"
                    aria-label="Bibliothek filtern"
                    className="w-full h-8 pl-2.5 pr-7 rounded-md bg-[var(--md-surface-container-low)] text-xs text-[var(--md-on-surface)] placeholder:text-[var(--md-on-surface-variant)] focus:outline-none focus:ring-1 focus:ring-[var(--md-primary)]"
                  />
                  {libraryFilterQuery && (
                    <button
                      type="button"
                      onClick={() => setLibraryFilterQuery('')}
                      aria-label="Filter leeren"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Scrollable Library Items */}
          <nav aria-label="Bibliotheks-Elemente" className="flex-1 overflow-y-auto spotify-scroll px-2 pb-3 space-y-1">
            {sidebarFilter === 'collections' ? (
              <>
                {/* Pinned Lieblingssongs */}
                {(!libraryFilterQuery.trim() ||
                  'lieblingssongs'.includes(libraryFilterQuery.trim().toLowerCase())) && (
                  <button
                    type="button"
                    onClick={openLibraryFavorites}
                    className={`w-full flex items-center justify-center ${
                      sidebarCollapsed ? '' : 'lg:justify-start'
                    } gap-3 p-1.5 lg:p-2 rounded-md text-left transition-colors min-h-[56px] ${
                      activeTab === 'collections' && showFavoritesView
                        ? 'bg-[var(--md-surface-container)]'
                        : 'hover:bg-[var(--md-surface-container-low)]'
                    }`}
                  >
                    <span className="w-11 h-11 rounded-[4px] bg-gradient-to-br from-blue-600 to-indigo-800 flex items-center justify-center shrink-0">
                      <Heart className="w-5 h-5 text-white fill-white" />
                    </span>
                    {!sidebarCollapsed && (
                      <span className="hidden lg:block min-w-0 flex-1">
                        <span className="block text-sm font-medium text-[var(--md-on-surface)] truncate">
                          Lieblingssongs
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--md-on-surface-variant)] truncate">
                          <Pin className="w-3 h-3 text-[var(--md-primary-text)] shrink-0 rotate-45" aria-hidden="true" />
                          <span>Playlist · {favoriteSongIds.length} Titel</span>
                        </span>
                      </span>
                    )}
                  </button>
                )}

                {/* User Private Collections */}
                {data.collections
                  .filter((col) =>
                    !libraryFilterQuery.trim() ||
                    col.name.toLowerCase().includes(libraryFilterQuery.trim().toLowerCase())
                  )
                  .map((col) => {
                    const colSongs = col.songIds
                      .map((id) => songById.get(id))
                      .filter((s): s is Song => Boolean(s));
                    const coverSrc = colSongs[0]
                      ? colSongs[0].coverUrl || albumById.get(colSongs[0].albumId)?.coverUrl
                      : undefined;
                    const active = activeTab === 'collections' && selectedCollectionId === col.id;
                    return (
                      <div
                        key={col.id}
                        className={`group flex items-center justify-center ${
                          sidebarCollapsed ? '' : 'lg:justify-between'
                        } gap-2 p-1.5 lg:p-2 rounded-md transition-colors min-h-[56px] ${
                          active
                            ? 'bg-[var(--md-surface-container)]'
                            : 'hover:bg-[var(--md-surface-container-low)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => openLibraryCollection(col.id)}
                          aria-label={`Playlist öffnen: ${col.name}`}
                          className={`flex items-center justify-center ${
                            sidebarCollapsed ? '' : 'lg:justify-start'
                          } gap-3 min-w-0 flex-1 text-left`}
                        >
                          <ArtworkCover
                            src={coverSrc}
                            alt={col.name}
                            title={col.name}
                            size="xs"
                            className="w-11 h-11"
                          />
                          {!sidebarCollapsed && (
                            <span className="hidden lg:block min-w-0 flex-1">
                              <span className="block text-sm font-medium text-[var(--md-on-surface)] truncate">
                                {col.name}
                              </span>
                              <span className="inline-flex items-center gap-1 text-xs text-[var(--md-on-surface-variant)] truncate">
                                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>Playlist · {colSongs.length}</span>
                              </span>
                            </span>
                          )}
                        </button>

                        {!sidebarCollapsed && colSongs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handlePlaySong(colSongs[0], colSongs)}
                            aria-label={`Playlist abspielen: ${col.name}`}
                            className="hidden lg:flex w-8 h-8 items-center justify-center rounded-full bg-[var(--md-primary)] text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity shrink-0"
                          >
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
              </>
            ) : (
              data.albums
                .filter((album) => {
                  const q = libraryFilterQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    album.title.toLowerCase().includes(q) ||
                    album.artist.toLowerCase().includes(q)
                  );
                })
                .map((album) => {
                  const active = activeTab === 'discover' && selectedAlbumId === album.id;
                  return (
                    <button
                      key={album.id}
                      type="button"
                      onClick={() => navigateToAlbum(album.id)}
                      aria-label={`Album öffnen: ${album.title}`}
                      className={`w-full flex items-center justify-center ${
                        sidebarCollapsed ? '' : 'lg:justify-start'
                      } gap-3 p-1.5 lg:p-2 rounded-md text-left transition-colors min-h-[56px] ${
                        active
                          ? 'bg-[var(--md-surface-container)]'
                          : 'hover:bg-[var(--md-surface-container-low)]'
                      }`}
                    >
                      <ArtworkCover
                        src={album.coverUrl}
                        alt={album.title}
                        accentHue={album.accentHue}
                        size="xs"
                        className="w-11 h-11"
                      />
                      {!sidebarCollapsed && (
                        <span className="hidden lg:block min-w-0 flex-1">
                          <span className="block text-sm font-medium text-[var(--md-on-surface)] truncate">
                            {album.title}
                          </span>
                          <span className="block text-xs text-[var(--md-on-surface-variant)] truncate">
                            Album · {album.artist}
                          </span>
                        </span>
                      )}
                    </button>
                  );
                })
            )}
          </nav>

          {/* Bottom User Status Switcher in Left Sidebar (lg+) */}
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setAccountModalOpen(true)}
              aria-label={currentUser ? `Konto & Einstellungen: ${displayName}` : 'Anmelden'}
              className="hidden lg:flex items-center gap-3 px-4 py-3 border-t border-[var(--md-outline)] dark:border-white/[0.06] hover:bg-[var(--md-surface-container-low)] transition-colors text-left shrink-0"
            >
              <span className="w-8 h-8 rounded-full bg-[var(--md-surface-container)] flex items-center justify-center shrink-0">
                {isAdmin ? (
                  <ShieldCheck className="w-4 h-4 text-[var(--md-primary-text)]" />
                ) : (
                  <UserIcon className="w-4 h-4" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-[var(--md-on-surface)] truncate">
                  {currentUser ? displayName : data.requiresAdminSetup ? 'Admin einrichten' : 'Anmelden'}
                </span>
                <span className="block text-[11px] text-[var(--md-on-surface-variant)] truncate">
                  {currentUser ? (isAdmin ? 'Administrator' : 'Hörer') : 'Konto & Design'}
                </span>
              </span>
            </button>
          )}
        </aside>

        {/* CENTER MAIN PANEL */}
        <main
          className={`flex-1 min-w-0 md:rounded-lg md:bg-[var(--md-surface)] md:border md:border-[var(--md-outline)] dark:md:border-transparent md:overflow-y-auto spotify-scroll px-4 sm:px-6 ${mainMobileBottomPadding}`}
        >
          {activeTab === 'discover' && (
            <DiscoverView
              userName={displayName}
              albums={data.albums}
              songs={data.songs}
              playHistory={currentUser.playHistory ?? []}
              favoriteSongIds={favoriteSongIds}
              currentSongId={currentSongId}
              isPlaying={isPlaying}
              selectedAlbumId={selectedAlbumId}
              selectedArtistName={selectedArtistName}
              compactMode={userSettings?.compactMode ?? false}
              showAudioSpecs={userSettings?.showAudioSpecs ?? true}
              onSelectAlbum={(id) => navigateToAlbum(id)}
              onSelectArtist={(artist) => navigateToArtist(artist)}
              onPlaySong={handlePlaySong}
              onPlayNext={handlePlayNext}
              onAddToQueue={handleAddToQueue}
              onShufflePlay={handleShufflePlay}
              onToggleFavorite={handleToggleFavorite}
              onAddToCollection={openCollectionPicker}
              onOpenSettings={() => setAccountModalOpen(true)}
              onOpenSongRequest={() => openSongRequestModal()}
            />
          )}

          {activeTab === 'search' && (
            <SearchCatalogView
              query={searchQuery}
              onQueryChange={setSearchQuery}
              songs={data.songs}
              albums={data.albums}
              favoriteSongIds={favoriteSongIds}
              currentSongId={currentSongId}
              isPlaying={isPlaying}
              compactMode={userSettings?.compactMode ?? false}
              showAudioSpecs={userSettings?.showAudioSpecs ?? true}
              onPlaySong={handlePlaySong}
              onPlayNext={handlePlayNext}
              onAddToQueue={handleAddToQueue}
              onToggleFavorite={handleToggleFavorite}
              onAddToCollection={openCollectionPicker}
              onOpenAlbum={(albumId) => navigateToAlbum(albumId)}
              onOpenArtist={(artist) => navigateToArtist(artist)}
              onOpenSongRequest={(initialQuery) => openSongRequestModal(initialQuery)}
            />
          )}

          {activeTab === 'collections' && (
            <CollectionsView
              userName={displayName}
              collections={data.collections}
              songs={data.songs}
              albums={data.albums}
              songRequests={myRequests}
              favoriteSongIds={favoriteSongIds}
              totalPlays={totalPlays}
              compactMode={userSettings?.compactMode ?? false}
              showAudioSpecs={userSettings?.showAudioSpecs ?? true}
              currentSongId={currentSongId}
              isPlaying={isPlaying}
              selectedCollectionId={selectedCollectionId}
              showFavoritesView={showFavoritesView}
              onSelectCollection={(colId) =>
                colId ? openLibraryCollection(colId) : navigateToTab('collections')
              }
              onSelectFavoritesView={(open) =>
                open ? openLibraryFavorites() : navigateToTab('collections')
              }
              onPlaySong={handlePlaySong}
              onPlayNext={handlePlayNext}
              onAddToQueue={handleAddToQueue}
              onShufflePlay={handleShufflePlay}
              onToggleFavorite={handleToggleFavorite}
              onAddToCollection={openCollectionPicker}
              onCreateCollection={handleCreateCollection}
              onUpdateCollection={handleUpdateCollection}
              onRemoveSongFromCollection={handleRemoveSongFromCollection}
              onDeleteCollection={handleDeleteCollection}
              onOpenAlbum={(albumId) => navigateToAlbum(albumId)}
              onOpenArtist={(artist) => navigateToArtist(artist)}
              onOpenSongRequest={() => openSongRequestModal()}
              onCancelSongRequest={handleCancelSongRequest}
            />
          )}

          {activeTab === 'admin' && (
            isAdmin ? (
              <AdminPanel
                data={data}
                currentSongId={currentSongId}
                isPlaying={isPlaying}
                currentTime={currentTime}
                onDataUpdated={setData}
                onPlaySong={handlePlaySong}
              />
            ) : (
              <div className="max-w-lg mx-auto my-12 p-8 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-center space-y-4">
                <ShieldCheck className="w-10 h-10 mx-auto text-[var(--md-primary-text)]" />
                <h1 className="font-display text-xl font-bold text-[var(--md-on-surface)]">
                  {currentUser
                    ? 'Administrator-Rechte erforderlich'
                    : data.requiresAdminSetup
                      ? 'Admin-Konto einrichten'
                      : 'Admin-Anmeldung erforderlich'}
                </h1>
                <p className="text-sm text-[var(--md-on-surface-variant)] leading-relaxed">
                  {currentUser
                    ? `Du bist aktuell als Hörer (${currentUser.name}) angemeldet. Melde dich mit einem Administrator-Konto an, um Titel hochzuladen, Alben zu konfigurieren, Lyrics zu pflegen oder Nutzer zu verwalten.`
                    : data.requiresAdminSetup
                      ? 'Lege einmalig Benutzername und Passwort für das Administrator-Konto fest, um das Admin-Studio zu öffnen.'
                      : 'Melde dich mit deinem Administrator-Benutzernamen und Passwort an, um auf das Admin-Studio zuzugreifen.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setAccountModalOpen(true)}
                    className="min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92"
                  >
                    {currentUser
                      ? 'Konto wechseln'
                      : data.requiresAdminSetup
                        ? 'Admin-Konto einrichten'
                        : 'Jetzt anmelden'}
                  </button>
                  <button
                    type="button"
                    onClick={navigateHome}
                    className="min-h-[44px] px-5 rounded-full bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm font-medium"
                  >
                    Zurück zu Entdecken
                  </button>
                </div>
              </div>
            )
          )}
        </main>

        {/* RIGHT SIDEBAR: AKTUELLE WIEDERGABE & WARTESCHLANGE (Desktop xl+, hidden in Admin workspace) */}
        {rightPanelOpen && activeTab !== 'admin' && (
          <NowPlayingPanel
            song={currentSong}
            album={currentAlbum}
            queue={queue.length > 0 ? queue : data.songs}
            albums={data.albums}
            activeTab={rightPanelTab}
            currentTime={currentTime}
            isFavorite={Boolean(currentSong && favoriteSongIds.includes(currentSong.id))}
            onChangeTab={setRightPanelTab}
            onClose={() => setRightPanelOpen(false)}
            onToggleFavorite={handleToggleFavorite}
            onPlaySong={handlePlaySong}
            onSeek={handleSeek}
            onMoveQueueItem={handleMoveQueueItem}
            onRemoveQueueItem={handleRemoveQueueItem}
            onClearUpcomingQueue={handleClearUpcomingQueue}
            onOpenFullSheet={() => setNowPlayingOpen(true)}
            onOpenAlbum={(albumId) => navigateToAlbum(albumId)}
            onOpenArtist={(artist) => navigateToArtist(artist)}
          />
        )}
      </div>

      {/* Persistent Spotify Web Bottom Player Bar */}
      <PlayerBar
        song={currentSong}
        album={currentAlbum}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        isFavorite={Boolean(currentSong && favoriteSongIds.includes(currentSong.id))}
        shuffle={shuffle}
        repeatMode={repeatMode}
        rightPanelOpen={rightPanelOpen}
        rightPanelTab={rightPanelTab}
        equalizerActive={equalizer.enabled}
        sleepTimerMode={sleepTimerMode}
        sleepTimerRemainingSec={sleepTimerRemainingSec}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={() => handleNext(true)}
        onToggleShuffle={() =>
          setShuffle((s) => {
            showToast(!s ? 'Zufallswiedergabe: An' : 'Zufallswiedergabe: Aus');
            return !s;
          })
        }
        onCycleRepeat={handleCycleRepeat}
        onToggleFavorite={handleToggleFavorite}
        onAddToCollection={openCollectionPicker}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onOpenSheet={() => setNowPlayingOpen(true)}
        onSelectRightPanelTab={handleSelectRightPanelTab}
        onOpenAudioTools={openAudioTools}
        onOpenArtist={(artist) => navigateToArtist(artist)}
      />

      {/* Mobile Fixed Bottom Navigation Bar (< md) */}
      <nav
        aria-label="Mobile Navigation"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 h-[58px] pb-safe glass-panel border-t border-[var(--md-outline)] grid items-center ${
          isAdmin ? 'grid-cols-4' : 'grid-cols-3'
        }`}
      >
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'discover') {
                  navigateHome();
                } else {
                  navigateToTab(item.id);
                }
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center min-h-[48px] gap-0.5 transition-colors ${
                active ? 'text-[var(--md-on-surface)] font-semibold' : 'text-[var(--md-on-surface-variant)]'
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? 'text-[var(--md-primary-text)]' : ''}`} />
              <span className="text-[10px] tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Fullscreen Now Playing & Synced Lyrics Sheet */}
      <NowPlayingSheet
        open={nowPlayingOpen}
        song={currentSong}
        album={currentAlbum}
        queue={queue.length > 0 ? queue : data.songs}
        albums={data.albums}
        isPlaying={isPlaying}
        isFavorite={Boolean(currentSong && favoriteSongIds.includes(currentSong.id))}
        shuffle={shuffle}
        repeatMode={repeatMode}
        equalizerActive={equalizer.enabled}
        sleepTimerMode={sleepTimerMode}
        sleepTimerRemainingSec={sleepTimerRemainingSec}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        showAudioSpecs={userSettings?.showAudioSpecs ?? true}
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={() => handleNext(true)}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={handleCycleRepeat}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onToggleFavorite={handleToggleFavorite}
        onAddToCollection={openCollectionPicker}
        onPlayFromQueue={(song) => handlePlaySong(song, queue.length > 0 ? queue : data.songs)}
        onMoveQueueItem={handleMoveQueueItem}
        onRemoveQueueItem={handleRemoveQueueItem}
        onClearUpcomingQueue={handleClearUpcomingQueue}
        onOpenAudioTools={openAudioTools}
        onOpenArtist={(artist) => navigateToArtist(artist)}
      />

      {/* Audio Equalizer, Sleep Timer & Keyboard Shortcuts Modal */}
      <AudioToolsModal
        open={audioToolsOpen}
        activeTab={audioToolsTab}
        equalizer={equalizer}
        sleepTimerMode={sleepTimerMode}
        sleepTimerRemainingSec={sleepTimerRemainingSec}
        onChangeTab={setAudioToolsTab}
        onChangeEqualizer={setEqualizer}
        onSetSleepTimerMinutes={handleSetSleepTimerMinutes}
        onSetSleepTimerEndOfTrack={handleSetSleepTimerEndOfTrack}
        onClose={() => setAudioToolsOpen(false)}
      />

      {/* Add to Private Collection Modal */}
      <AddToCollectionModal
        song={collectionModalSong}
        collections={data.collections}
        onClose={() => setCollectionModalSong(null)}
        onToggleSongInCollection={handleToggleSongInCollection}
        onCreateAndAdd={handleCreateAndAdd}
      />

      {/* Song Upload Request Modal */}
      <SongRequestModal
        open={songRequestModalOpen}
        initialQuery={songRequestInitialQuery}
        myRequests={myRequests}
        onClose={() => setSongRequestModalOpen(false)}
        onSubmit={handleSubmitSongRequest}
        onCancelRequest={handleCancelSongRequest}
      />

      {/* Account, Password & User Settings Modal */}
      <AccountModal
        open={accountModalOpen}
        currentUser={currentUser}
        requiresAdminSetup={data.requiresAdminSetup}
        darkMode={darkMode}
        onToggleDarkMode={(nextDark) => setDarkMode(nextDark)}
        onClose={() => setAccountModalOpen(false)}
        onLogin={handleLogin}
        onSetupAdmin={handleSetupAdmin}
        onLogout={handleLogout}
        onSaveAccountSettings={handleSaveAccountSettings}
      />

      {/* Subtle Action Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[126px] md:bottom-[96px] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[var(--md-on-surface)] text-[var(--md-canvas)] text-xs font-semibold shadow-xl pointer-events-none"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
