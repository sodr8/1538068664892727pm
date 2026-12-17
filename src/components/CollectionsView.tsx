import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Clock3,
  FolderPlus,
  Heart,
  Inbox,
  Lock,
  Pencil,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { Album, Collection, Song, SongRequest, SongRequestStatus } from '../types';
import { formatTotalRuntime } from '../utils/format';
import { getSongRequestStatusLabel } from '../utils/songRequests';
import { ArtworkCover } from './ArtworkCover';
import { TrackRow } from './TrackRow';

const REQUEST_STATUS_ICON: Record<SongRequestStatus, React.ComponentType<{ className?: string }>> = {
  pending: Clock3,
  approved: CheckCircle2,
  uploaded: CheckCircle2,
  rejected: XCircle,
};

interface CollectionsViewProps {
  userName?: string;
  collections: Collection[];
  songs: Song[];
  albums: Album[];
  songRequests: SongRequest[];
  favoriteSongIds: string[];
  totalPlays: number;
  compactMode?: boolean;
  showAudioSpecs?: boolean;
  currentSongId: string | null;
  isPlaying: boolean;
  selectedCollectionId: string | null;
  showFavoritesView: boolean;
  onSelectCollection: (collectionId: string | null) => void;
  onSelectFavoritesView: (open: boolean) => void;
  onPlaySong: (song: Song, queue?: Song[]) => void;
  onPlayNext: (song: Song) => void;
  onAddToQueue: (song: Song) => void;
  onShufflePlay?: (songs: Song[]) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToCollection: (song: Song) => void;
  onCreateCollection: (name: string, description: string) => Promise<void>;
  onUpdateCollection: (
    collectionId: string,
    payload: { name?: string; description?: string; songIds?: string[] }
  ) => Promise<void>;
  onRemoveSongFromCollection: (collectionId: string, songId: string) => Promise<void>;
  onDeleteCollection: (collectionId: string) => Promise<void>;
  onOpenAlbum: (albumId: string) => void;
  onOpenArtist: (artistName: string) => void;
  onOpenSongRequest: () => void;
  onCancelSongRequest: (requestId: string) => Promise<void>;
}

