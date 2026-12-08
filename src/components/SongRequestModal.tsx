import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock3, Send, X, XCircle } from 'lucide-react';
import type { SongRequest, SongRequestStatus } from '../types';
import { getSongRequestStatusLabel, validateSongRequestInput } from '../utils/songRequests';

interface SongRequestModalProps {
  open: boolean;
  initialQuery?: string;
  myRequests: SongRequest[];
  onClose: () => void;
  onSubmit: (payload: {
    title: string;
    artist: string;
    albumHint: string;
    genre: string;
    referenceUrl: string;
    note: string;
  }) => Promise<void>;
  onCancelRequest: (requestId: string) => Promise<void>;
}

const STATUS_ICON: Record<SongRequestStatus, React.ComponentType<{ className?: string }>> = {
  pending: Clock3,
  approved: CheckCircle2,
  uploaded: CheckCircle2,
  rejected: XCircle,
};

export const SongRequestModal: React.FC<SongRequestModalProps> = ({
  open,
  initialQuery = '',
  myRequests,
  onClose,
  onSubmit,
  onCancelRequest,
}) => {
  const [title, setTitle] = useState(initialQuery);
  const [artist, setArtist] = useState('');
  const [albumHint, setAlbumHint] = useState('');
  const [genre, setGenre] = useState('Ambient');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle(initialQuery);
      setError(null);
      setSuccessMsg(null);
    }
  }, [open, initialQuery]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateSongRequestInput({ title, artist });
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      await onSubmit({
        title: title.trim(),
        artist: artist.trim(),
        albumHint: albumHint.trim(),
        genre: genre.trim(),
        referenceUrl: referenceUrl.trim(),
        note: note.trim(),
      });
      setSuccessMsg(`Anfrage für „${title.trim()}“ an das Admin-Team gesendet.`);
      setTitle('');
      setArtist('');
      setAlbumHint('');
      setReferenceUrl('');
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anfrage konnte nicht gesendet werden.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="song-request-modal-title"
    >
      <div className="w-full sm:max-w-xl glass-panel rounded-t-3xl sm:rounded-3xl p-6 space-y-5 shadow-2xl border border-[var(--md-outline)] max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1.5 bg-[var(--md-outline)] rounded-full mx-auto sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="song-request-modal-title" className="font-display text-xl font-bold text-[var(--md-on-surface)]">
              Song zum Hochladen anfragen
            </h2>
            <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
              Fehlt ein Titel im Katalog? Sende dem Admin-Team einen Wunsch.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Anfrage-Dialog schließen"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <p className="text-xs font-medium text-red-500 dark:text-red-400" role="alert">
              {error}
            </p>
          )}
          {successMsg && (
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400" role="status">
              {successMsg}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="req-title" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                Songtitel *
              </label>
              <input
                id="req-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="z. B. Polarlichter"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="req-artist" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                Interpret *
              </label>
              <input
                id="req-artist"
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="Künstlername"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="req-album" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                Album / Veröffentlichung (optional)
              </label>
              <input
                id="req-album"
                type="text"
                value={albumHint}
                onChange={(e) => setAlbumHint(e.target.value)}
                placeholder="z. B. Winter Session"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="req-genre" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                Genre
              </label>
              <input
                id="req-genre"
                type="text"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                placeholder="Ambient, Electronic, Indie..."
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="req-url" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
              Referenz-Link (optional)
            </label>
            <input
              id="req-url"
              type="url"
              value={referenceUrl}
              onChange={(e) => setReferenceUrl(e.target.value)}
              placeholder="https://..."
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="req-note" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
              Notiz ans Admin-Team (optional)
            </label>
            <input
              id="req-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Warum passt der Titel gut in den Katalog?"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-full text-sm font-medium text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
            >
              Schließen
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Sendet...' : 'Anfrage absenden'}</span>
            </button>
          </div>
        </form>

        {myRequests.length > 0 && (
          <div className="pt-4 border-t border-[var(--md-outline)] space-y-2.5">
            <h3 className="text-xs font-semibold text-[var(--md-on-surface-variant)]">
              Deine bisherigen Anfragen ({myRequests.length})
            </h3>
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {myRequests.map((req) => {
                const StatusIcon = STATUS_ICON[req.status];
                return (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-[var(--md-surface-container-low)]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--md-on-surface)] truncate">
                        {req.title} · {req.artist}
                      </p>
                      <p className="inline-flex items-center gap-1.5 text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                        <StatusIcon className="w-3.5 h-3.5 text-[var(--md-primary-text)]" />
                        <span>{getSongRequestStatusLabel(req.status)}</span>
                        {req.adminNote && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{req.adminNote}</span>
                          </>
                        )}
                      </p>
                    </div>
                    {req.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => onCancelRequest(req.id)}
                        className="min-h-[36px] px-3 rounded-xl text-xs font-medium text-[var(--md-on-surface-variant)] hover:bg-red-500/10 hover:text-red-500 shrink-0"
                      >
                        Zurückziehen
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
