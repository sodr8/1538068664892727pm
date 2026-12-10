import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Clock3,
  Disc3,
  DownloadCloud,
  ExternalLink,
  FileAudio,
  FileText,
  Inbox,
  MessageSquareQuote,
  Music2,
  PackageCheck,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Album,
  BootstrapPayload,
  Song,
  SongRequest,
  SongRequestStatus,
  SystemStatusResponse,
  SystemUpdateApplyResponse,
  SystemUpdateCheckResponse,
  User,
  UserRole,
} from '../types';
import {
  deriveFallbackTagsFromFilename,
  detectAudioFormat,
  formatAudioSpec,
  parseAudioFileBytes,
  type ParsedAudioTags,
} from '../utils/audioMetadata';
import { formatDuration, formatLrcTimestamp } from '../utils/format';
import { normalizeLyricsText, parseLyrics } from '../utils/lyrics';
import { computeTasteProfile } from '../utils/recommendations';
import {
  countPendingSongRequests,
  getSongRequestStatusLabel,
  sortSongRequests,
} from '../utils/songRequests';
import * as api from '../api/client';
import { ArtworkCover } from './ArtworkCover';

type AdminTab = 'songs' | 'requests' | 'albums' | 'lyrics' | 'users' | 'system';

interface AdminPanelProps {
  data: BootstrapPayload;
  currentSongId: string | null;
  isPlaying: boolean;
  currentTime: number;
  onDataUpdated: (next: BootstrapPayload) => void;
  onPlaySong: (song: Song, queue?: Song[]) => void;
}

const STUDIO_COVERS = [
  { label: 'Nachtschicht (Beton)', url: '/src/assets/images/album_nachtschicht_1796664410826.jpg' },
  { label: 'Kaltes Licht (Glas)', url: '/src/assets/images/album_kaltes_licht_1796664411756.jpg' },
  { label: 'Analog Herz (VU-Meter)', url: '/src/assets/images/album_analog_herz_1796664411393.jpg' },
  { label: 'Stadtregen (Blaue Stunde)', url: '/src/assets/images/album_stadtregen_1796664412176.jpg' },
  { label: 'Sommerstudio (Leinen)', url: '/src/assets/images/album_sommerstudio_1796664412642.jpg' },
];

