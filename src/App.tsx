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

type AppTab = 'discover' | 'search' | 'collections' | 'admin';
type SidebarLibraryFilter = 'collections' | 'albums';

interface NavSnapshot {
  activeTab: AppTab;
  selectedAlbumId: string | null;
  selectedCollectionId: string | null;
  showFavoritesView: boolean;
}

const INITIAL_NAV: NavSnapshot = {
  activeTab: 'discover',
  selectedAlbumId: null,
  selectedCollectionId: null,
  showFavoritesView: false,
};

const STORAGE_THEME_KEY = 'pizzaschleppa_theme';

export default function App() {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('discover');
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [showFavoritesView, setShowFavoritesView] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarFilter, setSidebarFilter] = useState<SidebarLibraryFilter>('collections');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [libraryFilterOpen, setLibraryFilterOpen] = useState(false);
  const [libraryFilterQuery, setLibraryFilterQuery] = useState('');
  const [rightPanelOpen, setRightPanelOpen] = useState(false);

  const [navHistory, setNavHistory] = useState<NavSnapshot[]>([INITIAL_NAV]);
  const [navIndex, setNavIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Modals & sheets
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [collectionModalSong, setCollectionModalSong] = useState<Song | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [songRequestModalOpen, setSongRequestModalOpen] = useState(false);
  const [songRequestInitialQuery, setSongRequestInitialQuery] = useState('');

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
  const [queue, setQueue] = useState<Song[]>([]);
  const [currentSongId, setCurrentSongId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const syncedSettingsUserIdRef = useRef<string | null>(null);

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

  // Apply persisted user playback & appearance settings when logging in or switching user
  useEffect(() => {
    const user = data?.currentUser;
    if (!user) {
      syncedSettingsUserIdRef.current = null;
      return;
    }
    if (syncedSettingsUserIdRef.current === user.id) return;
    syncedSettingsUserIdRef.current = user.id;

    const settings = user.settings;
    if (settings) {
      setDarkMode(settings.theme !== 'light');
      setVolume(settings.defaultVolume);
      setShuffle(settings.defaultShuffle);
      setRepeat(settings.defaultRepeat);
      if (audioRef.current) {
        audioRef.current.volume = settings.defaultVolume;
      }
    }
  }, [data?.currentUser]);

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

  const handlePlaySong = useCallback(
    async (song: Song, nextQueue?: Song[]) => {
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
          audio.play().catch(() => {});
          setIsPlaying(true);
        }
        return;
      }

      setCurrentSongId(song.id);
      setCurrentTime(0);
      setDuration(song.durationSec);
      audio.src = api.resolveMediaUrl(song.audioUrl) || song.audioUrl;
      audio.volume = volume;
      audio.load();
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));

      if (data?.currentUser) {
        api
          .recordSongPlay(data.currentUser.id, song.id)
          .then((updated) => setData(updated))
          .catch(() => {});
      }
    },
    [currentSongId, data, isPlaying, queue.length, volume]
  );

  const handleTogglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  }, [currentSong, isPlaying]);

  const handleNext = useCallback(() => {
    const list = queue.length > 0 ? queue : data?.songs ?? [];
    if (list.length === 0) return;

    if (shuffle && list.length > 1) {
      const candidates = list.filter((s) => s.id !== currentSongId);
      const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? list[0];
      handlePlaySong(pick, list);
      return;
    }

    const idx = list.findIndex((s) => s.id === currentSongId);
    const nextSong = list[(idx + 1) % list.length];
    if (nextSong) handlePlaySong(nextSong, list);
  }, [currentSongId, data?.songs, handlePlaySong, queue, shuffle]);

  const handlePrev = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const list = queue.length > 0 ? queue : data?.songs ?? [];
    if (list.length === 0) return;
    const idx = list.findIndex((s) => s.id === currentSongId);
    const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
    const prevSong = list[prevIdx];
    if (prevSong) handlePlaySong(prevSong, list);
  }, [currentSongId, data?.songs, handlePlaySong, queue]);

  const handleSeek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = time;
    setCurrentTime(time);
  }, []);

  const handleVolumeChange = useCallback((vol: number) => {
    setVolume(vol);
    if (audioRef.current) {
      audioRef.current.volume = vol;
    }
  }, []);

  const handleShufflePlay = useCallback(
    (list: Song[]) => {
      if (list.length === 0) return;
      setShuffle(true);
      const pick = list[Math.floor(Math.random() * list.length)] ?? list[0];
      handlePlaySong(pick, list);
    },
    [handlePlaySong]
  );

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
    setCurrentSongId(null);
    setQueue([]);
    setCurrentTime(0);
    setDuration(0);
    setAccountModalOpen(false);
    setNowPlayingOpen(false);
    setSongRequestModalOpen(false);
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
      setRepeat(nextSettings.defaultRepeat);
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

  // Global keyboard shortcut: Ctrl+K / Cmd+K or / focuses Spotify search bar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!data?.currentUser) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !isTyping)) {
        e.preventDefault();
        setActiveTab('search');
        requestAnimationFrame(() => searchInputRef.current?.focus());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [data?.currentUser]);

  const navigateHome = () => {
    pushNav(INITIAL_NAV);
  };

  const navigateToAlbum = (albumId: string | null) => {
    pushNav({
      activeTab: 'discover',
      selectedAlbumId: albumId,
      selectedCollectionId: null,
      showFavoritesView: false,
    });
  };

  const openLibraryCollection = (collectionId: string) => {
    pushNav({
      activeTab: 'collections',
      selectedAlbumId: null,
      selectedCollectionId: collectionId,
      showFavoritesView: false,
    });
  };

  const openLibraryFavorites = () => {
    pushNav({
      activeTab: 'collections',
      selectedAlbumId: null,
      selectedCollectionId: null,
      showFavoritesView: true,
    });
  };

  const navigateToTab = (tab: AppTab) => {
    pushNav({
      activeTab: tab,
      selectedAlbumId: null,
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
        preload="metadata"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) {
            setDuration(e.currentTarget.duration);
          }
        }}
        onEnded={() => {
          if (repeat && audioRef.current) {
            audioRef.current.currentTime = 0;
            audioRef.current.play().catch(() => {});
          } else if (userSettings?.autoplay ?? true) {
            handleNext();
          } else {
            setIsPlaying(false);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => setIsPlaying(false)}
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
              favoriteSongIds={favoriteSongIds}
              currentSongId={currentSongId}
              isPlaying={isPlaying}
              selectedAlbumId={selectedAlbumId}
              compactMode={userSettings?.compactMode ?? false}
              showAudioSpecs={userSettings?.showAudioSpecs ?? true}
              onSelectAlbum={(id) => navigateToAlbum(id)}
              onPlaySong={handlePlaySong}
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
              onToggleFavorite={handleToggleFavorite}
              onAddToCollection={openCollectionPicker}
              onOpenAlbum={(albumId) => navigateToAlbum(albumId)}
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
              onShufflePlay={handleShufflePlay}
              onToggleFavorite={handleToggleFavorite}
              onAddToCollection={openCollectionPicker}
              onCreateCollection={handleCreateCollection}
              onRemoveSongFromCollection={handleRemoveSongFromCollection}
              onDeleteCollection={handleDeleteCollection}
              onOpenAlbum={(albumId) => navigateToAlbum(albumId)}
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

        {/* RIGHT SIDEBAR: AKTUELLE WIEDERGABE (Desktop xl+, hidden in Admin workspace) */}
        {rightPanelOpen && activeTab !== 'admin' && (
          <NowPlayingPanel
            song={currentSong}
            album={currentAlbum}
            queue={queue.length > 0 ? queue : data.songs}
            albums={data.albums}
            currentTime={currentTime}
            isFavorite={Boolean(currentSong && favoriteSongIds.includes(currentSong.id))}
            onClose={() => setRightPanelOpen(false)}
            onToggleFavorite={handleToggleFavorite}
            onPlaySong={handlePlaySong}
            onOpenFullSheet={() => setNowPlayingOpen(true)}
            onOpenAlbum={(albumId) => navigateToAlbum(albumId)}
          />
        )}
      </div>

      {/* Persistent Spotify Web Bottom Player Bar */}
      <PlayerBar
        song={currentSong}
        album={currentAlbum}
        isPlaying={isPlaying}
        isFavorite={Boolean(currentSong && favoriteSongIds.includes(currentSong.id))}
        shuffle={shuffle}
        repeat={repeat}
        rightPanelOpen={rightPanelOpen}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onToggleRepeat={() => setRepeat((r) => !r)}
        onToggleFavorite={handleToggleFavorite}
        onAddToCollection={openCollectionPicker}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onOpenSheet={() => setNowPlayingOpen(true)}
        onToggleRightPanel={() => setRightPanelOpen((open) => !open)}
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
        repeat={repeat}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        showAudioSpecs={userSettings?.showAudioSpecs ?? true}
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onToggleRepeat={() => setRepeat((r) => !r)}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onToggleFavorite={handleToggleFavorite}
        onAddToCollection={openCollectionPicker}
        onPlayFromQueue={(song) => handlePlaySong(song, queue.length > 0 ? queue : data.songs)}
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
    </div>
  );
}
