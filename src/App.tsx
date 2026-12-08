import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  FolderHeart,
  Heart,
  Home,
  Inbox,
  Library,
  Lock,
  Play,
  Plus,
  Search,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { BootstrapPayload, Collection, PersonalizedPlaylist, Song } from './types';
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
import { SongRequestModal } from './components/SongRequestModal';

type AppTab = 'discover' | 'search' | 'collections' | 'admin';
type SidebarLibraryFilter = 'collections' | 'albums';

const STORAGE_USER_KEY = 'pizzaschleppa_active_user';
const STORAGE_THEME_KEY = 'pizzaschleppa_theme';

export default function App() {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('discover');
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [showFavoritesView, setShowFavoritesView] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarFilter, setSidebarFilter] = useState<SidebarLibraryFilter>('collections');
  const [rightPanelOpen, setRightPanelOpen] = useState(false);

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

  // Load initial data
  useEffect(() => {
    let active = true;
    const savedUserId = localStorage.getItem(STORAGE_USER_KEY) || undefined;
    api
      .fetchBootstrap(savedUserId)
      .then((payload) => {
        if (!active) return;
        setData(payload);
        localStorage.setItem(STORAGE_USER_KEY, payload.currentUser.id);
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

  const availableGenres = useMemo(() => {
    const base = new Set<string>(['Ambient', 'Neo-Klassik', 'Electronic', 'Indie', 'Acoustic']);
    for (const s of data?.songs ?? []) base.add(s.genre);
    return Array.from(base);
  }, [data?.songs]);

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
      audio.src = song.audioUrl;
      audio.volume = volume;
      audio.load();
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));

      if (data) {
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

  const handlePlayPlaylist = useCallback(
    (playlist: PersonalizedPlaylist) => {
      const songs = playlist.songIds
        .map((id) => songById.get(id))
        .filter((s): s is Song => Boolean(s));
      if (songs[0]) {
        handlePlaySong(songs[0], songs);
      }
    },
    [handlePlaySong, songById]
  );

  const handleToggleFavorite = useCallback(
    async (song: Song) => {
      if (!data) return;
      const updated = await api.toggleFavoriteSong(data.currentUser.id, song.id);
      setData(updated);
    },
    [data]
  );

  const handleSwitchUser = async (userId: string) => {
    const updated = await api.switchUserAccount(userId);
    setData(updated);
    localStorage.setItem(STORAGE_USER_KEY, updated.currentUser.id);
    if (updated.currentUser.role !== 'admin' && activeTab === 'admin') {
      setActiveTab('discover');
    }
  };

  const handleSavePreferences = async (preferredGenres: string[]) => {
    if (!data) return;
    const updated = await api.updateUserPreferences(data.currentUser.id, preferredGenres);
    setData(updated);
  };

  const handleCreateCollection = async (name: string, description: string) => {
    if (!data) return;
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
    if (!data) return;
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
    setSongRequestInitialQuery(initialQuery);
    setSongRequestModalOpen(true);
  };

  const handleSubmitSongRequest = async (payload: {
    title: string;
    artist: string;
    albumHint: string;
    genre: string;
    referenceUrl: string;
    note: string;
  }) => {
    if (!data) return;
    const res = await api.createSongRequest({
      requestedById: data.currentUser.id,
      ...payload,
    });
    setData(res.bootstrap);
  };

  const handleCancelSongRequest = async (requestId: string) => {
    if (!data) return;
    const updated = await api.deleteSongRequest(requestId, data.currentUser.id);
    setData(updated);
  };

  const navigateHome = () => {
    setSelectedAlbumId(null);
    setSelectedPlaylistId(null);
    setSelectedCollectionId(null);
    setShowFavoritesView(false);
    setActiveTab('discover');
  };

  const navigateToAlbum = (albumId: string | null) => {
    setSelectedPlaylistId(null);
    setSelectedCollectionId(null);
    setShowFavoritesView(false);
    setSelectedAlbumId(albumId);
    setActiveTab('discover');
  };

  const openLibraryCollection = (collectionId: string) => {
    setShowFavoritesView(false);
    setSelectedCollectionId(collectionId);
    setActiveTab('collections');
  };

  const openLibraryFavorites = () => {
    setSelectedCollectionId(null);
    setShowFavoritesView(true);
    setActiveTab('collections');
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

  const isAdmin = data.currentUser.role === 'admin';
  const adminAccount = data.users.find((u) => u.role === 'admin' && u.status === 'active');
  const myRequests = data.songRequests.filter((r) => r.requestedById === data.currentUser.id);
  const pendingAdminRequests = data.songRequests.filter((r) => r.status === 'pending').length;

  const mobileNavItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'discover', label: 'Entdecken', icon: Compass },
    { id: 'search', label: 'Suche', icon: Search },
    { id: 'collections', label: 'Bibliothek', icon: FolderHeart },
    { id: 'admin', label: 'Admin', icon: ShieldCheck },
  ];

  const mainMobileBottomPadding = currentSong ? 'pb-36 md:pb-6' : 'pb-20 md:pb-6';
  const userInitial = data.currentUser.name.trim().charAt(0).toUpperCase() || 'P';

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
          } else {
            handleNext();
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => setIsPlaying(false)}
      />

      {/* SPOTIFY WEB DESKTOP / iPAD TOP BAR */}
      <header className="hidden md:grid grid-cols-[minmax(0,1fr)_minmax(340px,480px)_minmax(0,1fr)] items-center gap-4 h-16 px-4 bg-[var(--md-canvas)] shrink-0 z-40">
        {/* Zone 1: Brand Wordmark */}
        <div className="flex items-center min-w-0">
          <a
            href="#discover"
            onClick={(e) => {
              e.preventDefault();
              navigateHome();
            }}
            aria-label="pizzaschleppa Music Startseite"
            className="focus-visible:outline-2 focus-visible:outline-[var(--md-primary)] rounded-lg py-1"
          >
            <BrandMark />
          </a>
        </div>

        {/* Zone 2: Circular Home Button + Global Spotify Search Bar */}
        <div className="flex items-center gap-2 w-full">
          <button
            type="button"
            onClick={navigateHome}
            aria-label="Startseite (Entdecken)"
            aria-current={activeTab === 'discover' ? 'page' : undefined}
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
              type="text"
              inputMode="search"
              value={searchQuery}
              onFocus={() => setActiveTab('search')}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeTab !== 'search') setActiveTab('search');
              }}
              placeholder="Was möchtest du hören?"
              aria-label="Globalen Katalog durchsuchen"
              className="w-full h-11 pl-10 pr-20 rounded-full bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] focus:bg-[var(--md-surface-container)] border border-transparent focus:border-[var(--md-primary)] text-sm text-[var(--md-on-surface)] placeholder:text-[var(--md-on-surface-variant)] focus:outline-none transition-colors"
            />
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
              onClick={() => setActiveTab('search')}
              aria-label="Alle Genres und Katalog öffnen"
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

        {/* Zone 3: Song anfragen + Admin + Account Avatar */}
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

          <button
            type="button"
            onClick={() => setActiveTab('admin')}
            aria-current={activeTab === 'admin' ? 'page' : undefined}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'admin'
                ? 'bg-[var(--md-primary)] text-white'
                : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-high)]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Admin</span>
            {isAdmin && pendingAdminRequests > 0 && (
              <span className="font-mono-tabular opacity-85">({pendingAdminRequests})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            aria-label={`Konto und Geschmack: ${data.currentUser.name}`}
            className="w-10 h-10 flex items-center justify-center rounded-full bg-[var(--md-surface-container-high)] hover:scale-105 text-sm font-bold text-[var(--md-on-surface)] transition-transform shrink-0 border border-[var(--md-outline)]"
          >
            {userInitial}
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
            aria-label={`Konto öffnen: ${data.currentUser.name}`}
            className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-full bg-[var(--md-surface-container-low)] text-xs font-medium text-[var(--md-on-surface)] whitespace-nowrap shrink-0"
          >
            {isAdmin ? (
              <ShieldCheck className="w-4 h-4 text-[var(--md-primary-text)]" />
            ) : (
              <UserIcon className="w-4 h-4" />
            )}
            <span className="max-w-[96px] truncate">{data.currentUser.name.split(' ')[0]}</span>
          </button>
        </div>
      </header>

      {/* SPOTIFY WEB MULTI-PANEL BODY */}
      <div className="md:flex-1 md:min-h-0 md:flex md:gap-2 md:px-2 md:pb-[92px]">
        {/* LEFT SIDEBAR: DEINE BIBLIOTHEK (md+) */}
        <aside
          aria-label="Deine Bibliothek"
          className="hidden md:flex flex-col w-[78px] lg:w-[264px] xl:w-[290px] shrink-0 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] overflow-hidden"
        >
          {/* Library Header */}
          <div className="px-3 lg:px-4 pt-3.5 pb-2.5 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedCollectionId(null);
                setShowFavoritesView(false);
                setActiveTab('collections');
              }}
              aria-label="Deine Bibliothek öffnen"
              className="flex items-center justify-center lg:justify-start gap-2.5 min-h-[40px] flex-1 lg:flex-initial text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] transition-colors"
            >
              <Library className="w-5 h-5 shrink-0" />
              <span className="hidden lg:inline font-display text-sm font-bold tracking-tight">
                Deine Bibliothek
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedCollectionId(null);
                setShowFavoritesView(false);
                setActiveTab('collections');
              }}
              aria-label="Neue Playlist oder Bibliothek verwalten"
              className="hidden lg:flex w-8 h-8 items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-low)] hover:text-[var(--md-on-surface)] transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Library Filter Chips */}
          <div className="hidden lg:flex items-center gap-1.5 px-4 pb-2.5 shrink-0">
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

          {/* Scrollable Library Items */}
          <nav aria-label="Bibliotheks-Elemente" className="flex-1 overflow-y-auto spotify-scroll px-2 pb-3 space-y-1">
            {sidebarFilter === 'collections' ? (
              <>
                {/* Pinned Lieblingssongs */}
                <button
                  type="button"
                  onClick={openLibraryFavorites}
                  className={`w-full flex items-center justify-center lg:justify-start gap-3 p-1.5 lg:p-2 rounded-md text-left transition-colors min-h-[56px] ${
                    activeTab === 'collections' && showFavoritesView
                      ? 'bg-[var(--md-surface-container)]'
                      : 'hover:bg-[var(--md-surface-container-low)]'
                  }`}
                >
                  <span className="w-11 h-11 rounded-[4px] bg-gradient-to-br from-blue-600 to-indigo-800 flex items-center justify-center shrink-0">
                    <Heart className="w-5 h-5 text-white fill-white" />
                  </span>
                  <span className="hidden lg:block min-w-0 flex-1">
                    <span className="block text-sm font-medium text-[var(--md-on-surface)] truncate">
                      Lieblingssongs
                    </span>
                    <span className="block text-xs text-[var(--md-on-surface-variant)] truncate">
                      Playlist · {data.currentUser.favoriteSongIds.length} Titel
                    </span>
                  </span>
                </button>

                {/* User Private Collections */}
                {data.collections.map((col) => {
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
                      className={`group flex items-center justify-center lg:justify-between gap-2 p-1.5 lg:p-2 rounded-md transition-colors min-h-[56px] ${
                        active
                          ? 'bg-[var(--md-surface-container)]'
                          : 'hover:bg-[var(--md-surface-container-low)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openLibraryCollection(col.id)}
                        aria-label={`Playlist öffnen: ${col.name}`}
                        className="flex items-center justify-center lg:justify-start gap-3 min-w-0 flex-1 text-left"
                      >
                        <ArtworkCover
                          src={coverSrc}
                          alt={col.name}
                          title={col.name}
                          size="xs"
                          className="w-11 h-11"
                        />
                        <span className="hidden lg:block min-w-0 flex-1">
                          <span className="block text-sm font-medium text-[var(--md-on-surface)] truncate">
                            {col.name}
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs text-[var(--md-on-surface-variant)] truncate">
                            <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>Playlist · {colSongs.length}</span>
                          </span>
                        </span>
                      </button>

                      {colSongs.length > 0 && (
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
              data.albums.map((album) => {
                const active = activeTab === 'discover' && selectedAlbumId === album.id;
                return (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => navigateToAlbum(album.id)}
                    aria-label={`Album öffnen: ${album.title}`}
                    className={`w-full flex items-center justify-center lg:justify-start gap-3 p-1.5 lg:p-2 rounded-md text-left transition-colors min-h-[56px] ${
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
                    <span className="hidden lg:block min-w-0 flex-1">
                      <span className="block text-sm font-medium text-[var(--md-on-surface)] truncate">
                        {album.title}
                      </span>
                      <span className="block text-xs text-[var(--md-on-surface-variant)] truncate">
                        Album · {album.artist}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </nav>

          {/* Bottom User Status Switcher in Left Sidebar (lg+) */}
          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            aria-label={`Konto und Geschmack: ${data.currentUser.name}`}
            className="hidden lg:flex items-center gap-3 px-4 py-3 border-t border-[var(--md-outline)] hover:bg-[var(--md-surface-container-low)] transition-colors text-left shrink-0"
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
                {data.currentUser.name}
              </span>
              <span className="block text-[11px] text-[var(--md-on-surface-variant)] truncate">
                {isAdmin ? 'Administrator' : 'Hörer'}
              </span>
            </span>
          </button>
        </aside>

        {/* CENTER MAIN PANEL */}
        <main
          className={`flex-1 min-w-0 md:rounded-lg md:bg-[var(--md-surface)] md:border md:border-[var(--md-outline)] md:overflow-y-auto spotify-scroll px-4 sm:px-6 pt-4 sm:pt-6 ${mainMobileBottomPadding}`}
        >
          {activeTab === 'discover' && (
            <DiscoverView
              userName={data.currentUser.name}
              albums={data.albums}
              songs={data.songs}
              personalizedPlaylists={data.personalizedPlaylists}
              tasteProfile={data.tasteProfile}
              favoriteSongIds={data.currentUser.favoriteSongIds}
              currentSongId={currentSongId}
              isPlaying={isPlaying}
              selectedAlbumId={selectedAlbumId}
              selectedPlaylistId={selectedPlaylistId}
              onSelectAlbum={(id) => {
                setSelectedPlaylistId(null);
                setSelectedAlbumId(id);
              }}
              onSelectPlaylist={(id) => {
                setSelectedAlbumId(null);
                setSelectedPlaylistId(id);
              }}
              onPlaySong={handlePlaySong}
              onPlayPlaylist={handlePlayPlaylist}
              onToggleFavorite={handleToggleFavorite}
              onAddToCollection={(song) => setCollectionModalSong(song)}
              onOpenTasteSettings={() => setAccountModalOpen(true)}
              onOpenSongRequest={() => openSongRequestModal()}
            />
          )}

          {activeTab === 'search' && (
            <SearchCatalogView
              query={searchQuery}
              onQueryChange={setSearchQuery}
              songs={data.songs}
              albums={data.albums}
              favoriteSongIds={data.currentUser.favoriteSongIds}
              currentSongId={currentSongId}
              isPlaying={isPlaying}
              onPlaySong={handlePlaySong}
              onToggleFavorite={handleToggleFavorite}
              onAddToCollection={(song) => setCollectionModalSong(song)}
              onOpenAlbum={(albumId) => navigateToAlbum(albumId)}
              onOpenSongRequest={(initialQuery) => openSongRequestModal(initialQuery)}
            />
          )}

          {activeTab === 'collections' && (
            <CollectionsView
              collections={data.collections}
              songs={data.songs}
              albums={data.albums}
              songRequests={myRequests}
              favoriteSongIds={data.currentUser.favoriteSongIds}
              tasteProfile={data.tasteProfile}
              currentSongId={currentSongId}
              isPlaying={isPlaying}
              selectedCollectionId={selectedCollectionId}
              showFavoritesView={showFavoritesView}
              onSelectCollection={setSelectedCollectionId}
              onSelectFavoritesView={setShowFavoritesView}
              onPlaySong={handlePlaySong}
              onToggleFavorite={handleToggleFavorite}
              onAddToCollection={(song) => setCollectionModalSong(song)}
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
                  Administrator-Rechte erforderlich
                </h1>
                <p className="text-sm text-[var(--md-on-surface-variant)] leading-relaxed">
                  Du bist aktuell als Hörer ({data.currentUser.name}) angemeldet. Wechsle auf ein Administrator-Konto, um Titel hochzuladen, Alben zu konfigurieren, Lyrics zu pflegen oder Nutzer zu verwalten.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  {adminAccount && (
                    <button
                      type="button"
                      onClick={() => handleSwitchUser(adminAccount.id)}
                      className="min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92"
                    >
                      Zu Admin ({adminAccount.name}) wechseln
                    </button>
                  )}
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
            isFavorite={Boolean(currentSong && data.currentUser.favoriteSongIds.includes(currentSong.id))}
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
        isFavorite={Boolean(currentSong && data.currentUser.favoriteSongIds.includes(currentSong.id))}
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
        onAddToCollection={(song) => setCollectionModalSong(song)}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onOpenSheet={() => setNowPlayingOpen(true)}
        onToggleRightPanel={() => setRightPanelOpen((open) => !open)}
      />

      {/* Mobile Fixed Bottom Navigation Bar (< md) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[58px] pb-safe glass-panel border-t border-[var(--md-outline)] grid grid-cols-4 items-center"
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
                  setActiveTab(item.id);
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
        isFavorite={Boolean(currentSong && data.currentUser.favoriteSongIds.includes(currentSong.id))}
        shuffle={shuffle}
        repeat={repeat}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onToggleRepeat={() => setRepeat((r) => !r)}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onToggleFavorite={handleToggleFavorite}
        onAddToCollection={(song) => setCollectionModalSong(song)}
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

      {/* Account & Taste Preferences Modal */}
      <AccountModal
        open={accountModalOpen}
        currentUser={data.currentUser}
        users={data.users}
        availableGenres={availableGenres}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onClose={() => setAccountModalOpen(false)}
        onSwitchUser={handleSwitchUser}
        onSavePreferences={handleSavePreferences}
      />
    </div>
  );
}