export const AdminPanel: React.FC<AdminPanelProps> = ({
  data,
  currentSongId,
  isPlaying,
  currentTime,
  onDataUpdated,
  onPlaySong,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('songs');
  const [bannerMessage, setBannerMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const currentActorId = data.currentUser?.id ?? 'u-admin';

  const albumById = useMemo(() => new Map(data.albums.map((a) => [a.id, a])), [data.albums]);

  // --- TAB 1: SONGS & UPLOAD ---
  const [songSearch, setSongSearch] = useState('');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showOptionalUploadMeta, setShowOptionalUploadMeta] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadArtist, setUploadArtist] = useState('');
  const [uploadAlbumId, setUploadAlbumId] = useState('');
  const [uploadAlbumTitle, setUploadAlbumTitle] = useState('');
  const [uploadGenre, setUploadGenre] = useState('');
  const [uploadMoods, setUploadMoods] = useState('');
  const [uploadKey, setUploadKey] = useState('');
  const [uploadSynthStyle, setUploadSynthStyle] = useState<'ambient' | 'electronic' | 'acoustic' | 'indie'>('indie');
  const [uploadLyrics, setUploadLyrics] = useState('');
  const [uploadAudioFile, setUploadAudioFile] = useState<File | null>(null);
  const [uploadLrcFile, setUploadLrcFile] = useState<File | null>(null);
  const [uploadLrcStatus, setUploadLrcStatus] = useState<string | null>(null);
  const [uploadExtractedTags, setUploadExtractedTags] = useState<ParsedAudioTags | null>(null);
  const [uploadExtractedCoverUrl, setUploadExtractedCoverUrl] = useState<string | null>(null);
  const [uploadDurationSec, setUploadDurationSec] = useState<number | null>(null);
  const [uploadDetectedSpec, setUploadDetectedSpec] = useState<string | null>(null);
  const [uploadRequestId, setUploadRequestId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editAlbumId, setEditAlbumId] = useState('');
  const [editGenre, setEditGenre] = useState('');
  const [editKey, setEditKey] = useState('');
  const [editMoods, setEditMoods] = useState('');

  useEffect(() => {
    return () => {
      if (uploadExtractedCoverUrl) {
        URL.revokeObjectURL(uploadExtractedCoverUrl);
      }
    };
  }, [uploadExtractedCoverUrl]);

  const filteredSongs = useMemo(() => {
    const q = songSearch.trim().toLowerCase();
    if (!q) return data.songs;
    return data.songs.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q) ||
        (s.audioFormat || '').toLowerCase().includes(q)
    );
  }, [data.songs, songSearch]);

  const resetUploadForm = () => {
    setUploadTitle('');
    setUploadArtist('');
    setUploadAlbumId('');
    setUploadAlbumTitle('');
    setUploadGenre('');
    setUploadMoods('');
    setUploadKey('');
    setUploadLyrics('');
    setUploadAudioFile(null);
    setUploadLrcFile(null);
    setUploadLrcStatus(null);
    setUploadExtractedTags(null);
    setUploadExtractedCoverUrl(null);
    setUploadDurationSec(null);
    setUploadDetectedSpec(null);
    setUploadRequestId(null);
    setShowOptionalUploadMeta(false);
  };

  const handleAudioFileSelect = async (file: File | null) => {
    setUploadAudioFile(file);
    setUploadDurationSec(null);
    setUploadDetectedSpec(null);
    setUploadExtractedTags(null);
    setUploadExtractedCoverUrl(null);
    if (!file) return;

    try {
      const sliceSize = Math.min(file.size, 48 * 1024 * 1024);
      const slice = file.slice(0, sliceSize);
      const buffer = await slice.arrayBuffer();
      const parsed = parseAudioFileBytes(new Uint8Array(buffer), file.name, file.type, file.size);
      const fallback = deriveFallbackTagsFromFilename(file.name);

      setUploadExtractedTags({
        ...parsed.tags,
        title: parsed.tags.title || fallback.title,
        artist: parsed.tags.artist || fallback.artist,
      });

      if (parsed.cover && parsed.cover.data.byteLength > 0) {
        const blob = new Blob([new Uint8Array(parsed.cover.data)], { type: parsed.cover.mimeType });
        setUploadExtractedCoverUrl(URL.createObjectURL(blob));
      }

      let resolvedDuration = parsed.durationSec ?? null;
      if (!resolvedDuration && typeof document !== 'undefined') {
        resolvedDuration = await new Promise<number | null>((resolve) => {
          const objectUrl = URL.createObjectURL(file);
          const probe = new Audio();
          const timer = window.setTimeout(() => {
            URL.revokeObjectURL(objectUrl);
            resolve(null);
          }, 1500);
          probe.preload = 'metadata';
          probe.onloadedmetadata = () => {
            window.clearTimeout(timer);
            const dur =
              Number.isFinite(probe.duration) && probe.duration > 0
                ? Math.max(1, Math.round(probe.duration))
                : null;
            URL.revokeObjectURL(objectUrl);
            resolve(dur);
          };
          probe.onerror = () => {
            window.clearTimeout(timer);
            URL.revokeObjectURL(objectUrl);
            resolve(null);
          };
          probe.src = objectUrl;
        });
      }

      setUploadDurationSec(resolvedDuration);
      const baseSpec = formatAudioSpec(
        {
          audioFormat: parsed.format,
          bitDepth: parsed.bitDepth,
          sampleRateHz: parsed.sampleRateHz,
          audioUrl: file.name,
        },
        true
      );
      setUploadDetectedSpec(
        resolvedDuration ? `${baseSpec} · ${formatDuration(resolvedDuration)}` : baseSpec
      );
    } catch {
      setUploadDetectedSpec(detectAudioFormat(file.name, file.type));
    }
  };

  const handleUploadLrcSelect = async (file: File | null) => {
    setUploadLrcFile(file);
    setUploadLrcStatus(null);
    if (!file) return;

    try {
      const rawText = await file.text();
      const normalized = normalizeLyricsText(rawText).trim();
      setUploadLyrics(normalized);
      const parsed = parseLyrics(normalized);
      setUploadLrcStatus(
        parsed.lines.length > 0
          ? `${parsed.isSynced ? 'Zeitsynchron' : 'Text'} · ${parsed.lines.length} Zeilen geladen`
          : 'Datei ist leer'
      );
    } catch {
      setUploadLrcStatus('Datei konnte nicht gelesen werden');
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadAudioFile && (!uploadTitle.trim() || !uploadArtist.trim())) {
      setBannerMessage({
        type: 'err',
        text: 'Bitte eine Audiodatei auswählen oder im optionalen Menü Titel und Interpret manuell eingeben.',
      });
      setShowOptionalUploadMeta(true);
      return;
    }
    setUploading(true);
    setBannerMessage(null);
    try {
      const fd = new FormData();
      if (uploadTitle.trim()) fd.append('title', uploadTitle.trim());
      if (uploadArtist.trim()) fd.append('artist', uploadArtist.trim());
      if (uploadAlbumId) fd.append('albumId', uploadAlbumId);
      if (uploadAlbumTitle.trim()) fd.append('albumTitle', uploadAlbumTitle.trim());
      if (uploadGenre.trim()) fd.append('genre', uploadGenre.trim());
      if (uploadMoods.trim()) fd.append('moods', uploadMoods.trim());
      if (uploadKey.trim()) fd.append('musicalKey', uploadKey.trim());
      if (uploadLyrics.trim()) fd.append('lyrics', uploadLyrics.trim());
      fd.append('synthStyle', uploadSynthStyle);
      fd.append('uploadedBy', currentActorId);
      if (uploadDurationSec && uploadDurationSec > 0) {
        fd.append('durationSec', String(uploadDurationSec));
      }
      if (uploadRequestId) {
        fd.append('requestId', uploadRequestId);
      }
      if (uploadAudioFile) {
        fd.append('audioFile', uploadAudioFile);
      }
      if (uploadLrcFile) {
        fd.append('lrcFile', uploadLrcFile);
      }

      const res = await api.uploadSong(fd);
      onDataUpdated(res.bootstrap);
      resetUploadForm();
      setShowUploadModal(false);
      setBannerMessage({
        type: 'ok',
        text: `Titel „${res.song.title}“ (${res.song.audioFormat ?? 'Audio'}) erfolgreich hochgeladen.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Upload fehlgeschlagen.',
      });
    } finally {
      setUploading(false);
    }
  };

  const openEditSong = (song: Song) => {
    setEditingSong(song);
    setEditTitle(song.title);
    setEditArtist(song.artist);
    setEditAlbumId(song.albumId);
    setEditGenre(song.genre);
    setEditKey(song.musicalKey);
    setEditMoods(song.moods.join(', '));
  };

  const handleSaveSongEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSong) return;
    try {
      const res = await api.updateSong(editingSong.id, {
        title: editTitle,
        artist: editArtist,
        albumId: editAlbumId,
        genre: editGenre.trim() || 'Offen',
        musicalKey: editKey.trim(),
        moods: editMoods
          .split(',')
          .map((m) => m.trim())
          .filter(Boolean),
        actorId: currentActorId,
      });
      onDataUpdated(res.bootstrap);
      setEditingSong(null);
      setBannerMessage({ type: 'ok', text: `Titel „${res.song.title}“ aktualisiert.` });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.',
      });
    }
  };

  // --- TAB 2: ALBUMS ---
  const [selectedAlbumId, setSelectedAlbumId] = useState<string>(data.albums[0]?.id ?? '');
  const [showAlbumForm, setShowAlbumForm] = useState(false);
  const [newAlbTitle, setNewAlbTitle] = useState('');
  const [newAlbArtist, setNewAlbArtist] = useState('');
  const [newAlbYear, setNewAlbYear] = useState('2026');
  const [newAlbGenre, setNewAlbGenre] = useState('Ambient');
  const [newAlbDesc, setNewAlbDesc] = useState('');
  const [newAlbCoverUrl, setNewAlbCoverUrl] = useState(STUDIO_COVERS[0].url);
  const [newAlbCoverFile, setNewAlbCoverFile] = useState<File | null>(null);

  const activeAlbum: Album | null =
    data.albums.find((a) => a.id === selectedAlbumId) ?? data.albums[0] ?? null;

  const activeAlbumSongs = useMemo(() => {
    if (!activeAlbum) return [];
    const albumSongs = data.songs.filter((s) => s.albumId === activeAlbum.id);
    const orderIdx = new Map(activeAlbum.trackOrder.map((id, idx) => [id, idx]));
    return albumSongs.sort(
      (a, b) => (orderIdx.get(a.id) ?? a.trackNumber) - (orderIdx.get(b.id) ?? b.trackNumber)
    );
  }, [activeAlbum, data.songs]);

  const handleCreateAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAlbTitle.trim() || !newAlbArtist.trim()) {
      setBannerMessage({ type: 'err', text: 'Bitte Albumtitel und Interpret angeben.' });
      return;
    }
    try {
      const fd = new FormData();
      fd.append('title', newAlbTitle.trim());
      fd.append('artist', newAlbArtist.trim());
      fd.append('releaseYear', newAlbYear);
      fd.append('genre', newAlbGenre);
      fd.append('description', newAlbDesc.trim());
      fd.append('coverUrl', newAlbCoverUrl);
      fd.append('actorId', currentActorId);
      if (newAlbCoverFile) fd.append('coverFile', newAlbCoverFile);

      const res = await api.createAlbum(fd);
      onDataUpdated(res.bootstrap);
      setSelectedAlbumId(res.album.id);
      setShowAlbumForm(false);
      setNewAlbTitle('');
      setNewAlbArtist('');
      setNewAlbDesc('');
      setNewAlbCoverFile(null);
      setBannerMessage({ type: 'ok', text: `Album „${res.album.title}“ angelegt.` });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Album konnte nicht angelegt werden.',
      });
    }
  };

  const handleMoveTrack = async (album: Album, songId: string, direction: -1 | 1) => {
    const ids = activeAlbumSongs.map((s) => s.id);
    const idx = ids.indexOf(songId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ids.length) return;
    const nextOrder = [...ids];
    [nextOrder[idx], nextOrder[swapIdx]] = [nextOrder[swapIdx], nextOrder[idx]];

    const res = await api.updateAlbum(album.id, {
      trackOrder: nextOrder,
      actorId: currentActorId,
    });
    onDataUpdated(res.bootstrap);
    setBannerMessage({ type: 'ok', text: `Titelreihenfolge für „${album.title}“ gespeichert.` });
  };

  // --- TAB 3: LYRICS EDITOR ---
  const [lyricsSongId, setLyricsSongId] = useState<string>(data.songs[0]?.id ?? '');
  const activeLyricsSong = data.songs.find((s) => s.id === lyricsSongId) ?? data.songs[0] ?? null;
  const [lyricsDraft, setLyricsDraft] = useState<string>(activeLyricsSong?.lyrics ?? '');
  const lyricsTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const selectLyricsSong = (song: Song) => {
    setLyricsSongId(song.id);
    setLyricsDraft(song.lyrics);
  };

  const handleInsertTimestamp = () => {
    const stamp = `${formatLrcTimestamp(currentTime)} `;
    const el = lyricsTextareaRef.current;
    if (!el) {
      setLyricsDraft((prev) => (prev ? `${prev}\n${stamp}` : stamp));
      return;
    }
    const start = el.selectionStart ?? lyricsDraft.length;
    const end = el.selectionEnd ?? lyricsDraft.length;
    const updated = lyricsDraft.slice(0, start) + stamp + lyricsDraft.slice(end);
    setLyricsDraft(updated);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + stamp.length, start + stamp.length);
    });
  };

  const handleSaveLyrics = async () => {
    if (!activeLyricsSong) return;
    try {
      const res = await api.updateSongLyrics(activeLyricsSong.id, lyricsDraft, currentActorId);
      onDataUpdated(res.bootstrap);
      setBannerMessage({ type: 'ok', text: `Lyrics für „${activeLyricsSong.title}“ gespeichert.` });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Lyrics konnten nicht gespeichert werden.',
      });
    }
  };

  const handleUploadLrcForActiveSong = async (file: File | null) => {
    if (!file || !activeLyricsSong) return;
    try {
      const text = normalizeLyricsText(await file.text()).trim();
      setLyricsDraft(text);
      const res = await api.uploadSongLyricsFile(activeLyricsSong.id, file);
      onDataUpdated(res.bootstrap);
      setBannerMessage({
        type: 'ok',
        text: `LRC-Datei „${file.name}“ für „${activeLyricsSong.title}“ hochgeladen.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'LRC-Datei konnte nicht hochgeladen werden.',
      });
    }
  };

  const parsedDraftPreview = useMemo(() => parseLyrics(lyricsDraft), [lyricsDraft]);

  // --- TAB 4: USERS ---
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [showNewUserForm, setShowNewUserForm] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('listener');
  const [newUserGenres, setNewUserGenres] = useState('Ambient, Indie');

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return data.users.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
  }, [data.users, userRoleFilter, userSearch]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserEmail.trim()) {
      setBannerMessage({ type: 'err', text: 'Name und E-Mail-Adresse sind erforderlich.' });
      return;
    }
    if (newUserPassword.length < 8) {
      setBannerMessage({ type: 'err', text: 'Bitte ein Initialpasswort mit mindestens 8 Zeichen festlegen.' });
      return;
    }
    try {
      const res = await api.createUser({
        name: newUserName.trim(),
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole,
        preferredGenres: newUserGenres
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean),
        actorId: currentActorId,
      });
      onDataUpdated(res.bootstrap);
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setShowNewUserForm(false);
      setBannerMessage({ type: 'ok', text: `Konto für ${res.user.name} erstellt.` });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Nutzer konnte nicht angelegt werden.',
      });
    }
  };

  const handleToggleUserRole = async (user: User) => {
    try {
      const nextRole: UserRole = user.role === 'admin' ? 'listener' : 'admin';
      const res = await api.updateUser(user.id, { role: nextRole, actorId: currentActorId });
      onDataUpdated(res.bootstrap);
      setBannerMessage({
        type: 'ok',
        text: `Rolle für ${user.name} auf ${nextRole === 'admin' ? 'Administrator' : 'Hörer'} geändert.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Rollenänderung nicht möglich.',
      });
    }
  };

  const handleToggleUserStatus = async (user: User) => {
    try {
      const nextStatus = user.status === 'active' ? 'suspended' : 'active';
      const res = await api.updateUser(user.id, { status: nextStatus, actorId: currentActorId });
      onDataUpdated(res.bootstrap);
      setBannerMessage({
        type: 'ok',
        text: `${user.name} wurde ${nextStatus === 'active' ? 'aktiviert' : 'deaktiviert'}.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Statusänderung nicht möglich.',
      });
    }
  };

  // --- TAB 5: SONG REQUESTS ---
  const [requestStatusFilter, setRequestStatusFilter] = useState<'all' | SongRequestStatus>('all');
  const [requestSearch, setRequestSearch] = useState('');

  const userById = useMemo(() => new Map(data.users.map((u) => [u.id, u])), [data.users]);
  const pendingRequestsCount = useMemo(
    () => countPendingSongRequests(data.songRequests),
    [data.songRequests]
  );

  const filteredRequests = useMemo(() => {
    const q = requestSearch.trim().toLowerCase();
    const sorted = sortSongRequests(data.songRequests);
    return sorted.filter((req) => {
      if (requestStatusFilter !== 'all' && req.status !== requestStatusFilter) return false;
      if (!q) return true;
      const requester = userById.get(req.requestedById)?.name.toLowerCase() ?? '';
      return (
        req.title.toLowerCase().includes(q) ||
        req.artist.toLowerCase().includes(q) ||
        req.genre.toLowerCase().includes(q) ||
        requester.includes(q)
      );
    });
  }, [data.songRequests, requestSearch, requestStatusFilter, userById]);

  const handleUpdateRequestStatus = async (
    reqItem: SongRequest,
    status: SongRequestStatus,
    adminNote?: string
  ) => {
    try {
      const res = await api.updateSongRequest(reqItem.id, {
        status,
        adminNote,
        actorId: currentActorId,
      });
      onDataUpdated(res.bootstrap);
      setBannerMessage({
        type: 'ok',
        text: `Anfrage „${reqItem.title}“ auf „${getSongRequestStatusLabel(status)}“ gesetzt.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Status konnte nicht aktualisiert werden.',
      });
    }
  };

  const openUploadFromRequest = (reqItem: SongRequest) => {
    resetUploadForm();
    setUploadTitle(reqItem.title);
    setUploadArtist(reqItem.artist);
    setUploadGenre(reqItem.genre && reqItem.genre !== 'Offen' ? reqItem.genre : '');
    setUploadRequestId(reqItem.id);
    setShowOptionalUploadMeta(true);
    setShowUploadModal(true);
  };

  // --- TAB 6: SYSTEM & UPDATES ---
  const [systemStatus, setSystemStatus] = useState<SystemStatusResponse | null>(null);
  const [systemLoading, setSystemLoading] = useState(false);
  const [githubRepoInput, setGithubRepoInput] = useState('');
  const [savingRepo, setSavingRepo] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateCheckResult, setUpdateCheckResult] = useState<SystemUpdateCheckResponse | null>(null);
  const [manualUpdateFile, setManualUpdateFile] = useState<File | null>(null);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [restartingNotice, setRestartingNotice] = useState<string | null>(null);

  const loadSystemStatus = async () => {
    setSystemLoading(true);
    try {
      const status = await api.fetchSystemStatus();
      setSystemStatus(status);
      setGithubRepoInput(status.githubRepo || '');
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Systemstatus konnte nicht geladen werden.',
      });
    } finally {
      setSystemLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'system' && !systemStatus && !systemLoading) {
      void loadSystemStatus();
    }
  }, [activeTab]);

  const waitForRestartAndReload = async (res: SystemUpdateApplyResponse) => {
    setBannerMessage({ type: 'ok', text: res.message });
    if (!res.restarting) {
      await loadSystemStatus();
      return;
    }

    setRestartingNotice(
      `Dienst startet mit Version ${res.targetVersion} neu. Verbindung wird automatisch wiederhergestellt...`
    );

    const startedAt = Date.now();
    await new Promise((r) => window.setTimeout(r, 1200));

    while (Date.now() - startedAt < 35000) {
      const health = await api.pingServerHealth();
      if (health?.ok) {
        window.location.reload();
        return;
      }
      await new Promise((r) => window.setTimeout(r, 1200));
    }

    setRestartingNotice(
      'Der Dienst benötigt etwas länger zum Starten. Bitte Seite in wenigen Sekunden neu laden.'
    );
  };

  const handleSaveGithubRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRepo(true);
    setBannerMessage(null);
    try {
      const updated = await api.saveSystemSettings({ githubRepo: githubRepoInput });
      setSystemStatus(updated);
      setUpdateCheckResult(null);
      setBannerMessage({
        type: 'ok',
        text: updated.githubRepo
          ? `GitHub-Repository „${updated.githubRepo}“ gespeichert.`
          : 'GitHub-Repository-Einstellung geleert.',
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Repository konnte nicht gespeichert werden.',
      });
    } finally {
      setSavingRepo(false);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setBannerMessage(null);
    try {
      const result = await api.checkSystemUpdates();
      setUpdateCheckResult(result);
      await loadSystemStatus();
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Update-Prüfung fehlgeschlagen.',
      });
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleInstallRelease = async (tagName: string) => {
    setApplyingUpdate(true);
    setBannerMessage(null);
    try {
      const res = await api.installGithubRelease(tagName);
      await waitForRestartAndReload(res);
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Update-Installation fehlgeschlagen.',
      });
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleUploadUpdateBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUpdateFile) return;
    setApplyingUpdate(true);
    setBannerMessage(null);
    try {
      const res = await api.uploadUpdateBundle(manualUpdateFile);
      setManualUpdateFile(null);
      await waitForRestartAndReload(res);
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Update-Paket konnte nicht installiert werden.',
      });
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleRollbackUpdate = async () => {
    setApplyingUpdate(true);
    setBannerMessage(null);
    try {
      const res = await api.rollbackSystemUpdate();
      await waitForRestartAndReload(res);
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Rollback fehlgeschlagen.',
      });
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleManualRestart = async () => {
    setApplyingUpdate(true);
    setBannerMessage(null);
    try {
      const res = await api.restartSystemService();
      await waitForRestartAndReload(res);
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Neustart fehlgeschlagen.',
      });
    } finally {
      setApplyingUpdate(false);
    }
  };

  const tabLabels: Record<AdminTab, string> = {
    songs: 'Titel & Upload',
    requests: 'Song-Anfragen',
    albums: 'Alben konfigurieren',
    lyrics: 'Lyrics-Editor',
    users: 'Nutzerverwaltung',
    system: 'System & Updates',
  };

  return (
    <div className="space-y-6 pt-4 sm:pt-6">
      {/* Admin Workspace Header + Breadcrumb */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[var(--md-outline)]">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[var(--md-on-surface-variant)]">
            Admin-Studio / {tabLabels[activeTab]}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--md-on-surface)]">
            {tabLabels[activeTab]}
          </h1>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {activeTab === 'songs' && (
            <button
              type="button"
              onClick={() => {
                resetUploadForm();
                setShowUploadModal(true);
              }}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4" />
              <span>Titel hochladen</span>
            </button>
          )}
          {activeTab === 'requests' && (
            <span className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)]">
              {pendingRequestsCount} offen · {data.songRequests.length} gesamt
            </span>
          )}
          {activeTab === 'albums' && (
            <button
              type="button"
              onClick={() => setShowAlbumForm((v) => !v)}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Neues Album</span>
            </button>
          )}
          {activeTab === 'lyrics' && activeLyricsSong && (
            <button
              type="button"
              onClick={handleSaveLyrics}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 whitespace-nowrap shrink-0"
            >
              <Save className="w-4 h-4" />
              <span>Lyrics speichern</span>
            </button>
          )}
          {activeTab === 'users' && (
            <button
              type="button"
              onClick={() => setShowNewUserForm((v) => !v)}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              <span>Nutzer anlegen</span>
            </button>
          )}
          {activeTab === 'system' && (
            <button
              type="button"
              onClick={() => void loadSystemStatus()}
              disabled={systemLoading || applyingUpdate}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-full bg-[var(--md-surface-container)] hover:bg-[var(--md-surface-container-high)] text-sm font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${systemLoading ? 'animate-spin' : ''}`} />
              <span>Status aktualisieren</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerMessage && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-2xl text-sm border ${
            bannerMessage.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/25 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{bannerMessage.text}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            aria-label="Meldung schließen"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full hover:bg-black/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Spotify-inspired Single-Column Workspace with Horizontal Section Tabs */}
      <div className="space-y-6">
        <nav
          aria-label="Admin Bereiche"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
        >
          {(
            [
              { id: 'songs', label: 'Titel & Upload', icon: Music2, count: data.songs.length },
              { id: 'requests', label: 'Anfragen', icon: Inbox, count: pendingRequestsCount },
              { id: 'albums', label: 'Alben', icon: Disc3, count: data.albums.length },
              { id: 'lyrics', label: 'Lyrics-Editor', icon: MessageSquareQuote },
              { id: 'users', label: 'Nutzer', icon: Users, count: data.users.length },
              { id: 'system', label: 'System & Updates', icon: DownloadCloud },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-full text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)]'
                    : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] hover:text-[var(--md-on-surface)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
                {'count' in item && typeof item.count === 'number' && (
                  <span className="font-mono-tabular text-xs opacity-75">{item.count}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Main Admin Content Area */}
        <div className="min-w-0 space-y-6">
          {/* TAB 1: SONGS TABLE */}
          {activeTab === 'songs' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <input
                  type="search"
                  value={songSearch}
                  onChange={(e) => setSongSearch(e.target.value)}
                  placeholder="Titel, Interpret oder Genre filtern..."
                  aria-label="Admin Titelliste filtern"
                  className="w-full sm:max-w-sm min-h-[44px] px-4 rounded-full bg-[var(--md-surface-container)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
                <span className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)]">
                  {filteredSongs.length} von {data.songs.length} Titeln
                </span>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--md-outline)] bg-[var(--md-surface-container-low)]">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[var(--md-outline)] bg-[var(--md-surface-container)] text-xs font-medium text-[var(--md-on-surface-variant)]">
                      <th className="py-3 pl-4 pr-2">Titel</th>
                      <th className="hidden md:table-cell py-3 px-2.5">Album</th>
                      <th className="hidden lg:table-cell py-3 px-2.5">Genre</th>
                      <th className="hidden sm:table-cell py-3 px-2.5">Format</th>
                      <th className="hidden sm:table-cell py-3 px-2 text-right">Dauer</th>
                      <th className="hidden lg:table-cell py-3 px-2 text-right">Plays</th>
                      <th className="py-3 pl-2 pr-4 text-right">Aktionen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--md-outline)]">
                    {filteredSongs.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-12 px-6 text-center text-sm text-[var(--md-on-surface-variant)]"
                        >
                          {data.songs.length === 0
                            ? 'Noch keine Titel vorhanden. Klicke oben rechts auf „Titel hochladen“, um Audio-Dateien inklusive automatischer Tag-Erkennung zu importieren.'
                            : 'Keine Titel im aktuellen Suchfilter gefunden.'}
                        </td>
                      </tr>
                    ) : (
                      filteredSongs.map((song) => {
                        const alb = albumById.get(song.albumId);
                        const activePlay = currentSongId === song.id && isPlaying;
                        const songFmt = song.audioFormat || detectAudioFormat(song.audioUrl);
                        const specDetail = formatAudioSpec(song, true);
                        const specTechOnly = specDetail.includes('·')
                          ? specDetail.split('·').slice(1).join('·').trim()
                          : '';
                        return (
                          <tr
                            key={song.id}
                            className="hover:bg-[var(--md-surface-container-high)]/60 transition-colors"
                          >
                            <td className="py-2.5 pl-4 pr-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <ArtworkCover
                                  src={song.coverUrl || alb?.coverUrl}
                                  alt={song.title}
                                  accentHue={alb?.accentHue}
                                  size="xs"
                                />
                                <div className="min-w-0">
                                  <p className="font-medium text-[var(--md-on-surface)] truncate max-w-[145px] sm:max-w-[200px]">
                                    {song.title}
                                  </p>
                                  <p className="text-xs text-[var(--md-on-surface-variant)] truncate max-w-[145px] sm:max-w-[200px]">
                                    {song.artist}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="hidden md:table-cell py-2.5 px-2.5 text-xs text-[var(--md-on-surface-variant)] whitespace-nowrap">
                              {alb?.title ?? (song.albumId === '' ? 'Single' : '—')}
                            </td>
                            <td className="hidden lg:table-cell py-2.5 px-2.5 text-xs text-[var(--md-on-surface)] whitespace-nowrap">
                              {song.genre}
                            </td>
                            <td className="hidden sm:table-cell py-2.5 px-2.5 font-mono-tabular whitespace-nowrap">
                              <div
                                className={`text-xs ${
                                  songFmt === 'FLAC'
                                    ? 'text-[var(--md-primary-text)] font-medium'
                                    : 'text-[var(--md-on-surface-variant)]'
                                }`}
                              >
                                {songFmt}
                              </div>
                              {specTechOnly && (
                                <div className="text-[11px] text-[var(--md-on-surface-variant)]">
                                  {specTechOnly}
                                </div>
                              )}
                            </td>
                            <td className="hidden sm:table-cell py-2.5 px-2 text-right font-mono-tabular text-xs text-[var(--md-on-surface-variant)]">
                              {formatDuration(song.durationSec)}
                            </td>
                          <td className="hidden lg:table-cell py-2.5 px-2 text-right font-mono-tabular text-xs text-[var(--md-on-surface)]">
                            {song.playCount}
                          </td>
                          <td className="py-2.5 pl-2 pr-3 text-right">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => onPlaySong(song, filteredSongs)}
                                aria-label={`Vorschau abspielen: ${song.title}`}
                                className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg transition-colors ${
                                  activePlay
                                    ? 'bg-[var(--md-primary)] text-white'
                                    : 'text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]'
                                }`}
                              >
                                <Play className="w-4 h-4 fill-current" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditSong(song)}
                                aria-label={`Titel bearbeiten: ${song.title}`}
                                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab('lyrics');
                                  selectLyricsSong(song);
                                }}
                                aria-label={`Lyrics bearbeiten: ${song.title}`}
                                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
                              >
                                <MessageSquareQuote className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const next = await api.deleteSong(song.id, currentActorId);
                                  onDataUpdated(next);
                                  setBannerMessage({ type: 'ok', text: `Titel „${song.title}“ gelöscht.` });
                                }}
                                aria-label={`Titel löschen: ${song.title}`}
                                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-[var(--md-on-surface-variant)] hover:bg-red-500/10 hover:text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: SONG REQUESTS OVERVIEW */}
          {activeTab === 'requests' && (
            <div className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <input
                  type="search"
                  value={requestSearch}
                  onChange={(e) => setRequestSearch(e.target.value)}
                  placeholder="Titel, Interpret, Genre oder Nutzer suchen..."
                  aria-label="Song-Anfragen filtern"
                  className="w-full md:max-w-sm min-h-[44px] px-4 rounded-full bg-[var(--md-surface-container)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />

                <div className="flex items-center gap-1 p-1 bg-[var(--md-surface-container)] rounded-full overflow-x-auto no-scrollbar self-start">
                  {(
                    [
                      { id: 'all', label: 'Alle' },
                      { id: 'pending', label: 'Ausstehend' },
                      { id: 'approved', label: 'Freigegeben' },
                      { id: 'uploaded', label: 'Hochgeladen' },
                      { id: 'rejected', label: 'Abgelehnt' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setRequestStatusFilter(f.id)}
                      className={`min-h-[36px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        requestStatusFilter === f.id
                          ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)] shadow-sm'
                          : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredRequests.length === 0 ? (
                <div className="py-12 px-6 text-center rounded-lg border border-[var(--md-outline)] bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
                  Keine passenden Song-Anfragen gefunden.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[var(--md-outline)] bg-[var(--md-surface-container-low)]">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[var(--md-outline)] bg-[var(--md-surface-container)] text-xs font-medium text-[var(--md-on-surface-variant)]">
                        <th className="py-3 px-4">Gewünschter Titel</th>
                        <th className="hidden md:table-cell py-3 px-3">Angefragt von</th>
                        <th className="hidden sm:table-cell py-3 px-3">Status</th>
                        <th className="py-3 px-4 text-right">Aktionen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--md-outline)]">
                      {filteredRequests.map((reqItem) => {
                        const requester = userById.get(reqItem.requestedById);
                        const StatusIcon =
                          reqItem.status === 'pending'
                            ? Clock3
                            : reqItem.status === 'rejected'
                              ? XCircle
                              : CheckCircle2;
                        const statusColorClass =
                          reqItem.status === 'rejected'
                            ? 'text-red-500 dark:text-red-400'
                            : reqItem.status === 'uploaded'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-[var(--md-primary-text)]';
                        const formattedDate = new Date(reqItem.createdAt).toLocaleDateString('de-DE', {
                          day: '2-digit',
                          month: '2-digit',
                          year: '2-digit',
                        });

                        return (
                          <tr
                            key={reqItem.id}
                            className="hover:bg-[var(--md-surface-container-low)]/60 transition-colors"
                          >
                            <td className="py-3 px-4 max-w-[300px]">
                              <p className="font-medium text-[var(--md-on-surface)]">
                                {reqItem.title}
                              </p>
                              <p className="text-xs text-[var(--md-on-surface-variant)]">
                                {reqItem.artist}
                                {reqItem.albumHint ? ` · ${reqItem.albumHint}` : ''}
                              </p>
                              {reqItem.note && (
                                <p className="text-xs text-[var(--md-on-surface-variant)] mt-1 opacity-85 line-clamp-2">
                                  „{reqItem.note}“
                                </p>
                              )}
                              {reqItem.referenceUrl && (
                                <a
                                  href={reqItem.referenceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-[var(--md-primary-text)] hover:underline mt-1"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Referenz öffnen</span>
                                </a>
                              )}
                            </td>
                            <td className="hidden md:table-cell py-3 px-3 text-xs text-[var(--md-on-surface-variant)] whitespace-nowrap">
                              <p className="font-medium text-[var(--md-on-surface)]">
                                {requester?.name ?? 'Unbekannt'}
                              </p>
                              <p className="font-mono-tabular mt-0.5">
                                {reqItem.genre || '—'} · {formattedDate}
                              </p>
                            </td>
                            <td className="hidden sm:table-cell py-3 px-3 text-xs whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--md-on-surface)]">
                                <StatusIcon className={`w-3.5 h-3.5 shrink-0 ${statusColorClass}`} />
                                <span>{getSongRequestStatusLabel(reqItem.status)}</span>
                              </span>
                              {reqItem.adminNote && (
                                <p className="text-[11px] text-[var(--md-on-surface-variant)] mt-0.5 max-w-[160px] truncate">
                                  {reqItem.adminNote}
                                </p>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {reqItem.status !== 'uploaded' && (
                                  <button
                                    type="button"
                                    onClick={() => openUploadFromRequest(reqItem)}
                                    aria-label={`Direkt hochladen: ${reqItem.title}`}
                                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[var(--md-primary)] text-white text-xs font-medium hover:opacity-92"
                                  >
                                    <Upload className="w-3.5 h-3.5" />
                                    <span>Hochladen</span>
                                  </button>
                                )}
                                {reqItem.status === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateRequestStatus(
                                        reqItem,
                                        'approved',
                                        'Für Katalog-Upload vorgemerkt'
                                      )
                                    }
                                    title="Anfrage freigeben"
                                    aria-label={`Anfrage freigeben: ${reqItem.title}`}
                                    className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] text-[var(--md-primary-text)]"
                                  >
                                    <Check className="w-4 h-4" />
                                  </button>
                                )}
                                {reqItem.status !== 'rejected' && reqItem.status !== 'uploaded' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateRequestStatus(
                                        reqItem,
                                        'rejected',
                                        'Aktuell nicht im lizenzierten Bestand'
                                      )
                                    }
                                    title="Anfrage ablehnen"
                                    aria-label={`Anfrage ablehnen: ${reqItem.title}`}
                                    className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg bg-[var(--md-surface-container-low)] hover:bg-red-500/10 hover:text-red-500 text-[var(--md-on-surface-variant)]"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const next = await api.deleteSongRequest(
                                      reqItem.id,
                                      currentActorId
                                    );
                                    onDataUpdated(next);
                                    setBannerMessage({
                                      type: 'ok',
                                      text: `Anfrage „${reqItem.title}“ gelöscht.`,
                                    });
                                  }}
                                  title="Anfrage löschen"
                                  aria-label={`Anfrage löschen: ${reqItem.title}`}
                                  className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[var(--md-on-surface-variant)] hover:bg-red-500/10 hover:text-red-500"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ALBUMS CONFIG */}
          {activeTab === 'albums' && (
            <div className="space-y-6">
              {showAlbumForm && (
                <form
                  onSubmit={handleCreateAlbum}
                  className="p-6 rounded-2xl border border-[var(--md-outline)] bg-[var(--md-surface-container-low)] space-y-4"
                >
                  <h2 className="font-display text-base font-semibold text-[var(--md-on-surface)]">
                    Neues Album konfigurieren
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="space-y-1">
                      <label htmlFor="alb-title" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Albumtitel
                      </label>
                      <input
                        id="alb-title"
                        type="text"
                        value={newAlbTitle}
                        onChange={(e) => setNewAlbTitle(e.target.value)}
                        placeholder="z. B. Spätwerk"
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="alb-artist" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Interpret
                      </label>
                      <input
                        id="alb-artist"
                        type="text"
                        value={newAlbArtist}
                        onChange={(e) => setNewAlbArtist(e.target.value)}
                        placeholder="Künstlername"
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="alb-genre" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Genre
                      </label>
                      <input
                        id="alb-genre"
                        type="text"
                        value={newAlbGenre}
                        onChange={(e) => setNewAlbGenre(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="alb-year" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Erscheinungsjahr
                      </label>
                      <input
                        id="alb-year"
                        type="number"
                        value={newAlbYear}
                        onChange={(e) => setNewAlbYear(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm font-mono-tabular"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label htmlFor="alb-cover-preset" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Studio-Cover auswählen
                      </label>
                      <select
                        id="alb-cover-preset"
                        value={newAlbCoverUrl}
                        onChange={(e) => setNewAlbCoverUrl(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      >
                        {STUDIO_COVERS.map((c) => (
                          <option key={c.url} value={c.url}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="alb-cover-file" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Oder eigenes Cover hochladen (optional)
                      </label>
                      <input
                        id="alb-cover-file"
                        type="file"
                        accept="image/*"
                        onChange={(e) => setNewAlbCoverFile(e.target.files?.[0] ?? null)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="alb-desc" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                      Beschreibung
                    </label>
                    <input
                      id="alb-desc"
                      type="text"
                      value={newAlbDesc}
                      onChange={(e) => setNewAlbDesc(e.target.value)}
                      placeholder="Kurze redaktionelle Einordnung zum Album"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                    />
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      className="min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium"
                    >
                      Album anlegen
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAlbumForm(false)}
                      className="min-h-[44px] px-4 rounded-full text-sm text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
                    >
                      Abbrechen
                    </button>
                  </div>
                </form>
              )}

              {data.albums.length === 0 ? (
                <div className="py-12 px-6 text-center rounded-2xl border border-[var(--md-outline)] bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
                  Noch keine Alben vorhanden. Alben entstehen automatisch beim Upload anhand von Audio-Tags oder lassen sich hier manuell anlegen.
                </div>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr] gap-6 items-start">
                  {/* Album Selector List */}
                  <div className="rounded-2xl border border-[var(--md-outline)] divide-y divide-[var(--md-outline)] overflow-hidden">
                    {data.albums.map((alb) => {
                      const count = data.songs.filter((s) => s.albumId === alb.id).length;
                      const active = activeAlbum?.id === alb.id;
                      return (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => setSelectedAlbumId(alb.id)}
                          className={`w-full flex items-center gap-3 p-3 text-left transition-colors ${
                            active
                              ? 'bg-[var(--md-primary-container)]/70'
                              : 'bg-[var(--md-surface)] hover:bg-[var(--md-surface-container-low)]'
                          }`}
                        >
                          <ArtworkCover src={alb.coverUrl} alt={alb.title} accentHue={alb.accentHue} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-sm text-[var(--md-on-surface)] truncate">
                              {alb.title}
                            </p>
                            <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                              {alb.artist} · {count} Titel
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected Album Detail & Track Order Configuration */}
                  {activeAlbum && (
                    <div className="rounded-2xl border border-[var(--md-outline)] p-6 space-y-5 bg-[var(--md-surface)]">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                          <ArtworkCover
                            src={activeAlbum.coverUrl}
                            alt={activeAlbum.title}
                            accentHue={activeAlbum.accentHue}
                            size="md"
                          />
                          <div className="min-w-0">
                            <h2 className="font-display text-xl font-bold text-[var(--md-on-surface)] truncate">
                              {activeAlbum.title}
                            </h2>
                            <p className="text-sm text-[var(--md-on-surface-variant)]">
                              {activeAlbum.artist} · {activeAlbum.genre} · {activeAlbum.releaseYear}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const next = await api.deleteAlbum(activeAlbum.id, currentActorId);
                            onDataUpdated(next);
                            setSelectedAlbumId(next.albums[0]?.id ?? '');
                            setBannerMessage({
                              type: 'ok',
                              text: `Album „${activeAlbum.title}“ entfernt.`,
                            });
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 self-start sm:self-auto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Album löschen</span>
                        </button>
                      </div>

                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-[var(--md-on-surface-variant)]">
                        Titelfolge konfigurieren ({activeAlbumSongs.length} Titel)
                      </h3>
                      {activeAlbumSongs.length === 0 ? (
                        <p className="text-sm text-[var(--md-on-surface-variant)] py-6 text-center rounded-xl bg-[var(--md-surface-container-low)]">
                          Noch keine Titel in diesem Album. Weise im Reiter „Titel & Upload“ Songs diesem Album zu.
                        </p>
                      ) : (
                        <div className="divide-y divide-[var(--md-outline)] border border-[var(--md-outline)] rounded-xl">
                          {activeAlbumSongs.map((song, idx) => (
                            <div
                              key={song.id}
                              className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="font-mono-tabular text-xs text-[var(--md-on-surface-variant)] w-5">
                                  {(idx + 1).toString().padStart(2, '0')}
                                </span>
                                <span className="font-medium text-[var(--md-on-surface)] truncate">
                                  {song.title}
                                </span>
                                <span className="text-xs text-[var(--md-on-surface-variant)] truncate hidden sm:inline">
                                  {song.artist}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveTrack(activeAlbum, song.id, -1)}
                                  aria-label={`Nach oben verschieben: ${song.title}`}
                                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)] disabled:opacity-30"
                                >
                                  <ArrowUp className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === activeAlbumSongs.length - 1}
                                  onClick={() => handleMoveTrack(activeAlbum, song.id, 1)}
                                  aria-label={`Nach unten verschieben: ${song.title}`}
                                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)] disabled:opacity-30"
                                >
                                  <ArrowDown className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: LYRICS EDITOR */}
          {activeTab === 'lyrics' && (
            data.songs.length === 0 ? (
              <div className="py-12 px-6 text-center rounded-2xl border border-[var(--md-outline)] bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
                Lade zuerst einen Titel hoch, um Songtexte per .lrc-Datei zu importieren oder manuell zu bearbeiten.
              </div>
            ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[280px_1fr] gap-6 items-start">
              <div className="rounded-2xl border border-[var(--md-outline)] divide-y divide-[var(--md-outline)] max-h-[560px] overflow-y-auto">
                {data.songs.map((song) => {
                  const active = activeLyricsSong?.id === song.id;
                  return (
                    <button
                      key={song.id}
                      type="button"
                      onClick={() => selectLyricsSong(song)}
                      className={`w-full px-4 py-3 text-left transition-colors ${
                        active
                          ? 'bg-[var(--md-primary-container)]/75'
                          : 'bg-[var(--md-surface)] hover:bg-[var(--md-surface-container-low)]'
                      }`}
                    >
                      <p className="text-sm font-medium text-[var(--md-on-surface)] truncate">
                        {song.title}
                      </p>
                      <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                        {song.artist} · {song.lyrics.trim() ? 'Lyrics vorhanden' : 'Leer'}
                      </p>
                    </button>
                  );
                })}
              </div>

              {activeLyricsSong && (
                <div className="rounded-2xl border border-[var(--md-outline)] p-6 space-y-5 bg-[var(--md-surface)]">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-[var(--md-on-surface)]">
                        {activeLyricsSong.title}
                      </h2>
                      <p className="text-xs text-[var(--md-on-surface-variant)]">
                        {activeLyricsSong.artist} · .lrc-Upload oder optionale manuelle Bearbeitung
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="lyrics-editor-lrc-upload"
                        className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-[var(--md-primary-container)] text-xs font-medium text-[var(--md-primary-text)] cursor-pointer hover:opacity-90"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>.lrc hochladen</span>
                      </label>
                      <input
                        id="lyrics-editor-lrc-upload"
                        type="file"
                        accept=".lrc,.txt,text/plain"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          e.target.value = '';
                          void handleUploadLrcForActiveSong(file);
                        }}
                        className="sr-only"
                      />
                      <button
                        type="button"
                        onClick={() => onPlaySong(activeLyricsSong)}
                        className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-[var(--md-surface-container)] text-xs font-medium text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-high)]"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>
                          {currentSongId === activeLyricsSong.id && isPlaying
                            ? `Läuft (${formatDuration(currentTime)})`
                            : 'Vorschau abspielen'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleInsertTimestamp}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-[var(--md-surface-container-high)] text-xs font-medium text-[var(--md-on-surface)] hover:opacity-90"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Zeitstempel {formatLrcTimestamp(currentTime)}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="space-y-1.5">
                      <label htmlFor="lyrics-editor-textarea" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Songtext manuell bearbeiten (optional)
                      </label>
                      <textarea
                        id="lyrics-editor-textarea"
                        ref={lyricsTextareaRef}
                        rows={13}
                        value={lyricsDraft}
                        onChange={(e) => setLyricsDraft(e.target.value)}
                        placeholder="[00:01.50]Erste Zeile des Songtexts oder .lrc-Datei oben hochladen..."
                        className="w-full p-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] font-mono-tabular text-xs leading-relaxed text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Geparste Vorschau ({parsedDraftPreview.isSynced ? 'Zeitsynchron' : 'Statisch'})
                      </p>
                      <div className="h-[290px] overflow-y-auto p-4 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-2">
                        {parsedDraftPreview.lines.length === 0 ? (
                          <p className="text-xs text-[var(--md-on-surface-variant)]">
                            Noch keine Textzeilen eingegeben.
                          </p>
                        ) : (
                          parsedDraftPreview.lines.map((line, i) => (
                            <p key={i} className="text-sm text-[var(--md-on-surface)]">
                              {line.timeSec !== null && (
                                <span className="font-mono-tabular text-xs text-[var(--md-primary-text)] mr-2.5">
                                  {formatDuration(line.timeSec)}
                                </span>
                              )}
                              <span>{line.text}</span>
                            </p>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
            )
          )}

          {/* TAB 4: USERS MANAGEMENT */}
          {activeTab === 'users' && (
            <div className="space-y-4">
              {showNewUserForm && (
                <form
                  onSubmit={handleCreateUser}
                  className="p-6 rounded-2xl border border-[var(--md-outline)] bg-[var(--md-surface-container-low)] space-y-4"
                >
                  <h2 className="font-display text-base font-semibold text-[var(--md-on-surface)]">
                    Neues Nutzerkonto anlegen
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                    <div className="space-y-1">
                      <label htmlFor="new-user-name" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Name
                      </label>
                      <input
                        id="new-user-name"
                        type="text"
                        required
                        value={newUserName}
                        onChange={(e) => setNewUserName(e.target.value)}
                        placeholder="Benutzername"
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="new-user-email" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        E-Mail
                      </label>
                      <input
                        id="new-user-email"
                        type="email"
                        required
                        value={newUserEmail}
                        onChange={(e) => setNewUserEmail(e.target.value)}
                        placeholder="name@pizzaschleppa.local"
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="new-user-password" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Initialpasswort (min. 8)
                      </label>
                      <input
                        id="new-user-password"
                        type="password"
                        required
                        minLength={8}
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                        placeholder="••••••••"
                        autoComplete="new-password"
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="new-user-role" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Rolle
                      </label>
                      <select
                        id="new-user-role"
                        value={newUserRole}
                        onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      >
                        <option value="listener">Hörer</option>
                        <option value="admin">Administrator</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="new-user-genres" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Start-Genres
                      </label>
                      <input
                        id="new-user-genres"
                        type="text"
                        value={newUserGenres}
                        onChange={(e) => setNewUserGenres(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      className="min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium"
                    >
                      Konto anlegen
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewUserForm(false)}
                      className="min-h-[44px] px-4 rounded-full text-sm text-[var(--md-on-surface-variant)]"
                    >
                      Abbrechen
                    </button>
                  </div>
                </form>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Nutzername oder E-Mail suchen..."
                  aria-label="Nutzer suchen"
                  className="w-full sm:max-w-sm min-h-[44px] px-4 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                />

                <div className="flex items-center gap-1 p-1 bg-[var(--md-surface-container-low)] rounded-full self-start">
                  {(
                    [
                      { id: 'all', label: 'Alle' },
                      { id: 'admin', label: 'Admins' },
                      { id: 'listener', label: 'Hörer' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setUserRoleFilter(f.id)}
                      className={`min-h-[36px] px-4 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        userRoleFilter === f.id
                          ? 'bg-[var(--md-surface)] text-[var(--md-on-surface)] shadow-sm'
                          : 'text-[var(--md-on-surface-variant)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-[var(--md-outline)] bg-[var(--md-surface)]">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[var(--md-outline)] bg-[var(--md-surface-container-low)] text-xs font-medium text-[var(--md-on-surface-variant)]">
                      <th className="py-3 px-4">Nutzer</th>
                      <th className="py-3 px-3">Rolle</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Geschmacksprofil</th>
                      <th className="py-3 px-3 text-right">Favoriten</th>
                      <th className="py-3 px-3 text-right">Plays</th>
                      <th className="py-3 px-4 text-right">Verwaltung</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--md-outline)]">
                    {filteredUsers.map((user) => {
                      const taste = computeTasteProfile(user, data.songs, data.collections);
                      const isSelf = user.id === currentActorId;
                      return (
                        <tr
                          key={user.id}
                          className="hover:bg-[var(--md-surface-container-low)]/60 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <p className="font-medium text-[var(--md-on-surface)]">
                              {user.name}
                              {isSelf ? ' (Aktiv)' : ''}
                            </p>
                            <p className="text-xs text-[var(--md-on-surface-variant)]">{user.email}</p>
                          </td>
                          <td className="py-3 px-3 text-xs whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--md-on-surface)]">
                              {user.role === 'admin' && (
                                <Shield className="w-3.5 h-3.5 text-[var(--md-primary-text)]" />
                              )}
                              {user.role === 'admin' ? 'Administrator' : 'Hörer'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-xs whitespace-nowrap">
                            <span
                              className={
                                user.status === 'active'
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : 'text-red-600 dark:text-red-400 font-medium'
                              }
                            >
                              {user.status === 'active' ? 'Aktiv' : 'Deaktiviert'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-xs text-[var(--md-on-surface-variant)]">
                            {taste.topGenres.slice(0, 2).map((g) => g.genre).join(' · ') || '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular text-xs">
                            {taste.favoriteCount}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular text-xs">
                            {taste.totalPlays}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleUserRole(user)}
                                className="min-h-[36px] px-3 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] text-xs font-medium"
                              >
                                {user.role === 'admin' ? 'Zu Hörer' : 'Zu Admin'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleUserStatus(user)}
                                className="min-h-[36px] px-3 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] text-xs font-medium"
                              >
                                {user.status === 'active' ? 'Sperren' : 'Aktivieren'}
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const next = await api.deleteUser(user.id, currentActorId);
                                    onDataUpdated(next);
                                    setBannerMessage({ type: 'ok', text: `${user.name} entfernt.` });
                                  }}
                                  aria-label={`Nutzer löschen: ${user.name}`}
                                  className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[var(--md-on-surface-variant)] hover:bg-red-500/10 hover:text-red-600"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 6: SYSTEM & IN-CONTAINER UPDATES */}
          {activeTab === 'system' && (
            <div className="space-y-6">
              {restartingNotice && (
                <div className="p-4 rounded-2xl bg-[var(--md-primary-container)] text-[var(--md-primary-text)] flex flex-wrap items-center justify-between gap-3 border border-[var(--md-primary)]/30">
                  <div className="flex items-center gap-3 text-sm font-medium">
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                    <span>{restartingNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="min-h-[36px] px-4 rounded-full bg-[var(--md-primary)] text-white text-xs font-medium"
                  >
                    Jetzt neu laden
                  </button>
                </div>
              )}

              {systemStatus?.updateState.status === 'rolled_back' && systemStatus.updateState.errorMessage && (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-800 dark:text-amber-300">
                  <p className="font-semibold">Automatischer Rollback ausgeführt</p>
                  <p className="text-xs mt-1">{systemStatus.updateState.errorMessage}</p>
                </div>
              )}

              {/* Version & Runtime Summary */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-1">
                  <p className="text-xs text-[var(--md-on-surface-variant)]">Aktive Version</p>
                  <p className="font-display text-xl font-bold font-mono-tabular text-[var(--md-on-surface)]">
                    v{systemStatus?.version ?? '—'}
                  </p>
                  <p className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)] truncate">
                    Commit {systemStatus?.commit ?? '—'}
                    {systemStatus?.isHotUpdated ? ' · In-Container-Update' : ' · Container-Build'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-1">
                  <p className="text-xs text-[var(--md-on-surface-variant)]">Laufzeit &amp; Neustart</p>
                  <p className="font-display text-xl font-bold text-[var(--md-on-surface)]">
                    {systemStatus?.managedRestart ? 'Integrierter Supervisor' : 'Standard-Prozess'}
                  </p>
                  <p className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)]">
                    Node {systemStatus?.nodeVersion ?? '—'} · Laufzeit{' '}
                    {systemStatus ? formatDuration(systemStatus.uptimeSec) : '—'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs text-[var(--md-on-surface-variant)]">Sicherung &amp; Dienststeuerung</p>
                    <p className="text-xs text-[var(--md-on-surface)] mt-1">
                      {systemStatus?.backupAvailable
                        ? 'Vorherige Version als Rollback-Sicherung verfügbar.'
                        : 'Noch kein Rollback-Backup angelegt.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {systemStatus?.backupAvailable && (
                      <button
                        type="button"
                        onClick={handleRollbackUpdate}
                        disabled={applyingUpdate}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full bg-[var(--md-surface-container-high)] hover:bg-[var(--md-surface-container)] text-xs font-medium disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Rollback</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleManualRestart}
                      disabled={applyingUpdate}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full bg-[var(--md-surface-container-high)] hover:bg-[var(--md-surface-container)] text-xs font-medium disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Dienst neu starten</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Option 1: GitHub Releases Self-Update */}
              <section className="p-5 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[var(--md-on-surface)]">
                      Direkt-Update über GitHub Releases
                    </h2>
                    <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                      Lädt das geprüfte App-Bundle (.tar.gz + SHA-256) direkt in den laufenden Container, ohne das Docker-Image neu pullen zu müssen.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCheckUpdates}
                    disabled={checkingUpdates || applyingUpdate || !systemStatus?.githubRepo}
                    className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-full bg-[var(--md-primary)] text-white text-xs sm:text-sm font-medium hover:opacity-92 disabled:opacity-50"
                  >
                    <DownloadCloud className={`w-4 h-4 ${checkingUpdates ? 'animate-pulse' : ''}`} />
                    <span>{checkingUpdates ? 'Suche läuft...' : 'Nach Updates suchen'}</span>
                  </button>
                </div>

                <form onSubmit={handleSaveGithubRepo} className="flex flex-col sm:flex-row gap-2.5">
                  <div className="flex-1">
                    <label htmlFor="sys-github-repo" className="sr-only">
                      GitHub-Repository
                    </label>
                    <input
                      id="sys-github-repo"
                      type="text"
                      value={githubRepoInput}
                      onChange={(e) => setGithubRepoInput(e.target.value)}
                      disabled={Boolean(systemStatus?.githubRepoLocked)}
                      placeholder="besitzer/repository (z. B. nutzer/pizzaschleppa-music)"
                      className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm font-mono-tabular disabled:opacity-65"
                    />
                  </div>
                  {!systemStatus?.githubRepoLocked && (
                    <button
                      type="submit"
                      disabled={savingRepo}
                      className="min-h-[42px] px-4 rounded-xl bg-[var(--md-surface-container-high)] hover:bg-[var(--md-surface-container)] text-xs sm:text-sm font-medium disabled:opacity-50"
                    >
                      {savingRepo ? 'Speichert...' : 'Repository speichern'}
                    </button>
                  )}
                </form>

                {systemStatus?.githubRepoLocked && (
                  <p className="text-[11px] text-[var(--md-on-surface-variant)]">
                    Durch Container-Umgebungsvariable <code>UPDATE_GITHUB_REPO</code> vorgegeben.
                  </p>
                )}

                {updateCheckResult && (
                  <div className="space-y-3 pt-2 border-t border-[var(--md-outline)]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--md-on-surface)]">
                        {updateCheckResult.hasUpdate && updateCheckResult.latestInstallable
                          ? `Neue Version verfügbar: v${updateCheckResult.latestInstallable.version}`
                          : `Installierte Version v${updateCheckResult.currentVersion} ist aktuell.`}
                      </span>
                      <span className="font-mono-tabular text-[var(--md-on-surface-variant)]">
                        Geprüft: {new Date(updateCheckResult.checkedAt).toLocaleString('de-DE')}
                      </span>
                    </div>

                    {updateCheckResult.releases.length === 0 ? (
                      <p className="text-xs text-[var(--md-on-surface-variant)]">
                        Keine veröffentlichten GitHub Releases in diesem Repository gefunden. Sobald ein Commit auf den Haupt-Branch gepusht oder ein Versions-Tag erstellt wurde, erscheint hier das installierbare Release. Alternativ kannst du unten ein Update-Paket (.tar.gz) manuell hochladen.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {updateCheckResult.releases.slice(0, 5).map((rel) => {
                          const safeHref = rel.htmlUrl.startsWith('https://') ? rel.htmlUrl : '';
                          return (
                            <div
                              key={rel.tagName}
                              className="p-3.5 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-display font-semibold text-sm text-[var(--md-on-surface)]">
                                    {rel.name || rel.tagName}
                                  </span>
                                  <span className="text-xs font-mono-tabular text-[var(--md-on-surface-variant)]">
                                    {rel.version !== rel.tagName.replace(/^v/i, '')
                                      ? `v${rel.version} (${rel.tagName})`
                                      : rel.tagName}
                                  </span>
                                  {rel.prerelease && (
                                    <span className="text-[11px] text-[var(--md-on-surface-variant)]">
                                      · Vorabversion
                                    </span>
                                  )}
                                  {rel.isCurrent && (
                                    <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                      Installiert
                                    </span>
                                  )}
                                  {!rel.isCurrent && rel.isNewer && (
                                    <span className="text-[11px] font-medium text-[var(--md-primary-text)]">
                                      Neu
                                    </span>
                                  )}
                                  {rel.hasChecksumAsset && (
                                    <span className="text-[11px] text-[var(--md-on-surface-variant)]">
                                      · SHA-256 verifiziert
                                    </span>
                                  )}
                                </div>
                                {rel.publishedAt && (
                                  <p className="text-[11px] text-[var(--md-on-surface-variant)]">
                                    Veröffentlicht am {new Date(rel.publishedAt).toLocaleDateString('de-DE')}
                                    {rel.bundleSizeBytes
                                      ? ` · ${(rel.bundleSizeBytes / 1024).toFixed(0)} KB Update-Paket`
                                      : ''}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {safeHref && (
                                  <a
                                    href={safeHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] text-xs"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Notes</span>
                                  </a>
                                )}
                                {rel.hasBundleAsset ? (
                                  <button
                                    type="button"
                                    disabled={applyingUpdate || rel.isCurrent}
                                    onClick={() => void handleInstallRelease(rel.tagName)}
                                    className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-[var(--md-primary)] text-white text-xs font-medium disabled:opacity-45"
                                  >
                                    <PackageCheck className="w-3.5 h-3.5" />
                                    <span>{rel.isCurrent ? 'Aktiv' : 'Installieren'}</span>
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-[var(--md-on-surface-variant)]">
                                    Kein Bundle-Asset
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Option 2: Manual Update Bundle Upload */}
              <section className="p-5 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-[var(--md-on-surface)]">
                    Update-Paket manuell hochladen (.tar.gz)
                  </h2>
                  <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                    Für Offline-Umgebungen oder eigene Builds: lade ein mit <code>npm run build:update-bundle</code> oder über GitHub Releases erzeugtes <code>.tar.gz</code>-Archiv direkt hoch.
                  </p>
                </div>

                <form onSubmit={handleUploadUpdateBundle} className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                  <label
                    htmlFor="sys-update-file"
                    className="flex-1 flex items-center gap-2.5 min-h-[46px] px-4 rounded-xl bg-[var(--md-surface)] border border-dashed border-[var(--md-outline)] text-xs cursor-pointer hover:bg-[var(--md-surface-container)]"
                  >
                    <Upload className="w-4 h-4 shrink-0 text-[var(--md-primary-text)]" />
                    <span className="truncate">
                      {manualUpdateFile ? manualUpdateFile.name : 'Update-Archiv (.tar.gz) auswählen...'}
                    </span>
                  </label>
                  <input
                    id="sys-update-file"
                    type="file"
                    accept=".tar.gz,.tgz,application/gzip,application/x-gzip"
                    onChange={(e) => setManualUpdateFile(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                  <button
                    type="submit"
                    disabled={!manualUpdateFile || applyingUpdate}
                    className="min-h-[46px] px-5 rounded-full bg-[var(--md-on-surface)] text-[var(--md-canvas)] text-xs sm:text-sm font-medium disabled:opacity-45 whitespace-nowrap"
                  >
                    {applyingUpdate ? 'Installiere...' : 'Paket installieren & neu starten'}
                  </button>
                </form>
              </section>

              {/* Update History */}
              {systemStatus && systemStatus.updateState.history.length > 0 && (
                <section className="p-5 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-3">
                  <h2 className="font-display text-base font-semibold text-[var(--md-on-surface)]">
                    Update-Verlauf
                  </h2>
                  <div className="divide-y divide-[var(--md-outline)] text-xs">
                    {systemStatus.updateState.history.slice(0, 8).map((item, idx) => (
                      <div key={`${item.timestamp}-${idx}`} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <p className="font-medium text-[var(--md-on-surface)]">
                            {item.action === 'rollback' ? 'Rollback' : 'Update'}: v{item.fromVersion} → v{item.toVersion}
                          </p>
                          <p className="text-[var(--md-on-surface-variant)]">{item.source}</p>
                        </div>
                        <span className="font-mono-tabular text-[var(--md-on-surface-variant)]">
                          {new Date(item.timestamp).toLocaleString('de-DE')}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Song Upload Modal */}
      {showUploadModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="upload-song-title"
        >
          <form
            onSubmit={handleUploadSubmit}
            className="w-full max-w-2xl glass-panel rounded-3xl p-6 space-y-5 shadow-2xl border border-[var(--md-outline)] max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 id="upload-song-title" className="font-display text-lg font-semibold text-[var(--md-on-surface)]">
                  Neuen Titel hochladen
                </h2>
                <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                  Titel, Interpret, Album, Genre, Cover und Songtext werden automatisch aus Datei-Tags oder .lrc übernommen.
                </p>
                {uploadRequestId && (
                  <p className="text-xs text-[var(--md-primary-text)] mt-0.5">
                    Erfüllt eine Nutzer-Anfrage und markiert sie nach dem Upload als hochgeladen.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowUploadModal(false);
                  resetUploadForm();
                }}
                aria-label="Upload-Fenster schließen"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-[var(--md-surface-container)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Primary File Drop / Selection: Audio + Optional .lrc */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="up-audio-file" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                  Audiodatei (FLAC, MP3, WAV, OGG, Opus, M4A — max. 150 MB)
                </label>
                <label
                  htmlFor="up-audio-file"
                  className="flex items-center gap-2.5 min-h-[52px] px-4 rounded-xl bg-[var(--md-surface-container-low)] border border-dashed border-[var(--md-outline)] text-xs cursor-pointer hover:bg-[var(--md-surface-container)]"
                >
                  <FileAudio className="w-4 h-4 shrink-0 text-[var(--md-primary-text)]" />
                  <span className="truncate">
                    {uploadAudioFile ? uploadAudioFile.name : 'Audiodatei auswählen...'}
                  </span>
                </label>
                <input
                  id="up-audio-file"
                  type="file"
                  accept="audio/*,.flac,.mp3,.wav,.ogg,.opus,.m4a,.aac,audio/flac,audio/x-flac"
                  onChange={(e) => {
                    void handleAudioFileSelect(e.target.files?.[0] ?? null);
                  }}
                  className="sr-only"
                />
                {uploadDetectedSpec && (
                  <p className="text-[11px] font-mono-tabular text-[var(--md-primary-text)]">
                    Format: {uploadDetectedSpec}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="up-lrc-file" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                  Songtext-Datei (.lrc / .txt, optional)
                </label>
                <label
                  htmlFor="up-lrc-file"
                  className="flex items-center gap-2.5 min-h-[52px] px-4 rounded-xl bg-[var(--md-surface-container-low)] border border-dashed border-[var(--md-outline)] text-xs cursor-pointer hover:bg-[var(--md-surface-container)]"
                >
                  <FileText className="w-4 h-4 shrink-0 text-[var(--md-primary-text)]" />
                  <span className="truncate">
                    {uploadLrcFile ? uploadLrcFile.name : '.lrc-Datei hochladen (optional)...'}
                  </span>
                </label>
                <input
                  id="up-lrc-file"
                  type="file"
                  accept=".lrc,.txt,text/plain"
                  onChange={(e) => {
                    void handleUploadLrcSelect(e.target.files?.[0] ?? null);
                  }}
                  className="sr-only"
                />
                {uploadLrcStatus && (
                  <p className="text-[11px] font-mono-tabular text-[var(--md-primary-text)]">
                    Lyrics: {uploadLrcStatus}
                  </p>
                )}
              </div>
            </div>

            {/* Live Tag Preview Box */}
            {uploadExtractedTags && (
              <div className="p-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] flex items-start gap-3.5 text-xs">
                {uploadExtractedCoverUrl && (
                  <img
                    src={uploadExtractedCoverUrl}
                    alt="Erkanntes Cover"
                    className="w-14 h-14 rounded-lg object-cover shrink-0 border border-[var(--md-outline)]"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="font-medium text-[var(--md-on-surface)]">
                    Aus Datei-Tags erkannt (werden automatisch verwendet):
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[var(--md-on-surface-variant)]">
                    <span className="truncate">Titel: <strong className="text-[var(--md-on-surface)]">{uploadExtractedTags.title}</strong></span>
                    <span className="truncate">Interpret: <strong className="text-[var(--md-on-surface)]">{uploadExtractedTags.artist}</strong></span>
                    {uploadExtractedTags.album && (
                      <span className="truncate">Album: <strong className="text-[var(--md-on-surface)]">{uploadExtractedTags.album}</strong></span>
                    )}
                    {uploadExtractedTags.genre && (
                      <span className="truncate">Genre: <strong className="text-[var(--md-on-surface)]">{uploadExtractedTags.genre}</strong></span>
                    )}
                    {uploadExtractedTags.musicalKey && (
                      <span>Tonart: <strong className="text-[var(--md-on-surface)]">{uploadExtractedTags.musicalKey}</strong></span>
                    )}
                    {uploadExtractedCoverUrl && (
                      <span>Cover: <strong className="text-[var(--md-on-surface)]">Eingebettet erkannt</strong></span>
                    )}
                    {uploadExtractedTags.lyrics && !uploadLrcFile && (
                      <span>
                        Songtext:{' '}
                        <strong className="text-[var(--md-on-surface)]">
                          {parseLyrics(uploadExtractedTags.lyrics).isSynced
                            ? 'Zeitsynchron (eingebettet)'
                            : 'Eingebettet erkannt'}
                        </strong>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Collapsible Optional Manual Metadata Menu */}
            <div className="rounded-2xl border border-[var(--md-outline)] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowOptionalUploadMeta((v) => !v)}
                aria-expanded={showOptionalUploadMeta}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] text-left transition-colors"
              >
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--md-on-surface)]">
                  <SlidersHorizontal className="w-4 h-4 text-[var(--md-primary-text)]" />
                  <span>Optionale Metadaten &amp; manuelle Bearbeitung</span>
                </span>
                {showOptionalUploadMeta ? (
                  <ChevronUp className="w-4 h-4 text-[var(--md-on-surface-variant)]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[var(--md-on-surface-variant)]" />
                )}
              </button>

              {showOptionalUploadMeta && (
                <div className="p-4 space-y-4 border-t border-[var(--md-outline)] bg-[var(--md-surface)]">
                  <p className="text-xs text-[var(--md-on-surface-variant)]">
                    Alle Felder sind optional und überschreiben bei Bedarf die aus der Audiodatei gelesenen Tags.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label htmlFor="up-title" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Titelname (optional)
                      </label>
                      <input
                        id="up-title"
                        type="text"
                        value={uploadTitle}
                        onChange={(e) => setUploadTitle(e.target.value)}
                        placeholder={uploadExtractedTags?.title || 'Wird aus Tag / Dateiname gelesen'}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="up-artist" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Interpret (optional)
                      </label>
                      <input
                        id="up-artist"
                        type="text"
                        value={uploadArtist}
                        onChange={(e) => setUploadArtist(e.target.value)}
                        placeholder={uploadExtractedTags?.artist || 'Wird aus Tag gelesen'}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="up-album" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Vorhandenes Album (optional)
                      </label>
                      <select
                        id="up-album"
                        value={uploadAlbumId}
                        onChange={(e) => setUploadAlbumId(e.target.value)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                      >
                        <option value="">Automatisch aus Tag / Single</option>
                        <option value="__none__">Als Single ohne Album speichern</option>
                        {data.albums.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.title} ({a.artist})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="up-album-title" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Oder neuer Albumname (optional)
                      </label>
                      <input
                        id="up-album-title"
                        type="text"
                        value={uploadAlbumTitle}
                        onChange={(e) => setUploadAlbumTitle(e.target.value)}
                        placeholder={uploadExtractedTags?.album || 'z. B. EP-Titel'}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="up-genre" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Genre (optional)
                      </label>
                      <input
                        id="up-genre"
                        type="text"
                        value={uploadGenre}
                        onChange={(e) => setUploadGenre(e.target.value)}
                        placeholder={uploadExtractedTags?.genre || 'Wird aus Tag gelesen'}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="up-moods" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Stimmungen (optional, kommagetrennt)
                      </label>
                      <input
                        id="up-moods"
                        type="text"
                        value={uploadMoods}
                        onChange={(e) => setUploadMoods(e.target.value)}
                        placeholder="z. B. Ruhig, Fokus"
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="up-key" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Tonart (optional)
                      </label>
                      <input
                        id="up-key"
                        type="text"
                        value={uploadKey}
                        onChange={(e) => setUploadKey(e.target.value)}
                        placeholder={uploadExtractedTags?.musicalKey || '—'}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    {!uploadAudioFile && (
                      <div className="space-y-1">
                        <label htmlFor="up-synth-style" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                          Klangprofil (falls ohne Audiodatei)
                        </label>
                        <select
                          id="up-synth-style"
                          value={uploadSynthStyle}
                          onChange={(e) =>
                            setUploadSynthStyle(e.target.value as 'ambient' | 'electronic' | 'acoustic' | 'indie')
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                        >
                          <option value="indie">Indie Warm Keys</option>
                          <option value="ambient">Ambient Pad</option>
                          <option value="electronic">Electronic Pulse</option>
                          <option value="acoustic">Acoustic Pluck</option>
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="up-lyrics" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                      Songtext manuell bearbeiten (optional, LRC-Format unterstützt)
                    </label>
                    <textarea
                      id="up-lyrics"
                      rows={4}
                      value={uploadLyrics}
                      onChange={(e) => {
                        setUploadLyrics(e.target.value);
                        if (uploadLrcFile) setUploadLrcFile(null);
                      }}
                      placeholder="[00:02.00]Erste Strophe..."
                      className="w-full p-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] font-mono-tabular text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowUploadModal(false);
                  resetUploadForm();
                }}
                className="min-h-[44px] px-4 rounded-full text-sm text-[var(--md-on-surface-variant)]"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium disabled:opacity-50"
              >
                {uploading ? 'Lädt hoch...' : 'Veröffentlichen'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Song Modal */}
      {editingSong && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-song-title"
        >
          <form
            onSubmit={handleSaveSongEdit}
            className="w-full max-w-lg glass-panel rounded-3xl p-6 space-y-4 shadow-2xl border border-[var(--md-outline)]"
          >
            <div className="flex items-center justify-between">
              <h2 id="edit-song-title" className="font-display text-lg font-semibold">
                Titel bearbeiten
              </h2>
              <button
                type="button"
                onClick={() => setEditingSong(null)}
                aria-label="Bearbeiten schließen"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-[var(--md-surface-container)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="ed-title" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                  Titel
                </label>
                <input
                  id="ed-title"
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ed-artist" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                  Interpret
                </label>
                <input
                  id="ed-artist"
                  type="text"
                  value={editArtist}
                  onChange={(e) => setEditArtist(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ed-album" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                  Album
                </label>
                <select
                  id="ed-album"
                  value={editAlbumId}
                  onChange={(e) => setEditAlbumId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                >
                  <option value="">Single (kein Album)</option>
                  {data.albums.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="ed-genre" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                  Genre
                </label>
                <input
                  id="ed-genre"
                  type="text"
                  value={editGenre}
                  onChange={(e) => setEditGenre(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ed-key" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                  Tonart
                </label>
                <input
                  id="ed-key"
                  type="text"
                  value={editKey}
                  onChange={(e) => setEditKey(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="ed-moods" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                Stimmungen
              </label>
              <input
                id="ed-moods"
                type="text"
                value={editMoods}
                onChange={(e) => setEditMoods(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingSong(null)}
                className="min-h-[44px] px-4 rounded-full text-sm text-[var(--md-on-surface-variant)]"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium"
              >
                Änderungen speichern
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