export const CollectionsView: React.FC<CollectionsViewProps> = ({
  userName = 'Gast',
  collections,
  songs,
  albums,
  songRequests,
  favoriteSongIds,
  totalPlays,
  compactMode = false,
  showAudioSpecs = true,
  currentSongId,
  isPlaying,
  selectedCollectionId,
  showFavoritesView,
  onSelectCollection,
  onSelectFavoritesView,
  onPlaySong,
  onPlayNext,
  onAddToQueue,
  onShufflePlay,
  onToggleFavorite,
  onAddToCollection,
  onCreateCollection,
  onUpdateCollection,
  onRemoveSongFromCollection,
  onDeleteCollection,
  onOpenAlbum,
  onOpenArtist,
  onOpenSongRequest,
  onCancelSongRequest,
}) => {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editingCollection, setEditingCollection] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [playlistAddQuery, setPlaylistAddQuery] = useState('');

  const songById = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs]);
  const albumById = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums]);
  const favoriteSet = useMemo(() => new Set(favoriteSongIds), [favoriteSongIds]);

  const favoriteSongs = useMemo(
    () => favoriteSongIds.map((id) => songById.get(id)).filter((s): s is Song => Boolean(s)),
    [favoriteSongIds, songById]
  );

  const activeCollection = selectedCollectionId
    ? collections.find((c) => c.id === selectedCollectionId) ?? null
    : null;

  useEffect(() => {
    setEditingCollection(false);
    setPlaylistAddQuery('');
  }, [selectedCollectionId]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setFormError('Bitte einen Namen für die Playlist eingeben.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      await onCreateCollection(newName.trim(), newDescription.trim());
      setNewName('');
      setNewDescription('');
      setShowCreateForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Playlist konnte nicht erstellt werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = () => {
    if (!activeCollection) return;
    setEditName(activeCollection.name);
    setEditDescription(activeCollection.description);
    setEditingCollection(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCollection || !editName.trim()) return;
    setEditSaving(true);
    try {
      await onUpdateCollection(activeCollection.id, {
        name: editName.trim(),
        description: editDescription.trim(),
      });
      setEditingCollection(false);
    } finally {
      setEditSaving(false);
    }
  };

  const handleMovePlaylistSong = async (
    collectionId: string,
    currentSongIds: string[],
    fromIndex: number,
    toIndex: number
  ) => {
    if (toIndex < 0 || toIndex >= currentSongIds.length || fromIndex === toIndex) return;
    const nextOrder = [...currentSongIds];
    const [moved] = nextOrder.splice(fromIndex, 1);
    nextOrder.splice(toIndex, 0, moved);
    await onUpdateCollection(collectionId, { songIds: nextOrder });
  };

  // "Lieblingssongs" Dedicated Detail View
  if (showFavoritesView) {
    const totalSec = favoriteSongs.reduce((sum, s) => sum + s.durationSec, 0);
    const ownerInitial = userName.trim().charAt(0).toUpperCase() || 'R';
    return (
      <div className="-mx-4 sm:-mx-6">
        <section
          className="px-4 sm:px-8 pt-5 pb-8 space-y-6"
          style={{
            background:
              'linear-gradient(180deg, rgba(37, 99, 235, 0.45) 0%, var(--md-surface) 100%)',
          }}
        >
          <button
            type="button"
            onClick={() => onSelectFavoritesView(false)}
            className="inline-flex items-center gap-2 min-h-[40px] px-3 -ml-3 rounded-full bg-black/25 text-white text-xs font-medium hover:bg-black/40 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Zurück zur Bibliothek</span>
          </button>

          <div className="flex flex-col md:flex-row md:items-end gap-6">
            <div className="w-[180px] sm:w-[210px] aspect-square rounded-lg bg-gradient-to-br from-blue-600 via-indigo-700 to-slate-900 flex items-center justify-center shadow-2xl shrink-0">
              <Heart className="w-20 h-20 text-white fill-white" />
            </div>
            <div className="space-y-3 min-w-0">
              <p className="text-xs font-semibold text-[var(--md-on-surface)]">Playlist</p>
              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[var(--md-on-surface)] [text-wrap:balance]">
                Lieblingssongs
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--md-on-surface-variant)]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--md-on-surface)]">
                  <span className="w-5 h-5 rounded-full bg-[var(--md-primary)] text-white inline-flex items-center justify-center text-[10px] font-bold">
                    {ownerInitial}
                  </span>
                  <span>{userName}</span>
                </span>
                <span className="font-mono-tabular">
                  · {favoriteSongs.length} Titel · {formatTotalRuntime(totalSec)}
                </span>
              </div>
            </div>
          </div>
        </section>

        <div className="px-4 sm:px-8 pb-8 space-y-4">
          <div className="flex items-center gap-4 py-2">
            <button
              type="button"
              disabled={favoriteSongs.length === 0}
              onClick={() => favoriteSongs[0] && onPlaySong(favoriteSongs[0], favoriteSongs)}
              aria-label="Alle Lieblingssongs abspielen"
              className="w-14 h-14 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white hover:scale-105 active:scale-95 transition-transform shadow-lg disabled:opacity-40 shrink-0 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </button>
            {onShufflePlay && (
              <button
                type="button"
                disabled={favoriteSongs.length === 0}
                onClick={() => onShufflePlay(favoriteSongs)}
                aria-label="Lieblingssongs zufällig abspielen"
                className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] hover:scale-105 transition-all disabled:opacity-40 cursor-pointer"
              >
                <Shuffle className="w-6 h-6" />
              </button>
            )}
          </div>

          {favoriteSongs.length === 0 ? (
            <div className="py-12 px-6 text-center rounded-lg bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
              Markiere Titel mit dem Herz-Symbol, um hier deine Lieblingssongs zu sammeln.
            </div>
          ) : (
            <div>
              <div className="hidden md:grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.9fr)_auto] items-center gap-3 px-4 pb-2 mb-1 border-b border-[var(--md-outline)] dark:border-white/[0.08] text-xs font-medium text-[var(--md-on-surface-variant)]">
                <span># &nbsp;&nbsp; Titel</span>
                <span>Album</span>
                <span className="pr-2 inline-flex items-center justify-end gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dauer</span>
                </span>
              </div>
              <div className="space-y-0.5">
                {favoriteSongs.map((song, idx) => (
                  <TrackRow
                    key={song.id}
                    song={song}
                    album={albumById.get(song.albumId)}
                    index={idx}
                    compact={compactMode}
                    showAudioSpecs={showAudioSpecs}
                    isCurrent={currentSongId === song.id}
                    isPlaying={isPlaying}
                    isFavorite={true}
                    onPlayToggle={(s) => onPlaySong(s, favoriteSongs)}
                    onPlayNext={onPlayNext}
                    onAddToQueue={onAddToQueue}
                    onToggleFavorite={onToggleFavorite}
                    onAddToCollection={onAddToCollection}
                    onOpenAlbum={onOpenAlbum}
                    onOpenArtist={onOpenArtist}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Private Playlist Detail View (with rename/edit and track reordering)
  if (activeCollection) {
    const visibleSongIds = activeCollection.songIds.filter((id) => songById.has(id));
    const colSongs = visibleSongIds
      .map((id) => songById.get(id))
      .filter((s): s is Song => Boolean(s));
    const totalSec = colSongs.reduce((sum, s) => sum + s.durationSec, 0);
    const firstCover = colSongs[0]
      ? colSongs[0].coverUrl || albumById.get(colSongs[0].albumId)?.coverUrl
      : undefined;
    const ownerInitial = userName.trim().charAt(0).toUpperCase() || 'R';

    return (
      <div className="-mx-4 sm:-mx-6">
        <section
          className="px-4 sm:px-8 pt-5 pb-8 space-y-6"
          style={{
            background:
              'linear-gradient(180deg, rgba(37, 99, 235, 0.36) 0%, var(--md-surface) 100%)',
          }}
        >
          <button
            type="button"
            onClick={() => onSelectCollection(null)}
            className="inline-flex items-center gap-2 min-h-[40px] px-3 -ml-3 rounded-full bg-black/25 text-white text-xs font-medium hover:bg-black/40 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Zurück zu Playlists</span>
          </button>

          <div className="flex flex-col md:flex-row md:items-end gap-6">
            <div className="w-[180px] sm:w-[210px] shrink-0 shadow-[0_12px_32px_rgba(0,0,0,0.45)] rounded-lg overflow-hidden">
              <ArtworkCover
                src={firstCover}
                alt={activeCollection.name}
                title={activeCollection.name}
                size="xl"
              />
            </div>
            <div className="space-y-3 min-w-0 flex-1">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--md-on-surface)]">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Private Playlist</span>
              </p>

              {editingCollection ? (
                <form onSubmit={handleSaveEdit} className="space-y-2.5 max-w-lg">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Name der Playlist"
                    aria-label="Name der Playlist"
                    required
                    className="w-full min-h-[42px] px-3.5 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] text-base font-semibold text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                  />
                  <input
                    type="text"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    placeholder="Beschreibung (optional)"
                    aria-label="Beschreibung der Playlist"
                    className="w-full min-h-[40px] px-3.5 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={editSaving || !editName.trim()}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-[var(--md-primary)] text-white text-xs font-semibold hover:opacity-92 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{editSaving ? 'Speichert...' : 'Speichern'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCollection(false)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full bg-[var(--md-surface-container)] text-xs font-medium text-[var(--md-on-surface)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Abbrechen</span>
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[var(--md-on-surface)] [text-wrap:balance]">
                    {activeCollection.name}
                  </h1>
                  {activeCollection.description && (
                    <p className="text-sm text-[var(--md-on-surface-variant)] max-w-xl">
                      {activeCollection.description}
                    </p>
                  )}
                </>
              )}

              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--md-on-surface-variant)]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--md-on-surface)]">
                  <span className="w-5 h-5 rounded-full bg-[var(--md-primary)] text-white inline-flex items-center justify-center text-[10px] font-bold">
                    {ownerInitial}
                  </span>
                  <span>{userName}</span>
                </span>
                <span className="font-mono-tabular">
                  · {colSongs.length} Titel · {formatTotalRuntime(totalSec)}
                </span>
              </div>
            </div>
          </div>
        </section>

        <div className="px-4 sm:px-8 pb-8 space-y-4">
          <div className="flex flex-wrap items-center gap-3 py-2">
            <button
              type="button"
              disabled={colSongs.length === 0}
              onClick={() => colSongs[0] && onPlaySong(colSongs[0], colSongs)}
              aria-label={`Playlist abspielen: ${activeCollection.name}`}
              className="w-14 h-14 flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white hover:scale-105 active:scale-95 transition-transform shadow-lg disabled:opacity-40 shrink-0 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </button>
            {onShufflePlay && (
              <button
                type="button"
                disabled={colSongs.length === 0}
                onClick={() => onShufflePlay(colSongs)}
                aria-label="Playlist zufällig abspielen"
                className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] hover:scale-105 transition-all disabled:opacity-40 cursor-pointer"
              >
                <Shuffle className="w-6 h-6" />
              </button>
            )}
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={handleStartEdit}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-[var(--md-surface-container)] text-[var(--md-on-surface)] text-xs font-medium hover:bg-[var(--md-surface-container-high)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Bearbeiten</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteCollection(activeCollection.id);
                  onSelectCollection(null);
                }}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-[var(--md-surface-container)] text-red-600 dark:text-red-400 text-xs font-medium hover:bg-red-500/10 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Löschen</span>
              </button>
            </div>
          </div>

          {colSongs.length === 0 ? (
            <div className="py-12 px-6 text-center rounded-lg bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
              Diese Playlist enthält noch keine Titel. Nutze die Titelsuche unten oder das Plus-Symbol neben einem Song.
            </div>
          ) : (
            <div>
              <div className="hidden md:grid grid-cols-[minmax(0,2.4fr)_minmax(0,0.9fr)_auto] items-center gap-3 px-4 pb-2 mb-1 border-b border-[var(--md-outline)] dark:border-white/[0.08] text-xs font-medium text-[var(--md-on-surface-variant)]">
                <span># &nbsp;&nbsp; Titel</span>
                <span>Album</span>
                <span className="pr-2 inline-flex items-center justify-end gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dauer</span>
                </span>
              </div>
              <div className="space-y-0.5">
                {colSongs.map((song, idx) => (
                  <TrackRow
                    key={song.id}
                    song={song}
                    album={albumById.get(song.albumId)}
                    index={idx}
                    compact={compactMode}
                    showAudioSpecs={showAudioSpecs}
                    isCurrent={currentSongId === song.id}
                    isPlaying={isPlaying}
                    isFavorite={favoriteSet.has(song.id)}
                    onPlayToggle={(s) => onPlaySong(s, colSongs)}
                    onPlayNext={onPlayNext}
                    onAddToQueue={onAddToQueue}
                    onToggleFavorite={onToggleFavorite}
                    onRemoveFromCollection={(s) => onRemoveSongFromCollection(activeCollection.id, s.id)}
                    onOpenAlbum={onOpenAlbum}
                    onOpenArtist={onOpenArtist}
                    onMoveUp={
                      idx > 0
                        ? () => void handleMovePlaylistSong(activeCollection.id, visibleSongIds, idx, idx - 1)
                        : undefined
                    }
                    onMoveDown={
                      idx < colSongs.length - 1
                        ? () => void handleMovePlaylistSong(activeCollection.id, visibleSongIds, idx, idx + 1)
                        : undefined
                    }
                  />
                ))}
              </div>
            </div>
          )}

          {/* Live Track Search to Add Songs Directly */}
          {(() => {
            const visibleSet = new Set(visibleSongIds);
            const q = playlistAddQuery.trim().toLowerCase();
            const searchMatches = q
              ? songs
                  .filter((song) => {
                    const albTitle = albumById.get(song.albumId)?.title.toLowerCase() ?? '';
                    return (
                      song.title.toLowerCase().includes(q) ||
                      song.artist.toLowerCase().includes(q) ||
                      albTitle.includes(q)
                    );
                  })
                  .slice(0, 12)
              : [];

            return (
              <section className="pt-4 border-t border-[var(--md-outline)] dark:border-white/[0.08] space-y-3">
                <h2 className="font-display text-base font-bold text-[var(--md-on-surface)]">
                  Titel suchen &amp; hinzufügen
                </h2>
                <div className="relative max-w-md">
                  <Search
                    className="w-4 h-4 text-[var(--md-on-surface-variant)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={playlistAddQuery}
                    onChange={(e) => setPlaylistAddQuery(e.target.value)}
                    placeholder="Nach Titel, Interpret oder Album suchen..."
                    aria-label="Titel für Playlist suchen"
                    className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                  />
                </div>

                {q && (
                  searchMatches.length === 0 ? (
                    <p className="text-xs text-[var(--md-on-surface-variant)] py-3">
                      Keine passenden Titel für „{playlistAddQuery.trim()}“ gefunden.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--md-outline)] border border-[var(--md-outline)] rounded-xl bg-[var(--md-surface-container-low)] overflow-hidden">
                      {searchMatches.map((song) => {
                        const alb = albumById.get(song.albumId);
                        const alreadyIn = visibleSet.has(song.id);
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
                            {alreadyIn ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                                <Check className="w-3.5 h-3.5" />
                                <span>Enthalten</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdateCollection(activeCollection.id, {
                                    songIds: [...visibleSongIds, song.id],
                                  })
                                }
                                className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[var(--md-on-surface)] text-[var(--md-canvas)] hover:opacity-90 text-xs font-medium shrink-0 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Hinzufügen</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )
                )}
              </section>
            );
          })()}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-9 pt-4 sm:pt-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--md-on-surface)]">
            Playlists & Favoriten
          </h1>
          <p className="text-sm text-[var(--md-on-surface-variant)]">
            Organisiere deine favorisierten Titel in privaten Playlists.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <FolderPlus className="w-4 h-4" />
          <span>Neue Playlist</span>
        </button>
      </div>

      {/* Create Collection Inline Panel */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          className="p-6 rounded-lg bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] space-y-4 max-w-xl"
        >
          <h2 className="font-display text-base font-semibold text-[var(--md-on-surface)]">
            Private Playlist erstellen
          </h2>
          {formError && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
              {formError}
            </p>
          )}
          <div className="space-y-1.5">
            <label htmlFor="new-collection-name" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
              Name der Playlist
            </label>
            <input
              id="new-collection-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="z. B. Abend-Fokus"
              className="w-full min-h-[44px] px-3.5 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="new-collection-desc" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
              Notiz (optional)
            </label>
            <input
              id="new-collection-desc"
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Wofür ist diese Playlist gedacht?"
              className="w-full min-h-[44px] px-3.5 rounded-lg bg-[var(--md-surface)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
            />
          </div>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 py-2 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Speichert...' : 'Playlist anlegen'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setFormError(null);
              }}
              className="min-h-[44px] px-4 py-2 rounded-full text-sm font-medium text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)] cursor-pointer"
            >
              Abbrechen
            </button>
          </div>
        </form>
      )}

      {/* Library Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onSelectFavoritesView(true)}
          className="text-left p-4 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container-high)] transition-colors cursor-pointer"
        >
          <p className="text-xs text-[var(--md-on-surface-variant)]">Favoriten</p>
          <p className="font-display font-mono-tabular text-2xl font-bold text-[var(--md-on-surface)] mt-1">
            {favoriteSongs.length}
          </p>
        </button>
        <div className="p-4 rounded-lg bg-[var(--md-surface-container-low)]">
          <p className="text-xs text-[var(--md-on-surface-variant)]">Private Playlists</p>
          <p className="font-display font-mono-tabular text-2xl font-bold text-[var(--md-on-surface)] mt-1">
            {collections.length}
          </p>
        </div>
        <div className="p-4 rounded-lg bg-[var(--md-surface-container-low)]">
          <p className="text-xs text-[var(--md-on-surface-variant)]">Wiedergaben</p>
          <p className="font-display font-mono-tabular text-2xl font-bold text-[var(--md-on-surface)] mt-1">
            {totalPlays}
          </p>
        </div>
      </section>

      {/* Private Collections Grid */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-[var(--md-on-surface)]">
          Private Playlists
        </h2>
        {collections.length === 0 ? (
          <div className="py-10 px-6 text-center rounded-lg bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
            Du hast noch keine privaten Playlists angelegt.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {collections.map((col) => {
              const colSongs = col.songIds
                .map((id) => songById.get(id))
                .filter((s): s is Song => Boolean(s));
              const coverSrc = colSongs[0]
                ? colSongs[0].coverUrl || albumById.get(colSongs[0].albumId)?.coverUrl
                : undefined;

              return (
                <div
                  key={col.id}
                  className="group flex items-center gap-4 p-3.5 rounded-lg bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container-high)] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onSelectCollection(col.id)}
                    className="flex items-center gap-3.5 flex-1 min-w-0 text-left focus-visible:outline-2 focus-visible:outline-[var(--md-primary)] rounded cursor-pointer"
                  >
                    <ArtworkCover
                      src={coverSrc}
                      alt={col.name}
                      title={col.name}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-display font-semibold text-base text-[var(--md-on-surface)] truncate">
                        {col.name}
                      </p>
                      <p className="text-xs text-[var(--md-on-surface-variant)] truncate mt-0.5">
                        Privat · {colSongs.length} Titel
                      </p>
                      {col.description && (
                        <p className="text-xs text-[var(--md-on-surface-variant)] truncate mt-0.5 opacity-80">
                          {col.description}
                        </p>
                      )}
                    </div>
                  </button>

                  {colSongs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onPlaySong(colSongs[0], colSongs)}
                      aria-label={`Playlist abspielen: ${col.name}`}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-[var(--md-primary)] text-white opacity-90 group-hover:opacity-100 hover:scale-105 transition-all shrink-0 cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Favorited Songs Section */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-xl font-bold text-[var(--md-on-surface)]">
            Favorisierte Titel ({favoriteSongs.length})
          </h2>
          {favoriteSongs.length > 0 && (
            <button
              type="button"
              onClick={() => onPlaySong(favoriteSongs[0], favoriteSongs)}
              className="text-xs font-medium text-[var(--md-primary-text)] hover:underline min-h-[44px] px-2 cursor-pointer"
            >
              Alle Favoriten abspielen
            </button>
          )}
        </div>

        {favoriteSongs.length === 0 ? (
          <div className="py-10 px-6 text-center rounded-lg bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
            Markiere Titel mit dem Herz-Symbol, um hier deine persönliche Favoritenliste aufzubauen.
          </div>
        ) : (
          <div className="space-y-0.5">
            {favoriteSongs.map((song, idx) => (
              <TrackRow
                key={song.id}
                song={song}
                album={albumById.get(song.albumId)}
                index={idx}
                compact={compactMode}
                showAudioSpecs={showAudioSpecs}
                isCurrent={currentSongId === song.id}
                isPlaying={isPlaying}
                isFavorite={true}
                onPlayToggle={(s) => onPlaySong(s, favoriteSongs)}
                onPlayNext={onPlayNext}
                onAddToQueue={onAddToQueue}
                onToggleFavorite={onToggleFavorite}
                onAddToCollection={onAddToCollection}
                onOpenAlbum={onOpenAlbum}
                onOpenArtist={onOpenArtist}
              />
            ))}
          </div>
        )}
      </section>

      {/* User Song Upload Requests Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="font-display text-xl font-bold text-[var(--md-on-surface)]">
              Meine Song-Anfragen ({songRequests.length})
            </h2>
            <p className="text-xs text-[var(--md-on-surface-variant)]">
              Verfolge, welche gewünschten Titel bereits vom Admin-Team geprüft oder hochgeladen wurden.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSongRequest}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-[var(--md-surface-container)] text-xs font-medium text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-high)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Inbox className="w-4 h-4 text-[var(--md-primary-text)]" />
            <span>Neuen Song anfragen</span>
          </button>
        </div>

        {songRequests.length === 0 ? (
          <div className="py-10 px-6 text-center rounded-lg bg-[var(--md-surface-container-low)] text-sm text-[var(--md-on-surface-variant)]">
            Du hast noch keine Song-Anfragen eingereicht.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {songRequests.map((req) => {
              const StatusIcon = REQUEST_STATUS_ICON[req.status];
              return (
                <div
                  key={req.id}
                  className="flex items-start justify-between gap-3 p-4 rounded-lg bg-[var(--md-surface-container-low)] border border-[var(--md-outline)]"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium text-sm text-[var(--md-on-surface)] truncate">
                      {req.title} · {req.artist}
                    </p>
                    {req.albumHint && (
                      <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                        {req.albumHint}
                      </p>
                    )}
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--md-on-surface)] pt-0.5">
                      <StatusIcon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          req.status === 'rejected'
                            ? 'text-red-500 dark:text-red-400'
                            : req.status === 'uploaded'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-[var(--md-primary-text)]'
                        }`}
                      />
                      <span>{getSongRequestStatusLabel(req.status)}</span>
                    </p>
                    {req.adminNote && (
                      <p className="text-xs text-[var(--md-on-surface-variant)]">
                        Hinweis: {req.adminNote}
                      </p>
                    )}
                  </div>

                  {req.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => onCancelSongRequest(req.id)}
                      className="min-h-[38px] px-3 rounded-lg text-xs font-medium text-[var(--md-on-surface-variant)] hover:bg-red-500/10 hover:text-red-500 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Zurückziehen
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
