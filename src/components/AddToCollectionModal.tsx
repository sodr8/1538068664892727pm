import React, { useState } from 'react';
import { Check, FolderPlus, Lock, Plus, X } from 'lucide-react';
import type { Collection, Song } from '../types';

interface AddToCollectionModalProps {
  song: Song | null;
  collections: Collection[];
  onClose: () => void;
  onToggleSongInCollection: (collection: Collection, songId: string) => Promise<void>;
  onCreateAndAdd: (name: string, songId: string) => Promise<void>;
}

export const AddToCollectionModal: React.FC<AddToCollectionModalProps> = ({
  song,
  collections,
  onClose,
  onToggleSongInCollection,
  onCreateAndAdd,
}) => {
  const [quickName, setQuickName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!song) return null;

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickName.trim()) {
      setError('Bitte einen Playlist-Namen eingeben.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCreateAndAdd(quickName.trim(), song.id);
      setQuickName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Konnte Playlist nicht anlegen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-to-col-title"
    >
      <div className="w-full sm:max-w-md glass-panel rounded-t-3xl sm:rounded-3xl p-6 space-y-5 shadow-2xl border border-[var(--md-outline)]">
        <div className="w-10 h-1.5 bg-[var(--md-outline)] rounded-full mx-auto sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="add-to-col-title" className="font-display text-lg font-semibold text-[var(--md-on-surface)]">
              Zu Playlist hinzufügen
            </h2>
            <p className="text-xs text-[var(--md-on-surface-variant)] truncate mt-0.5">
              {song.title} · {song.artist}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dialog schließen"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
          {collections.length === 0 ? (
            <p className="text-sm text-[var(--md-on-surface-variant)] py-4 text-center">
              Noch keine Playlists vorhanden. Erstelle unten deine erste private Playlist.
            </p>
          ) : (
            collections.map((col) => {
              const contains = col.songIds.includes(song.id);
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => onToggleSongInCollection(col, song.id)}
                  className={`w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl transition-colors text-left ${
                    contains
                      ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)]'
                      : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{col.name}</p>
                    <p className="text-xs opacity-75 inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      <span>Privat · {col.songIds.length} Titel</span>
                    </p>
                  </div>
                  <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0">
                    {contains ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4 opacity-70" />}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <form onSubmit={handleQuickCreate} className="pt-3 border-t border-[var(--md-outline)] space-y-2">
          {error && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              placeholder="Neue private Playlist..."
              aria-label="Name der neuen privaten Playlist"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
            />
            <button
              type="submit"
              disabled={busy}
              aria-label="Playlist erstellen und Titel hinzufügen"
              className="min-h-[44px] px-4 rounded-xl bg-[var(--md-primary)] text-white text-sm font-medium inline-flex items-center gap-1.5 hover:opacity-92 disabled:opacity-50 shrink-0"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Erstellen</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
