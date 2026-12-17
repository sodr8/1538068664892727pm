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
  FolderUp,
  Globe,
  HardDrive,
  Inbox,
  Layers,
  Loader2,
  Lock,
  MessageSquareQuote,
  Music2,
  PackageCheck,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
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
  MusicLibrary,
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
import { decodeLyricsBytes, normalizeLyricsText, parseLyrics } from '../utils/lyrics';
import {
  countPendingSongRequests,
  getSongRequestStatusLabel,
  sortSongRequests,
} from '../utils/songRequests';
import {
  buildDumpAudioCandidate,
  buildDumpDuplicateSignature,
  buildDumpLrcCandidate,
  findMatchingExistingSong,
  isSupportedAudioFile,
  isSupportedLyricsFile,
  matchDumpFiles,
} from '../utils/dumpUpload';
import * as api from '../api/client';
import { ArtworkCover } from './ArtworkCover';

type AdminTab = 'songs' | 'libraries' | 'requests' | 'albums' | 'lyrics' | 'users' | 'system';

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

const MB_FORMATTER = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function formatTransferBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${MB_FORMATTER.format(bytes / (1024 * 1024))} MB`;
}

type DumpItemStatus = 'queued' | 'uploading' | 'done' | 'skipped' | 'error' | 'cancelled';

interface DumpQueueItem {
  id: string;
  audioFile: File;
  lrcFile: File | null;
  artist: string;
  title: string;
  album?: string;
  musicalKey?: string;
  durationSec?: number;
  format: string;
  specLabel: string;
  hasEmbeddedLyrics: boolean;
  matchReason: 'stem' | 'artist-title' | 'tags' | 'title' | 'none';
  status: DumpItemStatus;
  phase: 'uploading' | 'processing';
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  error?: string;
  skippedReason?: string;
  existingSongId?: string;
}

async function collectFilesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const items = dt.items ? Array.from(dt.items) : [];
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter((entry): entry is FileSystemEntry => entry !== null);

  if (entries.length === 0) {
    return Array.from(dt.files ?? []);
  }

  const collected: File[] = [];
  const walkEntry = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      await new Promise<void>((resolve) => {
        (entry as FileSystemFileEntry).file(
          (file) => {
            collected.push(file);
            resolve();
          },
          () => resolve()
        );
      });
      return;
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      await new Promise<void>((resolve) => {
        const readNext = () => {
          reader.readEntries(
            async (batch) => {
              if (!batch || batch.length === 0) {
                resolve();
                return;
              }
              for (const child of batch) {
                await walkEntry(child);
              }
              readNext();
            },
            () => resolve()
          );
        };
        readNext();
      });
    }
  };

  for (const entry of entries) {
    await walkEntry(entry);
  }
  return collected.length > 0 ? collected : Array.from(dt.files ?? []);
}

async function probeAudioDurationQuick(file: File): Promise<number | undefined> {
  if (typeof Audio === 'undefined') return undefined;
  return new Promise<number | undefined>((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const probe = new Audio();
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
      resolve(undefined);
    }, 1200);
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur =
        Number.isFinite(probe.duration) && probe.duration > 0
          ? Math.max(1, Math.round(probe.duration))
          : undefined;
      URL.revokeObjectURL(objectUrl);
      resolve(dur);
    };
    probe.onerror = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      resolve(undefined);
    };
    probe.src = objectUrl;
  });
}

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
  const musicLibraries = useMemo(() => data.musicLibraries ?? [], [data.musicLibraries]);
  const libraryById = useMemo(
    () => new Map(musicLibraries.map((lib) => [lib.id, lib])),
    [musicLibraries]
  );

  // --- TAB 1: SONGS & UPLOAD ---
  const [songSearch, setSongSearch] = useState('');
  const [songLibraryFilter, setSongLibraryFilter] = useState<string>('all');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showOptionalUploadMeta, setShowOptionalUploadMeta] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadArtist, setUploadArtist] = useState('');
  const [uploadAlbumId, setUploadAlbumId] = useState('');
  const [uploadAlbumTitle, setUploadAlbumTitle] = useState('');
  const [uploadKey, setUploadKey] = useState('');
  const [uploadLibraryIds, setUploadLibraryIds] = useState<string[]>([]);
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
  const [uploadProgress, setUploadProgress] = useState<api.UploadProgress | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  // --- TAB 1B: DUMP UPLOAD (BATCH DRAG & DROP) ---
  const [showDumpModal, setShowDumpModal] = useState(false);
  const [dumpDraggingOver, setDumpDraggingOver] = useState(false);
  const [songsTabDragActive, setSongsTabDragActive] = useState(false);
  const [dumpPreparing, setDumpPreparing] = useState(false);
  const [dumpUploading, setDumpUploading] = useState(false);
  const [dumpItems, setDumpItems] = useState<DumpQueueItem[]>([]);
  const [dumpUnmatchedLrcs, setDumpUnmatchedLrcs] = useState<string[]>([]);
  const [dumpLibraryIds, setDumpLibraryIds] = useState<string[]>([]);
  const [dumpErrorNotice, setDumpErrorNotice] = useState<string | null>(null);
  const dumpAbortRef = useRef<AbortController | null>(null);
  const dumpCancelRequestedRef = useRef(false);
  const dumpRunningRef = useRef(false);
  const dumpLibraryIdsRef = useRef<string[]>([]);
  dumpLibraryIdsRef.current = dumpLibraryIds;

  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editAlbumId, setEditAlbumId] = useState('');
  const [editKey, setEditKey] = useState('');
  const [editLibraryIds, setEditLibraryIds] = useState<string[]>([]);

  useEffect(() => {
    return () => {
      if (uploadExtractedCoverUrl) {
        URL.revokeObjectURL(uploadExtractedCoverUrl);
      }
    };
  }, [uploadExtractedCoverUrl]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
      dumpCancelRequestedRef.current = true;
      dumpAbortRef.current?.abort();
    };
  }, []);

  const filteredSongs = useMemo(() => {
    const q = songSearch.trim().toLowerCase();
    return data.songs.filter((s) => {
      const assignedIds = s.libraryIds ?? [];
      if (songLibraryFilter === '__default__' && assignedIds.length > 0) return false;
      if (
        songLibraryFilter !== 'all' &&
        songLibraryFilter !== '__default__' &&
        !assignedIds.includes(songLibraryFilter)
      ) {
        return false;
      }
      if (!q) return true;
      const albTitle = albumById.get(s.albumId)?.title.toLowerCase() ?? '';
      return (
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        albTitle.includes(q) ||
        (s.audioFormat || '').toLowerCase().includes(q)
      );
    });
  }, [albumById, data.songs, songLibraryFilter, songSearch]);

  const resetUploadForm = () => {
    setUploadTitle('');
    setUploadArtist('');
    setUploadAlbumId('');
    setUploadAlbumTitle('');
    setUploadKey('');
    setUploadLibraryIds([]);
    setUploadLyrics('');
    setUploadAudioFile(null);
    setUploadLrcFile(null);
    setUploadLrcStatus(null);
    setUploadExtractedTags(null);
    setUploadExtractedCoverUrl(null);
    setUploadDurationSec(null);
    setUploadDetectedSpec(null);
    setUploadRequestId(null);
    setUploadProgress(null);
    setShowOptionalUploadMeta(false);
  };

  const cancelOrCloseUploadModal = () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
    setUploading(false);
    setShowUploadModal(false);
    resetUploadForm();
  };

  const dumpStats = useMemo(() => {
    const totalCount = dumpItems.length;
    const doneCount = dumpItems.filter((item) => item.status === 'done').length;
    const skippedCount = dumpItems.filter((item) => item.status === 'skipped').length;
    const errorCount = dumpItems.filter((item) => item.status === 'error').length;
    const cancelledCount = dumpItems.filter((item) => item.status === 'cancelled').length;
    const queuedCount = dumpItems.filter((item) => item.status === 'queued').length;
    const uploadTargetItems = dumpItems.filter((item) => item.status !== 'skipped');
    const uploadTargetCount = uploadTargetItems.length;
    const activeIndex = dumpItems.findIndex((item) => item.status === 'uploading');
    const activeItem = activeIndex >= 0 ? dumpItems[activeIndex] : null;
    const activeUploadIndex = uploadTargetItems.findIndex((item) => item.status === 'uploading');
    const totalBatchBytes = uploadTargetItems.reduce((sum, item) => sum + item.totalBytes, 0);
    const loadedBatchBytes = uploadTargetItems.reduce((sum, item) => {
      if (item.status === 'done') return sum + item.totalBytes;
      if (item.status === 'uploading') return sum + Math.min(item.totalBytes, item.loadedBytes);
      return sum;
    }, 0);
    const overallPercent =
      totalBatchBytes > 0
        ? Math.min(100, Math.round((loadedBatchBytes / totalBatchBytes) * 100))
        : totalCount > 0 && doneCount + skippedCount === totalCount
          ? 100
          : 0;
    return {
      totalCount,
      uploadTargetCount,
      doneCount,
      skippedCount,
      errorCount,
      cancelledCount,
      queuedCount,
      activeIndex,
      activeUploadIndex,
      activeItem,
      totalBatchBytes,
      loadedBatchBytes,
      overallPercent,
    };
  }, [dumpItems]);

  const runDumpBatch = async (itemsToRun: DumpQueueItem[]) => {
    const queuedItems = itemsToRun.filter((item) => item.status === 'queued');
    if (dumpRunningRef.current || queuedItems.length === 0) return;
    dumpRunningRef.current = true;
    dumpCancelRequestedRef.current = false;
    setDumpUploading(true);
    setBannerMessage(null);

    const skippedInBatch = itemsToRun.filter((item) => item.status === 'skipped').length;
    let successCount = 0;
    let failCount = 0;

    try {
      for (const queuedItem of queuedItems) {
        if (dumpCancelRequestedRef.current) {
          setDumpItems((prev) =>
            prev.map((it) => (it.status === 'queued' ? { ...it, status: 'cancelled' } : it))
          );
          break;
        }

        const controller = new AbortController();
        dumpAbortRef.current = controller;

        setDumpItems((prev) =>
          prev.map((it) =>
            it.id === queuedItem.id
              ? {
                  ...it,
                  status: 'uploading',
                  phase: 'uploading',
                  loadedBytes: 0,
                  percent: 0,
                  error: undefined,
                }
              : it
          )
        );

        try {
          const fd = new FormData();
          fd.append('title', queuedItem.title);
          fd.append('artist', queuedItem.artist);
          if (queuedItem.album) fd.append('albumTitle', queuedItem.album);
          if (queuedItem.musicalKey) fd.append('musicalKey', queuedItem.musicalKey);
          if (dumpLibraryIdsRef.current.length > 0) {
            fd.append('libraryIds', JSON.stringify(dumpLibraryIdsRef.current));
          }
          fd.append('uploadedBy', currentActorId);
          if (queuedItem.durationSec && queuedItem.durationSec > 0) {
            fd.append('durationSec', String(queuedItem.durationSec));
          }
          fd.append('audioFile', queuedItem.audioFile);
          if (queuedItem.lrcFile) {
            fd.append('lrcFile', queuedItem.lrcFile);
          }

          const res = await api.uploadSong(fd, {
            signal: controller.signal,
            onProgress: (progress) => {
              setDumpItems((prev) =>
                prev.map((it) =>
                  it.id === queuedItem.id
                    ? {
                        ...it,
                        phase: progress.phase,
                        loadedBytes:
                          progress.totalBytes > 0 ? progress.loadedBytes : it.loadedBytes,
                        totalBytes:
                          progress.totalBytes > 0 ? progress.totalBytes : it.totalBytes,
                        percent: progress.percent,
                      }
                    : it
                )
              );
            },
          });

          onDataUpdated(res.bootstrap);
          successCount += 1;
          setDumpItems((prev) =>
            prev.map((it) =>
              it.id === queuedItem.id
                ? {
                    ...it,
                    status: 'done',
                    phase: 'processing',
                    loadedBytes: it.totalBytes,
                    percent: 100,
                  }
                : it
            )
          );
        } catch (err) {
          if (err instanceof api.UploadCancelledError || controller.signal.aborted || dumpCancelRequestedRef.current) {
            setDumpItems((prev) =>
              prev.map((it) =>
                it.id === queuedItem.id || it.status === 'queued'
                  ? { ...it, status: 'cancelled' }
                  : it
              )
            );
            break;
          }
          failCount += 1;
          setDumpItems((prev) =>
            prev.map((it) =>
              it.id === queuedItem.id
                ? {
                    ...it,
                    status: 'error',
                    error: err instanceof Error ? err.message : 'Upload fehlgeschlagen.',
                  }
                : it
            )
          );
        } finally {
          if (dumpAbortRef.current === controller) {
            dumpAbortRef.current = null;
          }
        }
      }

      if ((successCount > 0 || skippedInBatch > 0) && !dumpCancelRequestedRef.current) {
        const skippedSuffix =
          skippedInBatch > 0 ? ` (${skippedInBatch} bereits vorhandene ignoriert)` : '';
        setBannerMessage({
          type: failCount > 0 ? 'err' : 'ok',
          text:
            failCount > 0
              ? `Dump-Upload: ${successCount} Titel hinzugefügt, ${failCount} fehlgeschlagen${skippedSuffix}.`
              : `Dump-Upload abgeschlossen: ${successCount} Titel automatisch hinzugefügt${skippedSuffix}.`,
        });
      }
    } finally {
      dumpAbortRef.current = null;
      dumpRunningRef.current = false;
      setDumpUploading(false);
    }
  };

  const handleDumpFilesIncoming = async (rawFiles: File[]) => {
    if (dumpRunningRef.current || dumpPreparing) return;

    const audioFiles = rawFiles.filter((f) => isSupportedAudioFile(f));
    const lrcFiles = rawFiles.filter((f) => !isSupportedAudioFile(f) && isSupportedLyricsFile(f));

    setShowDumpModal(true);

    if (audioFiles.length === 0) {
      setDumpErrorNotice(
        lrcFiles.length > 0
          ? 'Nur .lrc-Dateien erkannt. Bitte ziehe Audiodateien (.flac, .mp3, .wav, .ogg, .opus, .m4a) zusammen mit den passenden .lrc-Dateien hinein.'
          : 'Keine unterstützten Audiodateien gefunden (.flac, .mp3, .wav, .ogg, .opus, .m4a).'
      );
      return;
    }

    setDumpErrorNotice(null);
    setDumpPreparing(true);
    setDumpUnmatchedLrcs([]);

    try {
      const audioCandidates = await Promise.all(
        audioFiles.map(async (file, idx) => {
          const id = `dump-a-${Date.now()}-${idx}`;
          try {
            const probeSlice = file.slice(0, Math.min(file.size, 48 * 1024 * 1024));
            const bytes = new Uint8Array(await probeSlice.arrayBuffer());
            const parsed = parseAudioFileBytes(bytes, file.name, file.type, file.size);
            const durationSec = parsed.durationSec || (await probeAudioDurationQuick(file));
            return buildDumpAudioCandidate(id, file, {
              format: parsed.format,
              sampleRateHz: parsed.sampleRateHz,
              bitDepth: parsed.bitDepth,
              durationSec,
              tags: parsed.tags,
              hasCover: Boolean(parsed.cover),
            });
          } catch {
            const durationSec = await probeAudioDurationQuick(file);
            return buildDumpAudioCandidate(id, file, { durationSec });
          }
        })
      );

      const lrcCandidates = await Promise.all(
        lrcFiles.map(async (file, idx) => {
          const text = await file
            .arrayBuffer()
            .then((buf) => decodeLyricsBytes(new Uint8Array(buf)))
            .catch(() => '');
          return buildDumpLrcCandidate(`dump-l-${Date.now()}-${idx}`, file, text);
        })
      );

      const { matchedPairs, unmatchedLrcs } = matchDumpFiles(audioCandidates, lrcCandidates);

      const batchSeenSignatures = new Set<string>();
      const newQueue: DumpQueueItem[] = matchedPairs.map((pair) => {
        const totalBytes = pair.audio.file.size + (pair.lrc?.file.size ?? 0);
        const existingMatch = findMatchingExistingSong(
          {
            artist: pair.resolvedArtist,
            title: pair.resolvedTitle,
            durationSec: pair.audio.durationSec,
          },
          data.songs
        );
        const batchSig = buildDumpDuplicateSignature(pair.resolvedArtist, pair.resolvedTitle);
        const isDuplicateInBatch = Boolean(batchSig && batchSeenSignatures.has(batchSig));
        if (!existingMatch && batchSig && !isDuplicateInBatch) {
          batchSeenSignatures.add(batchSig);
        }

        const isSkipped = Boolean(existingMatch || isDuplicateInBatch);
        return {
          id: pair.audio.id,
          audioFile: pair.audio.file,
          lrcFile: pair.lrc?.file ?? null,
          artist: pair.resolvedArtist,
          title: pair.resolvedTitle,
          album: pair.resolvedAlbum,
          musicalKey: pair.audio.musicalKey,
          durationSec: pair.audio.durationSec,
          format: pair.audio.format,
          specLabel: pair.audio.specLabel,
          hasEmbeddedLyrics: pair.audio.hasEmbeddedLyrics,
          matchReason: pair.matchReason,
          status: isSkipped ? 'skipped' : 'queued',
          phase: 'uploading',
          loadedBytes: 0,
          totalBytes,
          percent: isSkipped ? 100 : 0,
          skippedReason: existingMatch
            ? 'Bereits vorhanden'
            : isDuplicateInBatch
              ? 'Doppelt im Batch'
              : undefined,
          existingSongId: existingMatch?.id,
        };
      });

      setDumpItems(newQueue);
      setDumpUnmatchedLrcs(unmatchedLrcs.map((l) => l.file.name));
      setDumpPreparing(false);

      const hasQueued = newQueue.some((item) => item.status === 'queued');
      if (hasQueued) {
        void runDumpBatch(newQueue);
      } else if (newQueue.length > 0) {
        setBannerMessage({
          type: 'ok',
          text: `Dump-Upload: Alle ${newQueue.length} Titel sind bereits vorhanden und wurden ignoriert.`,
        });
      }
    } catch (err) {
      setDumpPreparing(false);
      setDumpErrorNotice(
        err instanceof Error ? err.message : 'Dateien konnten nicht analysiert werden.'
      );
    }
  };

  const retryFailedDumpItems = () => {
    if (dumpRunningRef.current) return;
    const nextQueue = dumpItems.map((item) =>
      item.status === 'error' || item.status === 'cancelled'
        ? {
            ...item,
            status: 'queued' as const,
            phase: 'uploading' as const,
            loadedBytes: 0,
            percent: 0,
            error: undefined,
          }
        : item
    );
    setDumpItems(nextQueue);
    void runDumpBatch(nextQueue);
  };

  const forceUploadSkippedDumpItem = (itemId: string) => {
    if (dumpRunningRef.current || dumpPreparing) return;
    const nextQueue = dumpItems.map((item) =>
      item.id === itemId && item.status === 'skipped'
        ? {
            ...item,
            status: 'queued' as const,
            phase: 'uploading' as const,
            loadedBytes: 0,
            percent: 0,
            skippedReason: undefined,
            existingSongId: undefined,
          }
        : item
    );
    setDumpItems(nextQueue);
    void runDumpBatch(nextQueue);
  };

  const cancelOrCloseDumpModal = () => {
    if (dumpRunningRef.current) {
      dumpCancelRequestedRef.current = true;
      dumpAbortRef.current?.abort();
      return;
    }
    setShowDumpModal(false);
    setDumpDraggingOver(false);
    setDumpErrorNotice(null);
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
      const rawText = decodeLyricsBytes(new Uint8Array(await file.arrayBuffer()));
      const normalized = normalizeLyricsText(rawText).trim();
      setUploadLyrics(normalized);
      const parsed = parseLyrics(normalized);
      setUploadLrcStatus(
        parsed.lines.length > 0
          ? `${parsed.isEnhanced ? 'Zeitsynchron (A2 Wort-Sync)' : parsed.isSynced ? 'Zeitsynchron' : 'Text'} · ${parsed.lines.length} Zeilen geladen`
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
    const estimatedTotalBytes = (uploadAudioFile?.size ?? 0) + (uploadLrcFile?.size ?? 0);
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setUploading(true);
    setUploadProgress({
      phase: 'uploading',
      loadedBytes: 0,
      totalBytes: estimatedTotalBytes,
      percent: 0,
    });
    setBannerMessage(null);
    try {
      const fd = new FormData();
      if (uploadTitle.trim()) fd.append('title', uploadTitle.trim());
      if (uploadArtist.trim()) fd.append('artist', uploadArtist.trim());
      if (uploadAlbumId) fd.append('albumId', uploadAlbumId);
      if (uploadAlbumTitle.trim()) fd.append('albumTitle', uploadAlbumTitle.trim());
      if (uploadKey.trim()) fd.append('musicalKey', uploadKey.trim());
      if (uploadLibraryIds.length > 0) {
        fd.append('libraryIds', JSON.stringify(uploadLibraryIds));
      }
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

      const res = await api.uploadSong(fd, {
        signal: controller.signal,
        onProgress: (progress) => {
          setUploadProgress(
            progress.totalBytes > 0
              ? progress
              : {
                  ...progress,
                  totalBytes: estimatedTotalBytes,
                }
          );
        },
      });
      onDataUpdated(res.bootstrap);
      resetUploadForm();
      setShowUploadModal(false);
      setBannerMessage({
        type: 'ok',
        text: `Titel „${res.song.title}“ (${res.song.audioFormat ?? 'Audio'}) erfolgreich hochgeladen.`,
      });
    } catch (err) {
      if (err instanceof api.UploadCancelledError || controller.signal.aborted) {
        return;
      }
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Upload fehlgeschlagen.',
      });
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
      }
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const openEditSong = (song: Song) => {
    setEditingSong(song);
    setEditTitle(song.title);
    setEditArtist(song.artist);
    setEditAlbumId(song.albumId);
    setEditKey(song.musicalKey);
    setEditLibraryIds(song.libraryIds ?? []);
  };

  const handleSaveSongEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSong) return;
    try {
      const res = await api.updateSong(editingSong.id, {
        title: editTitle,
        artist: editArtist,
        albumId: editAlbumId,
        musicalKey: editKey.trim(),
        libraryIds: editLibraryIds,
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

  // --- TAB 1B: MUSIKSAMMLUNGEN (Admin-only logical partitions) ---
  const [selectedLibraryId, setSelectedLibraryId] = useState<string>('__default__');
  const [showNewLibraryForm, setShowNewLibraryForm] = useState(false);
  const [newLibName, setNewLibName] = useState('');
  const [newLibDesc, setNewLibDesc] = useState('');
  const [newLibVisibility, setNewLibVisibility] = useState<'all' | 'restricted'>('all');
  const [newLibAllowedUserIds, setNewLibAllowedUserIds] = useState<string[]>([]);

  const activeLibrary: MusicLibrary | null =
    selectedLibraryId === '__default__'
      ? null
      : musicLibraries.find((lib) => lib.id === selectedLibraryId) ?? null;

  const [libNameDraft, setLibNameDraft] = useState('');
  const [libDescDraft, setLibDescDraft] = useState('');
  const [libVisibilityDraft, setLibVisibilityDraft] = useState<'all' | 'restricted'>('all');
  const [libAllowedUserIdsDraft, setLibAllowedUserIdsDraft] = useState<string[]>([]);
  const [librarySongSearch, setLibrarySongSearch] = useState('');
  const [librarySongFilter, setLibrarySongFilter] = useState<'all' | 'in-library' | 'available'>('all');
  const [defaultStorageSearch, setDefaultStorageSearch] = useState('');
  const [libraryBatchBusy, setLibraryBatchBusy] = useState(false);

  useEffect(() => {
    setLibrarySongSearch('');
    setDefaultStorageSearch('');
    if (activeLibrary) {
      setLibNameDraft(activeLibrary.name);
      setLibDescDraft(activeLibrary.description);
      setLibVisibilityDraft(activeLibrary.visibility);
      setLibAllowedUserIdsDraft(activeLibrary.allowedUserIds);
    }
  }, [activeLibrary, selectedLibraryId]);

  const defaultStorageSongs = useMemo(
    () => data.songs.filter((s) => !s.libraryIds || s.libraryIds.length === 0),
    [data.songs]
  );

  const filteredDefaultStorageSongs = useMemo(() => {
    const q = defaultStorageSearch.trim().toLowerCase();
    if (!q) return defaultStorageSongs;
    return defaultStorageSongs.filter((song) => {
      const albTitle = albumById.get(song.albumId)?.title.toLowerCase() ?? '';
      return (
        song.title.toLowerCase().includes(q) ||
        song.artist.toLowerCase().includes(q) ||
        albTitle.includes(q) ||
        (song.audioFormat || '').toLowerCase().includes(q)
      );
    });
  }, [albumById, defaultStorageSearch, defaultStorageSongs]);

  const activeLibrarySongs = useMemo(() => {
    if (!activeLibrary) return [];
    return data.songs.filter((s) => s.libraryIds?.includes(activeLibrary.id));
  }, [activeLibrary, data.songs]);

  const availableSongsForActiveLibrary = useMemo(() => {
    if (!activeLibrary) return [];
    return data.songs.filter((s) => !s.libraryIds?.includes(activeLibrary.id));
  }, [activeLibrary, data.songs]);

  const filteredLibraryCatalogSongs = useMemo(() => {
    if (!activeLibrary) return [];
    const q = librarySongSearch.trim().toLowerCase();
    const base =
      librarySongFilter === 'in-library'
        ? activeLibrarySongs
        : librarySongFilter === 'available'
          ? availableSongsForActiveLibrary
          : data.songs;

    const matched = q
      ? base.filter((song) => {
          const albTitle = albumById.get(song.albumId)?.title.toLowerCase() ?? '';
          return (
            song.title.toLowerCase().includes(q) ||
            song.artist.toLowerCase().includes(q) ||
            albTitle.includes(q) ||
            (song.audioFormat || '').toLowerCase().includes(q)
          );
        })
      : base;

    if (librarySongFilter === 'all' && !q) {
      // Show already-assigned songs first when browsing without a query
      return [...matched].sort((a, b) => {
        const aIn = a.libraryIds?.includes(activeLibrary.id) ? 0 : 1;
        const bIn = b.libraryIds?.includes(activeLibrary.id) ? 0 : 1;
        if (aIn !== bIn) return aIn - bIn;
        return a.title.localeCompare(b.title, 'de');
      });
    }
    return matched;
  }, [
    activeLibrary,
    activeLibrarySongs,
    albumById,
    availableSongsForActiveLibrary,
    data.songs,
    librarySongFilter,
    librarySongSearch,
  ]);

  const handleCreateLibrary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLibName.trim()) {
      setBannerMessage({ type: 'err', text: 'Bitte einen Namen für die Musiksammlung angeben.' });
      return;
    }
    try {
      const res = await api.createMusicLibrary({
        name: newLibName.trim(),
        description: newLibDesc.trim(),
        visibility: newLibVisibility,
        allowedUserIds: newLibVisibility === 'restricted' ? newLibAllowedUserIds : [],
      });
      onDataUpdated(res.bootstrap);
      setSelectedLibraryId(res.library.id);
      setShowNewLibraryForm(false);
      setNewLibName('');
      setNewLibDesc('');
      setNewLibVisibility('all');
      setNewLibAllowedUserIds([]);
      setBannerMessage({ type: 'ok', text: `Musiksammlung „${res.library.name}“ erstellt.` });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Musiksammlung konnte nicht erstellt werden.',
      });
    }
  };

  const handleSaveLibrarySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLibrary) return;
    if (!libNameDraft.trim()) {
      setBannerMessage({ type: 'err', text: 'Der Sammlungsname darf nicht leer sein.' });
      return;
    }
    try {
      const res = await api.updateMusicLibrary(activeLibrary.id, {
        name: libNameDraft.trim(),
        description: libDescDraft.trim(),
        visibility: libVisibilityDraft,
        allowedUserIds: libVisibilityDraft === 'restricted' ? libAllowedUserIdsDraft : [],
      });
      onDataUpdated(res.bootstrap);
      setBannerMessage({ type: 'ok', text: `Sammlung „${res.library.name}“ gespeichert.` });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Sammlung konnte nicht aktualisiert werden.',
      });
    }
  };

  const handleAddSongToActiveLibrary = async (songId: string) => {
    if (!activeLibrary || !songId) return;
    try {
      const res = await api.updateMusicLibrary(activeLibrary.id, { addSongId: songId });
      onDataUpdated(res.bootstrap);
      setBannerMessage({ type: 'ok', text: `Titel zur Sammlung „${activeLibrary.name}“ hinzugefügt.` });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Titel konnte nicht hinzugefügt werden.',
      });
    }
  };

  const handleBatchAddFilteredToActiveLibrary = async (songsToAdd: Song[]) => {
    if (!activeLibrary || songsToAdd.length === 0 || libraryBatchBusy) return;
    setLibraryBatchBusy(true);
    try {
      const mergedIds = Array.from(
        new Set([...activeLibrarySongs.map((s) => s.id), ...songsToAdd.map((s) => s.id)])
      );
      const res = await api.updateMusicLibrary(activeLibrary.id, { songIds: mergedIds });
      onDataUpdated(res.bootstrap);
      setBannerMessage({
        type: 'ok',
        text: `${songsToAdd.length} Titel zur Sammlung „${activeLibrary.name}“ hinzugefügt.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Titel konnten nicht hinzugefügt werden.',
      });
    } finally {
      setLibraryBatchBusy(false);
    }
  };

  const handleRemoveSongFromActiveLibrary = async (songId: string) => {
    if (!activeLibrary) return;
    try {
      const res = await api.updateMusicLibrary(activeLibrary.id, { removeSongId: songId });
      onDataUpdated(res.bootstrap);
      setBannerMessage({ type: 'ok', text: `Titel aus Sammlung „${activeLibrary.name}“ entfernt.` });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Titel konnte nicht entfernt werden.',
      });
    }
  };

  const handleDeleteActiveLibrary = async () => {
    if (!activeLibrary) return;
    const deletedName = activeLibrary.name;
    try {
      const next = await api.deleteMusicLibrary(activeLibrary.id);
      onDataUpdated(next);
      setSelectedLibraryId('__default__');
      setBannerMessage({
        type: 'ok',
        text: `Sammlung „${deletedName}“ gelöscht. Zugehörige Titel bleiben erhalten.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Sammlung konnte nicht gelöscht werden.',
      });
    }
  };

  // --- TAB 2: ALBUMS ---
  const [selectedAlbumId, setSelectedAlbumId] = useState<string>(data.albums[0]?.id ?? '');
  const [showAlbumForm, setShowAlbumForm] = useState(false);
  const [newAlbTitle, setNewAlbTitle] = useState('');
  const [newAlbArtist, setNewAlbArtist] = useState('');
  const [newAlbYear, setNewAlbYear] = useState('2026');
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
      const text = normalizeLyricsText(decodeLyricsBytes(new Uint8Array(await file.arrayBuffer()))).trim();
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

  // --- TAB 5: SONG REQUESTS OVERVIEW ---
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
    libraries: 'Musiksammlungen',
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
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setDumpErrorNotice(null);
                  setShowDumpModal(true);
                }}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-full bg-[var(--md-surface-container)] hover:bg-[var(--md-surface-container-high)] border border-[var(--md-outline)] text-sm font-medium text-[var(--md-on-surface)] whitespace-nowrap shrink-0"
              >
                <FolderUp className="w-4 h-4 text-[var(--md-primary-text)]" />
                <span>Dump-Upload</span>
              </button>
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
            </div>
          )}
          {activeTab === 'libraries' && (
            <button
              type="button"
              onClick={() => setShowNewLibraryForm((v) => !v)}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Neue Sammlung</span>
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

      {/* Single-Column Workspace with Horizontal Section Tabs */}
      <div className="space-y-6">
        <nav
          aria-label="Admin Bereiche"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
        >
          {(
            [
              { id: 'songs', label: 'Titel & Upload', icon: Music2, count: data.songs.length },
              { id: 'libraries', label: 'Musiksammlungen', icon: Layers, count: musicLibraries.length },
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
          {/* TAB 1: SONGS TABLE (also accepts direct Dump-Upload file drops) */}
          {activeTab === 'songs' && (
            <div
              className="relative space-y-4"
              onDragEnter={(e) => {
                if (!Array.from(e.dataTransfer.types).includes('Files')) return;
                e.preventDefault();
                setSongsTabDragActive(true);
              }}
              onDragOver={(e) => {
                if (!Array.from(e.dataTransfer.types).includes('Files')) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                if (!songsTabDragActive) setSongsTabDragActive(true);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                setSongsTabDragActive(false);
              }}
              onDrop={(e) => {
                if (!Array.from(e.dataTransfer.types).includes('Files')) return;
                e.preventDefault();
                setSongsTabDragActive(false);
                void (async () => {
                  const files = await collectFilesFromDataTransfer(e.dataTransfer);
                  void handleDumpFilesIncoming(files);
                })();
              }}
            >
              {songsTabDragActive && (
                <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm p-6 pointer-events-none">
                  <div className="w-full max-w-lg rounded-3xl border-2 border-dashed border-[var(--md-primary)] bg-[var(--md-surface)] p-8 text-center space-y-2 shadow-2xl">
                    <FolderUp className="w-10 h-10 mx-auto text-[var(--md-primary-text)]" />
                    <p className="font-display text-lg font-semibold text-[var(--md-on-surface)]">
                      Dateien für Dump-Upload loslassen
                    </p>
                    <p className="text-xs text-[var(--md-on-surface-variant)]">
                      Audiodateien (.flac, .mp3, .wav, .ogg, .opus, .m4a) und passende .lrc werden automatisch nach Artist – Title zugeordnet und hochgeladen.
                    </p>
                  </div>
                </div>
              )}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
                  <input
                    type="search"
                    value={songSearch}
                    onChange={(e) => setSongSearch(e.target.value)}
                    placeholder="Titel, Interpret, Album oder Format filtern..."
                    aria-label="Admin Titelliste filtern"
                    className="w-full sm:max-w-xs min-h-[44px] px-4 rounded-full bg-[var(--md-surface-container)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                  />
                  <select
                    value={songLibraryFilter}
                    onChange={(e) => setSongLibraryFilter(e.target.value)}
                    aria-label="Nach Musiksammlung filtern"
                    className="w-full sm:w-auto min-h-[44px] px-4 rounded-full bg-[var(--md-surface-container)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                  >
                    <option value="all">Alle Sammlungen</option>
                    <option value="__default__">Hauptspeicher (Standard)</option>
                    {musicLibraries.map((lib) => (
                      <option key={lib.id} value={lib.id}>
                        {lib.name} {lib.visibility === 'restricted' ? '(Eingeschränkt)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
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
                      <th className="hidden lg:table-cell py-3 px-2.5">Sammlung</th>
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
                            : 'Keine Titel im aktuellen Filter gefunden.'}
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
                        const assignedLibs = (song.libraryIds ?? [])
                          .map((id) => libraryById.get(id))
                          .filter((lib): lib is MusicLibrary => Boolean(lib));
                        const libraryLabel =
                          assignedLibs.length > 0
                            ? assignedLibs.map((lib) => lib.name).join(', ')
                            : 'Hauptspeicher (Standard)';
                        const hasRestrictedLib = assignedLibs.some((lib) => lib.visibility === 'restricted');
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
                            <td className="hidden lg:table-cell py-2.5 px-2.5 text-xs text-[var(--md-on-surface)] whitespace-nowrap max-w-[190px]">
                              <span className="inline-flex items-center gap-1.5 truncate max-w-full">
                                {hasRestrictedLib && (
                                  <Lock className="w-3 h-3 shrink-0 text-[var(--md-primary-text)]" aria-hidden="true" />
                                )}
                                <span className="truncate">{libraryLabel}</span>
                              </span>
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

          {/* TAB 1B: MUSIKSAMMLUNGEN (ADMIN ONLY) */}
          {activeTab === 'libraries' && (
            <div className="space-y-6">
              <div className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-xs text-[var(--md-on-surface-variant)] leading-relaxed">
                Musiksammlungen sind rein administrative Speicherbereiche und bleiben für normale Hörer vollständig unsichtbar. Titel können mehreren Sammlungen gleichzeitig angehören oder im Hauptspeicher (Standard) verbleiben. Eingeschränkte Sammlungen machen enthaltene Titel ausschließlich für ausgewählte Nutzer sichtbar.
              </div>

              {showNewLibraryForm && (
                <form
                  onSubmit={handleCreateLibrary}
                  className="p-6 rounded-2xl border border-[var(--md-outline)] bg-[var(--md-surface-container-low)] space-y-4"
                >
                  <h2 className="font-display text-base font-semibold text-[var(--md-on-surface)]">
                    Neue Musiksammlung anlegen
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label htmlFor="new-lib-name" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Name der Sammlung *
                      </label>
                      <input
                        id="new-lib-name"
                        type="text"
                        required
                        value={newLibName}
                        onChange={(e) => setNewLibName(e.target.value)}
                        placeholder="z. B. Familienarchiv, Vorab-Mixes, Private Aufnahmen"
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="new-lib-vis" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Sichtbarkeit für Nutzer
                      </label>
                      <select
                        id="new-lib-vis"
                        value={newLibVisibility}
                        onChange={(e) => setNewLibVisibility(e.target.value as 'all' | 'restricted')}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                      >
                        <option value="all">Alle angemeldeten Nutzer</option>
                        <option value="restricted">Auf bestimmte Nutzer beschränkt</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="new-lib-desc" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                      Interne Beschreibung (optional)
                    </label>
                    <input
                      id="new-lib-desc"
                      type="text"
                      value={newLibDesc}
                      onChange={(e) => setNewLibDesc(e.target.value)}
                      placeholder="Administrative Notiz zu Zweck oder Inhalten dieser Sammlung"
                      className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                    />
                  </div>

                  {newLibVisibility === 'restricted' && (
                    <div className="space-y-2 p-4 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)]">
                      <p className="text-xs font-medium text-[var(--md-on-surface)]">
                        Freigegebene Nutzer auswählen (Administratoren haben immer Zugriff):
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {data.users.map((u) => {
                          const checked = newLibAllowedUserIds.includes(u.id);
                          return (
                            <label
                              key={u.id}
                              className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[var(--md-surface-container-low)] cursor-pointer text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setNewLibAllowedUserIds((prev) =>
                                    e.target.checked
                                      ? [...prev, u.id]
                                      : prev.filter((id) => id !== u.id)
                                  );
                                }}
                                className="accent-[var(--md-primary)]"
                              />
                              <span className="truncate font-medium text-[var(--md-on-surface)]">
                                {u.name}
                              </span>
                              <span className="text-[var(--md-on-surface-variant)] ml-auto shrink-0">
                                {u.role === 'admin' ? 'Admin' : 'Hörer'}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      className="min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium"
                    >
                      Sammlung erstellen
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewLibraryForm(false)}
                      className="min-h-[44px] px-4 rounded-full text-sm text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
                    >
                      Abbrechen
                    </button>
                  </div>
                </form>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr] gap-6 items-start">
                {/* Left Sidebar: Hauptspeicher + Custom Sammlungen */}
                <div className="rounded-2xl border border-[var(--md-outline)] divide-y divide-[var(--md-outline)] overflow-hidden bg-[var(--md-surface)]">
                  <button
                    type="button"
                    onClick={() => setSelectedLibraryId('__default__')}
                    className={`w-full flex items-center gap-3 p-3.5 text-left transition-colors ${
                      selectedLibraryId === '__default__'
                        ? 'bg-[var(--md-primary-container)]/70'
                        : 'hover:bg-[var(--md-surface-container-low)]'
                    }`}
                  >
                    <span className="w-10 h-10 rounded-xl bg-[var(--md-surface-container)] flex items-center justify-center shrink-0">
                      <HardDrive className="w-4 h-4 text-[var(--md-primary-text)]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-sm text-[var(--md-on-surface)] truncate">
                        Hauptspeicher (Standard)
                      </p>
                      <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                        {defaultStorageSongs.length} Titel · Alle Nutzer
                      </p>
                    </div>
                  </button>

                  {musicLibraries.map((lib) => {
                    const count = data.songs.filter((s) => s.libraryIds?.includes(lib.id)).length;
                    const active = selectedLibraryId === lib.id;
                    return (
                      <button
                        key={lib.id}
                        type="button"
                        onClick={() => setSelectedLibraryId(lib.id)}
                        className={`w-full flex items-center gap-3 p-3.5 text-left transition-colors ${
                          active
                            ? 'bg-[var(--md-primary-container)]/70'
                            : 'hover:bg-[var(--md-surface-container-low)]'
                        }`}
                      >
                        <span className="w-10 h-10 rounded-xl bg-[var(--md-surface-container)] flex items-center justify-center shrink-0">
                          {lib.visibility === 'restricted' ? (
                            <Lock className="w-4 h-4 text-[var(--md-primary-text)]" />
                          ) : (
                            <Globe className="w-4 h-4 text-[var(--md-on-surface-variant)]" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-sm text-[var(--md-on-surface)] truncate">
                            {lib.name}
                          </p>
                          <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                            {count} Titel ·{' '}
                            {lib.visibility === 'restricted'
                              ? `Eingeschränkt (${lib.allowedUserIds.length} Nutzer)`
                              : 'Alle Nutzer'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Right Detail Panel */}
                {selectedLibraryId === '__default__' || !activeLibrary ? (
                  <div className="rounded-2xl border border-[var(--md-outline)] p-6 space-y-5 bg-[var(--md-surface)]">
                    <div className="flex items-start gap-3">
                      <span className="w-11 h-11 rounded-xl bg-[var(--md-surface-container-low)] flex items-center justify-center shrink-0">
                        <HardDrive className="w-5 h-5 text-[var(--md-primary-text)]" />
                      </span>
                      <div>
                        <h2 className="font-display text-lg font-bold text-[var(--md-on-surface)]">
                          Hauptspeicher (Standard)
                        </h2>
                        <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                          Alle Titel ohne spezifische Sammlungszuweisung werden hier geführt und stehen standardmäßig jedem angemeldeten Nutzer zur Verfügung.
                        </p>
                      </div>
                    </div>

                    {defaultStorageSongs.length === 0 ? (
                      <p className="text-sm text-[var(--md-on-surface-variant)] py-8 text-center rounded-xl bg-[var(--md-surface-container-low)]">
                        Aktuell sind keine Titel im Hauptspeicher (Standard) — entweder gibt es noch keine Uploads oder alle Titel sind speziellen Sammlungen zugeordnet.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        <div className="relative">
                          <Search
                            className="w-4 h-4 text-[var(--md-on-surface-variant)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                          />
                          <input
                            type="search"
                            value={defaultStorageSearch}
                            onChange={(e) => setDefaultStorageSearch(e.target.value)}
                            placeholder="Im Hauptspeicher nach Titel, Interpret, Album oder Format suchen..."
                            aria-label="Titel im Hauptspeicher suchen"
                            className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                          />
                        </div>

                        {filteredDefaultStorageSongs.length === 0 ? (
                          <p className="text-sm text-[var(--md-on-surface-variant)] py-6 text-center rounded-xl bg-[var(--md-surface-container-low)]">
                            Keine passenden Titel für „{defaultStorageSearch}“ im Hauptspeicher gefunden.
                          </p>
                        ) : (
                          <div className="divide-y divide-[var(--md-outline)] border border-[var(--md-outline)] rounded-xl max-h-[420px] overflow-y-auto spotify-scroll">
                            {filteredDefaultStorageSongs.map((song) => {
                              const alb = albumById.get(song.albumId);
                              return (
                                <div
                                  key={song.id}
                                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <ArtworkCover
                                      src={song.coverUrl || alb?.coverUrl}
                                      alt={song.title}
                                      accentHue={alb?.accentHue}
                                      size="xs"
                                    />
                                    <div className="min-w-0">
                                      <p className="font-medium text-[var(--md-on-surface)] truncate">
                                        {song.title}
                                      </p>
                                      <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                                        {song.artist}
                                        {alb ? ` · ${alb.title}` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => openEditSong(song)}
                                      className="min-h-[34px] px-3 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] text-xs font-medium cursor-pointer"
                                    >
                                      Zuordnen
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onPlaySong(song, filteredDefaultStorageSongs)}
                                      aria-label={`Abspielen: ${song.title}`}
                                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)] cursor-pointer"
                                    >
                                      <Play className="w-4 h-4 fill-current" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[var(--md-outline)] p-6 space-y-6 bg-[var(--md-surface)]">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <h2 className="font-display text-xl font-bold text-[var(--md-on-surface)]">
                          {activeLibrary.name}
                        </h2>
                        <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                          {activeLibrarySongs.length} zugeordnete Titel ·{' '}
                          {activeLibrary.visibility === 'restricted'
                            ? 'Zugriff nur für freigegebene Nutzer & Admins'
                            : 'Für alle angemeldeten Nutzer sichtbar'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteActiveLibrary()}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Sammlung löschen</span>
                      </button>
                    </div>

                    {/* Settings & Access Restrictions Form */}
                    <form
                      onSubmit={handleSaveLibrarySettings}
                      className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-4"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label htmlFor="ed-lib-name" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                            Sammlungsname
                          </label>
                          <input
                            id="ed-lib-name"
                            type="text"
                            required
                            value={libNameDraft}
                            onChange={(e) => setLibNameDraft(e.target.value)}
                            className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="ed-lib-vis" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                            Zugriffsberechtigung
                          </label>
                          <select
                            id="ed-lib-vis"
                            value={libVisibilityDraft}
                            onChange={(e) => setLibVisibilityDraft(e.target.value as 'all' | 'restricted')}
                            className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                          >
                            <option value="all">Alle angemeldeten Nutzer</option>
                            <option value="restricted">Auf bestimmte Nutzer beschränkt</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="ed-lib-desc" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                          Interne Beschreibung
                        </label>
                        <input
                          id="ed-lib-desc"
                          type="text"
                          value={libDescDraft}
                          onChange={(e) => setLibDescDraft(e.target.value)}
                          placeholder="Optionale Notiz für Admins"
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm"
                        />
                      </div>

                      {libVisibilityDraft === 'restricted' && (
                        <div className="space-y-2 p-3.5 rounded-xl bg-[var(--md-surface)] border border-[var(--md-outline)]">
                          <p className="text-xs font-medium text-[var(--md-on-surface)]">
                            Zugelassene Nutzer (Hörer ohne Haken sehen Titel dieser Sammlung nicht):
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {data.users.map((u) => {
                              const checked = libAllowedUserIdsDraft.includes(u.id);
                              return (
                                <label
                                  key={u.id}
                                  className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[var(--md-surface-container-low)] cursor-pointer text-xs"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setLibAllowedUserIdsDraft((prev) =>
                                        e.target.checked
                                          ? [...prev, u.id]
                                          : prev.filter((id) => id !== u.id)
                                      );
                                    }}
                                    className="accent-[var(--md-primary)]"
                                  />
                                  <span className="truncate font-medium text-[var(--md-on-surface)]">
                                    {u.name}
                                  </span>
                                  <span className="text-[var(--md-on-surface-variant)] ml-auto shrink-0">
                                    {u.role === 'admin' ? 'Admin' : 'Hörer'}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                          {libAllowedUserIdsDraft.filter((id) => userById.get(id)?.role !== 'admin').length === 0 && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-300">
                              Hinweis: Aktuell hat kein regulärer Hörer Zugriff. Titel in dieser Sammlung sind nur für Administratoren sichtbar (außer sie liegen zusätzlich in einer offenen Sammlung).
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-full bg-[var(--md-primary)] text-white text-xs sm:text-sm font-medium"
                        >
                          <Save className="w-4 h-4" />
                          <span>Sammlungs-Einstellungen speichern</span>
                        </button>
                      </div>
                    </form>

                    {/* Songs in this Library + Add Song */}
                    <div className="space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-[var(--md-on-surface-variant)]">
                          Titel verwalten &amp; suchen ({activeLibrarySongs.length} in dieser Sammlung · Mehrfachzuordnung möglich)
                        </h3>
                      </div>

                      <div className="flex flex-col md:flex-row gap-2.5">
                        <div className="relative flex-1">
                          <Search
                            className="w-4 h-4 text-[var(--md-on-surface-variant)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                          />
                          <input
                            type="search"
                            value={librarySongSearch}
                            onChange={(e) => setLibrarySongSearch(e.target.value)}
                            placeholder="Titel, Interpret, Album oder Format suchen..."
                            aria-label="Titel für Musiksammlung suchen"
                            className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                          />
                        </div>

                        <div className="flex items-center gap-1 p-1 bg-[var(--md-surface-container)] rounded-xl self-start shrink-0">
                          {(
                            [
                              { id: 'all', label: `Alle (${data.songs.length})` },
                              { id: 'in-library', label: `In Sammlung (${activeLibrarySongs.length})` },
                              { id: 'available', label: `Verfügbar (${availableSongsForActiveLibrary.length})` },
                            ] as const
                          ).map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setLibrarySongFilter(tab.id)}
                              className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                                librarySongFilter === tab.id
                                  ? 'bg-[var(--md-on-surface)] text-[var(--md-canvas)] shadow-sm'
                                  : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {(() => {
                        const addableFiltered = filteredLibraryCatalogSongs.filter(
                          (s) => !s.libraryIds?.includes(activeLibrary.id)
                        );
                        if (!librarySongSearch.trim() || addableFiltered.length === 0) return null;
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-xs">
                            <span className="text-[var(--md-on-surface-variant)]">
                              <strong className="font-mono-tabular text-[var(--md-on-surface)]">
                                {filteredLibraryCatalogSongs.length}
                              </strong>{' '}
                              Treffer für „{librarySongSearch.trim()}“ ({addableFiltered.length} noch nicht in dieser Sammlung)
                            </span>
                            <button
                              type="button"
                              disabled={libraryBatchBusy}
                              onClick={() => void handleBatchAddFilteredToActiveLibrary(addableFiltered)}
                              className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-lg bg-[var(--md-primary)] text-white font-medium hover:opacity-92 disabled:opacity-50 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>
                                {libraryBatchBusy
                                  ? 'Fügt hinzu...'
                                  : `Alle ${addableFiltered.length} hinzufügen`}
                              </span>
                            </button>
                          </div>
                        );
                      })()}

                      {data.songs.length === 0 ? (
                        <p className="text-sm text-[var(--md-on-surface-variant)] py-6 text-center rounded-xl bg-[var(--md-surface-container-low)]">
                          Noch keine Titel im Katalog vorhanden. Lade zuerst Songs hoch.
                        </p>
                      ) : filteredLibraryCatalogSongs.length === 0 ? (
                        <p className="text-sm text-[var(--md-on-surface-variant)] py-6 text-center rounded-xl bg-[var(--md-surface-container-low)]">
                          {librarySongSearch.trim()
                            ? `Keine passenden Titel für „${librarySongSearch.trim()}“ gefunden.`
                            : librarySongFilter === 'in-library'
                              ? 'Noch keine Titel in dieser Sammlung. Nutze die Titelsuche oder wechsle auf „Alle“ / „Verfügbar“.'
                              : 'Alle Katalogtitel sind bereits in dieser Sammlung enthalten.'}
                        </p>
                      ) : (
                        <div className="divide-y divide-[var(--md-outline)] border border-[var(--md-outline)] rounded-xl max-h-[420px] overflow-y-auto spotify-scroll">
                          {filteredLibraryCatalogSongs.map((song) => {
                            const alb = albumById.get(song.albumId);
                            const isAssigned = Boolean(song.libraryIds?.includes(activeLibrary.id));
                            const otherLibCount = (song.libraryIds ?? []).filter(
                              (id) => id !== activeLibrary.id
                            ).length;
                            return (
                              <div
                                key={song.id}
                                className={`flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors ${
                                  isAssigned ? 'bg-[var(--md-primary-container)]/20' : ''
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <ArtworkCover
                                    src={song.coverUrl || alb?.coverUrl}
                                    alt={song.title}
                                    accentHue={alb?.accentHue}
                                    size="xs"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium text-[var(--md-on-surface)] truncate">
                                      {song.title}
                                    </p>
                                    <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                                      {song.artist}
                                      {alb ? ` · ${alb.title}` : ''}
                                      {otherLibCount > 0 ? ` · +${otherLibCount} weitere` : ''}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onPlaySong(song, filteredLibraryCatalogSongs)}
                                    aria-label={`Abspielen: ${song.title}`}
                                    className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)] cursor-pointer"
                                  >
                                    <Play className="w-4 h-4 fill-current" />
                                  </button>
                                  {isAssigned ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleRemoveSongFromActiveLibrary(song.id)}
                                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-red-500/10 hover:text-red-600 text-xs font-medium cursor-pointer"
                                    >
                                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                      <span>Entfernen</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void handleAddSongToActiveLibrary(song.id)}
                                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[var(--md-on-surface)] text-[var(--md-canvas)] hover:opacity-90 text-xs font-medium cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>Hinzufügen</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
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
                  placeholder="Titel, Interpret oder Nutzer suchen..."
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
                                {formattedDate}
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
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                              {activeAlbum.artist} · {activeAlbum.releaseYear}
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
                        Geparste Vorschau (
                        {parsedDraftPreview.isEnhanced
                          ? 'Zeitsynchron · A2 Wort-Sync'
                          : parsedDraftPreview.isSynced
                            ? 'Zeitsynchron'
                            : 'Statisch'}
                        {parsedDraftPreview.offsetMs !== 0
                          ? ` · Offset ${parsedDraftPreview.offsetMs > 0 ? '+' : ''}${parsedDraftPreview.offsetMs} ms`
                          : ''}
                        )
                      </p>
                      <div className="h-[290px] overflow-y-auto p-4 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-2">
                        {parsedDraftPreview.lines.length === 0 ? (
                          <p className="text-xs text-[var(--md-on-surface-variant)]">
                            Noch keine Textzeilen eingegeben.
                          </p>
                        ) : (
                          parsedDraftPreview.lines.map((line, i) => (
                            <div key={i} className="text-sm text-[var(--md-on-surface)] flex items-baseline gap-2.5">
                              {line.timeSec !== null && (
                                <span className="font-mono-tabular text-xs text-[var(--md-primary-text)] shrink-0">
                                  {formatDuration(line.timeSec)}
                                </span>
                              )}
                              <div className="min-w-0 flex-1 break-words">
                                {line.isInstrumental ? (
                                  <span className="text-xs text-[var(--md-on-surface-variant)] tracking-widest">
                                    ♪ · · · (Instrumental)
                                  </span>
                                ) : (
                                  <>
                                    <p>{line.text}</p>
                                    {line.secondaryTexts?.map((sub, subIdx) => (
                                      <p key={subIdx} className="text-xs text-[var(--md-on-surface-variant)]">
                                        {sub}
                                      </p>
                                    ))}
                                  </>
                                )}
                              </div>
                            </div>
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
                      <th className="py-3 px-3">Sammlungszugriff</th>
                      <th className="py-3 px-3 text-right">Favoriten</th>
                      <th className="py-3 px-3 text-right">Plays</th>
                      <th className="py-3 px-4 text-right">Verwaltung</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--md-outline)]">
                    {filteredUsers.map((user) => {
                      const isSelf = user.id === currentActorId;
                      const favoriteCount = (user.favoriteSongIds ?? []).length;
                      const totalPlays = (user.playHistory ?? []).reduce((sum, entry) => sum + entry.count, 0);
                      const grantedRestrictedLibs = musicLibraries.filter(
                        (lib) => lib.visibility === 'restricted' && lib.allowedUserIds.includes(user.id)
                      );
                      const accessSummary =
                        user.role === 'admin'
                          ? 'Vollzugriff (Alle Sammlungen)'
                          : grantedRestrictedLibs.length > 0
                            ? `Standard & ${grantedRestrictedLibs.map((l) => l.name).join(', ')}`
                            : 'Standard & offene Sammlungen';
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
                          <td className="py-3 px-3 text-xs text-[var(--md-on-surface-variant)] max-w-[220px] truncate">
                            {accessSummary}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular text-xs">
                            {favoriteCount}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular text-xs">
                            {totalPlays}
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
                  Titel, Interpret, Album, Cover und Songtext werden automatisch aus Datei-Tags oder .lrc übernommen.
                </p>
                {uploadRequestId && (
                  <p className="text-xs text-[var(--md-primary-text)] mt-0.5">
                    Erfüllt eine Nutzer-Anfrage und markiert sie nach dem Upload als hochgeladen.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={cancelOrCloseUploadModal}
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
                  className={`flex items-center gap-2.5 min-h-[52px] px-4 rounded-xl bg-[var(--md-surface-container-low)] border border-dashed border-[var(--md-outline)] text-xs transition-opacity ${
                    uploading
                      ? 'opacity-60 pointer-events-none cursor-not-allowed'
                      : 'cursor-pointer hover:bg-[var(--md-surface-container)]'
                  }`}
                >
                  <FileAudio className="w-4 h-4 shrink-0 text-[var(--md-primary-text)]" />
                  <span className="truncate">
                    {uploadAudioFile ? uploadAudioFile.name : 'Audiodatei auswählen...'}
                  </span>
                </label>
                <input
                  id="up-audio-file"
                  type="file"
                  disabled={uploading}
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
                  className={`flex items-center gap-2.5 min-h-[52px] px-4 rounded-xl bg-[var(--md-surface-container-low)] border border-dashed border-[var(--md-outline)] text-xs transition-opacity ${
                    uploading
                      ? 'opacity-60 pointer-events-none cursor-not-allowed'
                      : 'cursor-pointer hover:bg-[var(--md-surface-container)]'
                  }`}
                >
                  <FileText className="w-4 h-4 shrink-0 text-[var(--md-primary-text)]" />
                  <span className="truncate">
                    {uploadLrcFile ? uploadLrcFile.name : '.lrc-Datei hochladen (optional)...'}
                  </span>
                </label>
                <input
                  id="up-lrc-file"
                  type="file"
                  disabled={uploading}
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

            {/* Admin-only Musiksammlung Selector */}
            <div className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--md-on-surface)]">
                  Musiksammlung (nur für Admins sichtbar)
                </p>
                <span className="text-[11px] text-[var(--md-on-surface-variant)]">
                  Mehrfachauswahl möglich
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setUploadLibraryIds([])}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-medium transition-colors disabled:opacity-60 ${
                    uploadLibraryIds.length === 0
                      ? 'bg-[var(--md-primary)] text-white'
                      : 'bg-[var(--md-surface)] border border-[var(--md-outline)] text-[var(--md-on-surface-variant)]'
                  }`}
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Hauptspeicher (Standard)</span>
                </button>
                {musicLibraries.map((lib) => {
                  const selected = uploadLibraryIds.includes(lib.id);
                  return (
                    <button
                      key={lib.id}
                      type="button"
                      disabled={uploading}
                      onClick={() =>
                        setUploadLibraryIds((prev) =>
                          prev.includes(lib.id)
                            ? prev.filter((id) => id !== lib.id)
                            : [...prev, lib.id]
                        )
                      }
                      className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-medium transition-colors disabled:opacity-60 ${
                        selected
                          ? 'bg-[var(--md-primary)] text-white'
                          : 'bg-[var(--md-surface)] border border-[var(--md-outline)] text-[var(--md-on-surface)]'
                      }`}
                    >
                      {lib.visibility === 'restricted' && <Lock className="w-3 h-3" />}
                      <span>{lib.name}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[var(--md-on-surface-variant)]">
                Ohne Auswahl bleibt der Titel auf dem Hauptspeicher (Standard) und ist für alle Nutzer sichtbar.
              </p>
            </div>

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
                <fieldset
                  disabled={uploading}
                  className="p-4 space-y-4 border-t border-[var(--md-outline)] bg-[var(--md-surface)] disabled:opacity-60"
                >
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
                </fieldset>
              )}
            </div>

            {uploading && uploadProgress && (
              <div
                aria-live="polite"
                className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[var(--md-primary-text)]" />
                    <span className="text-xs font-semibold text-[var(--md-on-surface)] truncate">
                      {uploadProgress.phase === 'processing'
                        ? 'Audiodatei & Tags werden serverseitig verarbeitet...'
                        : 'Datei wird hochgeladen...'}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-xs font-semibold text-[var(--md-primary-text)] shrink-0">
                    {uploadProgress.percent}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Upload-Fortschritt"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={uploadProgress.percent}
                  className="w-full h-2.5 rounded-full bg-[var(--md-surface-container)] overflow-hidden"
                >
                  <div
                    className="w-full h-full rounded-full bg-[var(--md-primary)] origin-left transition-transform duration-150 ease-out"
                    style={{ transform: `scaleX(${Math.max(0, Math.min(1, uploadProgress.percent / 100))})` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-[var(--md-on-surface-variant)]">
                  <span>
                    {uploadProgress.totalBytes > 0
                      ? `${formatTransferBytes(uploadProgress.loadedBytes)} / ${formatTransferBytes(uploadProgress.totalBytes)}`
                      : 'Übertragung läuft...'}
                  </span>
                  <span>
                    {uploadProgress.phase === 'processing'
                      ? 'Cover & Metadaten werden gesichert'
                      : 'Upload aktiv'}
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={cancelOrCloseUploadModal}
                className="min-h-[44px] px-4 rounded-full text-sm text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
              >
                {uploading ? 'Upload abbrechen' : 'Abbrechen'}
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium disabled:opacity-50 font-mono-tabular"
              >
                {uploading
                  ? uploadProgress?.phase === 'processing'
                    ? 'Wird verarbeitet...'
                    : `Lädt hoch (${uploadProgress?.percent ?? 0}%)`
                  : 'Veröffentlichen'}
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
            className="w-full max-w-lg glass-panel rounded-3xl p-6 space-y-4 shadow-2xl border border-[var(--md-outline)] max-h-[90vh] overflow-y-auto"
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

            <div className="space-y-2 p-3.5 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)]">
              <p className="text-xs font-medium text-[var(--md-on-surface)]">
                Musiksammlungen (nur für Admins sichtbar)
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setEditLibraryIds([])}
                  className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full text-xs font-medium transition-colors ${
                    editLibraryIds.length === 0
                      ? 'bg-[var(--md-primary)] text-white'
                      : 'bg-[var(--md-surface)] border border-[var(--md-outline)] text-[var(--md-on-surface-variant)]'
                  }`}
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Hauptspeicher (Standard)</span>
                </button>
                {musicLibraries.map((lib) => {
                  const selected = editLibraryIds.includes(lib.id);
                  return (
                    <button
                      key={lib.id}
                      type="button"
                      onClick={() =>
                        setEditLibraryIds((prev) =>
                          prev.includes(lib.id)
                            ? prev.filter((id) => id !== lib.id)
                            : [...prev, lib.id]
                        )
                      }
                      className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full text-xs font-medium transition-colors ${
                        selected
                          ? 'bg-[var(--md-primary)] text-white'
                          : 'bg-[var(--md-surface)] border border-[var(--md-outline)] text-[var(--md-on-surface)]'
                      }`}
                    >
                      {lib.visibility === 'restricted' && <Lock className="w-3 h-3" />}
                      <span>{lib.name}</span>
                    </button>
                  );
                })}
              </div>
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

      {/* Dump-Upload Modal (Batch Drag & Drop with Auto Artist-Title & .lrc Matching) */}
      {showDumpModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dump-upload-title"
        >
          <div className="w-full max-w-3xl glass-panel rounded-3xl p-6 space-y-5 shadow-2xl border border-[var(--md-outline)] max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 id="dump-upload-title" className="font-display text-lg font-semibold text-[var(--md-on-surface)]">
                  Dump-Upload
                </h2>
                <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                  Audiodateien (.flac, .mp3, .wav, .ogg, .opus, .m4a) und passende .lrc-Dateien hineinziehen — Zuordnung nach Artist – Title startet automatisch, bereits vorhandene Titel werden ignoriert.
                </p>
              </div>
              <button
                type="button"
                onClick={cancelOrCloseDumpModal}
                aria-label="Dump-Upload schließen"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-[var(--md-surface-container)] shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Target Musiksammlung Selector for Batch */}
            <div className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--md-on-surface)]">
                  Ziel-Musiksammlung für diesen Batch (nur für Admins sichtbar)
                </p>
                <span className="text-[11px] text-[var(--md-on-surface-variant)]">
                  Standard: Hauptspeicher
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={dumpUploading || dumpPreparing}
                  onClick={() => setDumpLibraryIds([])}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-medium transition-colors disabled:opacity-60 ${
                    dumpLibraryIds.length === 0
                      ? 'bg-[var(--md-primary)] text-white'
                      : 'bg-[var(--md-surface)] border border-[var(--md-outline)] text-[var(--md-on-surface-variant)]'
                  }`}
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Hauptspeicher (Standard)</span>
                </button>
                {musicLibraries.map((lib) => {
                  const selected = dumpLibraryIds.includes(lib.id);
                  return (
                    <button
                      key={lib.id}
                      type="button"
                      disabled={dumpUploading || dumpPreparing}
                      onClick={() =>
                        setDumpLibraryIds((prev) =>
                          prev.includes(lib.id)
                            ? prev.filter((id) => id !== lib.id)
                            : [...prev, lib.id]
                        )
                      }
                      className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-medium transition-colors disabled:opacity-60 ${
                        selected
                          ? 'bg-[var(--md-primary)] text-white'
                          : 'bg-[var(--md-surface)] border border-[var(--md-outline)] text-[var(--md-on-surface)]'
                      }`}
                    >
                      {lib.visibility === 'restricted' && <Lock className="w-3 h-3" />}
                      <span>{lib.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dropzone */}
            <label
              htmlFor="dump-files-input"
              onDragEnter={(e) => {
                if (dumpUploading || dumpPreparing) return;
                if (!Array.from(e.dataTransfer.types).includes('Files')) return;
                e.preventDefault();
                e.stopPropagation();
                setDumpDraggingOver(true);
              }}
              onDragOver={(e) => {
                if (dumpUploading || dumpPreparing) return;
                if (!Array.from(e.dataTransfer.types).includes('Files')) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'copy';
                if (!dumpDraggingOver) setDumpDraggingOver(true);
              }}
              onDragLeave={(e) => {
                e.stopPropagation();
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                setDumpDraggingOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDumpDraggingOver(false);
                if (dumpUploading || dumpPreparing) return;
                void (async () => {
                  const files = await collectFilesFromDataTransfer(e.dataTransfer);
                  void handleDumpFilesIncoming(files);
                })();
              }}
              className={`block rounded-2xl border border-dashed p-6 text-center transition-colors ${
                dumpUploading || dumpPreparing
                  ? 'opacity-60 pointer-events-none border-[var(--md-outline)] bg-[var(--md-surface-container-low)]'
                  : dumpDraggingOver
                    ? 'border-[var(--md-primary)] bg-[var(--md-primary)]/10 cursor-copy'
                    : 'border-[var(--md-outline)] bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] cursor-pointer'
              }`}
            >
              <FolderUp className="w-7 h-7 mx-auto text-[var(--md-primary-text)] mb-2" />
              <p className="text-sm font-medium text-[var(--md-on-surface)]">
                {dumpPreparing
                  ? 'Analysiere Audiodateien, prüfe Duplikate & ordne .lrc-Dateien zu...'
                  : 'Dateien oder Ordner hierher ziehen, oder klicken zum Auswählen'}
              </p>
              <p className="text-xs text-[var(--md-on-surface-variant)] mt-1">
                Unterstützt z. B. „Interpret - Titel.flac“ + „Interpret - Titel.lrc“ sowie eingebettete Tags &amp; Cover. Bereits hochgeladene Titel werden übersprungen.
              </p>
              <input
                id="dump-files-input"
                type="file"
                multiple
                disabled={dumpUploading || dumpPreparing}
                accept="audio/*,.flac,.mp3,.wav,.ogg,.opus,.m4a,.aac,.lrc,.txt,text/plain"
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  if (files.length > 0) {
                    void handleDumpFilesIncoming(files);
                  }
                }}
                className="sr-only"
              />
            </label>

            {dumpErrorNotice && (
              <div
                role="alert"
                className="px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs text-red-700 dark:text-red-300"
              >
                {dumpErrorNotice}
              </div>
            )}

            {/* Overall Batch Progress Bar */}
            {(dumpPreparing || dumpItems.length > 0) && (
              <div
                aria-live="polite"
                className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    {dumpPreparing || dumpUploading ? (
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[var(--md-primary-text)]" />
                    ) : dumpStats.errorCount > 0 ? (
                      <XCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                    <span className="text-xs font-semibold text-[var(--md-on-surface)] truncate">
                      {dumpPreparing
                        ? 'Dateien werden eingelesen & zugeordnet...'
                        : dumpUploading && dumpStats.activeItem
                          ? `Titel ${dumpStats.activeUploadIndex + 1} von ${dumpStats.uploadTargetCount}: ${dumpStats.activeItem.artist} – ${dumpStats.activeItem.title}`
                          : dumpStats.uploadTargetCount === 0 && dumpStats.skippedCount > 0
                            ? `Alle ${dumpStats.skippedCount} Titel bereits vorhanden – ignoriert`
                            : dumpStats.cancelledCount > 0 && dumpStats.doneCount < dumpStats.uploadTargetCount
                              ? `Upload abgebrochen (${dumpStats.doneCount} von ${dumpStats.uploadTargetCount} hinzugefügt)`
                              : `${dumpStats.doneCount} von ${dumpStats.uploadTargetCount} neuen Titeln hinzugefügt`}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-xs font-semibold text-[var(--md-primary-text)] shrink-0">
                    {dumpPreparing ? '0%' : `${dumpStats.overallPercent}%`}
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-label="Gesamtfortschritt Dump-Upload"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={dumpPreparing ? 0 : dumpStats.overallPercent}
                  className="w-full h-2.5 rounded-full bg-[var(--md-surface-container)] overflow-hidden"
                >
                  <div
                    className="w-full h-full rounded-full bg-[var(--md-primary)] origin-left transition-transform duration-150 ease-out"
                    style={{
                      transform: `scaleX(${Math.max(
                        0,
                        Math.min(1, (dumpPreparing ? 0 : dumpStats.overallPercent) / 100)
                      )})`,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-[var(--md-on-surface-variant)]">
                  <span>
                    {dumpStats.totalBatchBytes > 0
                      ? `${formatTransferBytes(dumpStats.loadedBatchBytes)} / ${formatTransferBytes(dumpStats.totalBatchBytes)}`
                      : dumpStats.skippedCount > 0
                        ? 'Kein Upload erforderlich'
                        : 'Bereit'}
                  </span>
                  <span>
                    {dumpStats.doneCount} fertig
                    {dumpStats.skippedCount > 0 ? ` · ${dumpStats.skippedCount} ignoriert` : ''}
                    {dumpStats.queuedCount > 0 ? ` · ${dumpStats.queuedCount} wartend` : ''}
                    {dumpStats.errorCount > 0 ? ` · ${dumpStats.errorCount} fehlerhaft` : ''}
                  </span>
                </div>
              </div>
            )}

            {/* Matched Track Queue List */}
            {dumpItems.length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-[var(--md-outline)] bg-[var(--md-surface-container-low)]">
                <div className="divide-y divide-[var(--md-outline)] max-h-[300px] overflow-y-auto">
                  {dumpItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`px-4 py-3 space-y-1.5 ${
                        item.status === 'skipped' ? 'opacity-70' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono-tabular text-xs text-[var(--md-on-surface-variant)] w-5 shrink-0">
                            {idx + 1}.
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--md-on-surface)] truncate">
                              {item.artist} – {item.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--md-on-surface-variant)]">
                              <span className="font-mono-tabular">
                                {item.format} · {formatTransferBytes(item.totalBytes)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[240px]">
                                {item.lrcFile
                                  ? `Lyrics: ${item.lrcFile.name}`
                                  : item.hasEmbeddedLyrics
                                    ? 'Lyrics: Eingebettet'
                                    : 'Ohne .lrc'}
                              </span>
                              {item.album && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate max-w-[160px]">Album: {item.album}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right font-mono-tabular text-xs flex items-center gap-2">
                          {item.status === 'queued' && (
                            <span className="text-[var(--md-on-surface-variant)]">Wartend</span>
                          )}
                          {item.status === 'uploading' && (
                            <span className="inline-flex items-center gap-1.5 text-[var(--md-primary-text)] font-semibold">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>
                                {item.phase === 'processing'
                                  ? 'Verarbeitet...'
                                  : `${item.percent}%`}
                              </span>
                            </span>
                          )}
                          {item.status === 'done' && (
                            <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Hinzugefügt</span>
                            </span>
                          )}
                          {item.status === 'skipped' && (
                            <div className="flex items-center gap-2 font-sans">
                              <span className="text-[var(--md-on-surface-variant)] font-medium">
                                {item.skippedReason || 'Bereits vorhanden'} · Ignoriert
                              </span>
                              {!dumpUploading && !dumpPreparing && (
                                <button
                                  type="button"
                                  onClick={() => forceUploadSkippedDumpItem(item.id)}
                                  className="px-2 py-1 rounded-md bg-[var(--md-surface)] border border-[var(--md-outline)] text-[11px] font-medium text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)] cursor-pointer"
                                >
                                  Trotzdem
                                </button>
                              )}
                            </div>
                          )}
                          {item.status === 'error' && (
                            <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>{item.error || 'Fehler'}</span>
                            </span>
                          )}
                          {item.status === 'cancelled' && (
                            <span className="text-[var(--md-on-surface-variant)]">Abgebrochen</span>
                          )}
                        </div>
                      </div>

                      {item.status === 'uploading' && (
                        <div className="pl-8">
                          <div className="w-full h-1.5 rounded-full bg-[var(--md-surface-container)] overflow-hidden">
                            <div
                              className="w-full h-full rounded-full bg-[var(--md-primary)] origin-left transition-transform duration-150 ease-out"
                              style={{
                                transform: `scaleX(${Math.max(0, Math.min(1, item.percent / 100))})`,
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {dumpUnmatchedLrcs.length > 0 && (
              <p className="text-xs text-[var(--md-on-surface-variant)]">
                Nicht zugeordnete .lrc-Dateien ({dumpUnmatchedLrcs.length}): {dumpUnmatchedLrcs.join(', ')}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              {!dumpUploading && !dumpPreparing && dumpItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDumpItems([]);
                    setDumpUnmatchedLrcs([]);
                    setDumpErrorNotice(null);
                  }}
                  className="min-h-[44px] px-4 rounded-full text-sm text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
                >
                  Liste leeren
                </button>
              )}
              {!dumpUploading &&
                !dumpPreparing &&
                (dumpStats.errorCount > 0 || dumpStats.cancelledCount > 0) && (
                  <button
                    type="button"
                    onClick={retryFailedDumpItems}
                    className="min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92"
                  >
                    Fehlende erneut hochladen
                  </button>
                )}
              <button
                type="button"
                onClick={cancelOrCloseDumpModal}
                className="min-h-[44px] px-5 rounded-full bg-[var(--md-surface-container)] hover:bg-[var(--md-surface-container-high)] text-sm font-medium text-[var(--md-on-surface)]"
              >
                {dumpUploading ? 'Upload abbrechen' : 'Schließen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
