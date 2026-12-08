import React, { useState } from 'react';
import { Check, Moon, ShieldCheck, Sun, User as UserIcon, X } from 'lucide-react';
import type { User } from '../types';

interface AccountModalProps {
  open: boolean;
  currentUser: User;
  users: User[];
  availableGenres: string[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onClose: () => void;
  onSwitchUser: (userId: string) => Promise<void>;
  onSavePreferences: (preferredGenres: string[]) => Promise<void>;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  currentUser,
  users,
  availableGenres,
  darkMode,
  onToggleDarkMode,
  onClose,
  onSwitchUser,
  onSavePreferences,
}) => {
  const [selectedGenres, setSelectedGenres] = useState<string[]>(currentUser.preferredGenres);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const toggleGenre = (genre: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  };

  const handleSavePrefs = async () => {
    setSaving(true);
    try {
      await onSavePreferences(selectedGenres);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="w-full sm:max-w-lg glass-panel rounded-t-3xl sm:rounded-3xl p-6 space-y-6 shadow-2xl border border-[var(--md-outline)] max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1.5 bg-[var(--md-outline)] rounded-full mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-4">
          <h2 id="account-modal-title" className="font-display text-lg font-semibold text-[var(--md-on-surface)]">
            Konto & Geschmacksprofil
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Konto-Einstellungen schließen"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Theme Switch */}
        <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--md-surface-container-low)]">
          <div>
            <p className="text-sm font-medium text-[var(--md-on-surface)]">Erscheinungsbild</p>
            <p className="text-xs text-[var(--md-on-surface-variant)]">
              {darkMode ? 'Dunkler Modus aktiv' : 'Heller Modus aktiv'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full bg-[var(--md-surface)] border border-[var(--md-outline)] text-xs font-medium text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)]"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{darkMode ? 'Hell aktivieren' : 'Dunkel aktivieren'}</span>
          </button>
        </div>

        {/* Taste Preferences */}
        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--md-on-surface)]">
              Bevorzugte Genres ({currentUser.name})
            </h3>
            <p className="text-xs text-[var(--md-on-surface-variant)]">
              Wähle Richtungen für deine personalisierten Playlists.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {availableGenres.map((genre) => {
              const active = selectedGenres.includes(genre);
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => toggleGenre(genre)}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--md-primary)] text-white'
                      : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)]'
                  }`}
                >
                  {active && <Check className="w-3.5 h-3.5" />}
                  <span>{genre}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleSavePrefs}
            className="min-h-[44px] px-5 rounded-full bg-[var(--md-on-surface)] text-[var(--md-surface)] text-xs font-medium hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Speichert...' : 'Geschmacksprofil speichern'}
          </button>
        </div>

        {/* Account Switcher */}
        <div className="space-y-2.5 pt-4 border-t border-[var(--md-outline)]">
          <h3 className="text-sm font-semibold text-[var(--md-on-surface)]">
            Profil wechseln
          </h3>
          <div className="space-y-2">
            {users.map((user) => {
              const isCurrent = user.id === currentUser.id;
              const isSuspended = user.status === 'suspended';
              return (
                <button
                  key={user.id}
                  type="button"
                  disabled={isSuspended}
                  onClick={async () => {
                    await onSwitchUser(user.id);
                    onClose();
                  }}
                  className={`w-full min-h-[54px] flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl text-left transition-colors ${
                    isCurrent
                      ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)]'
                      : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)] disabled:opacity-45'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-[var(--md-surface)] flex items-center justify-center shrink-0">
                      {user.role === 'admin' ? (
                        <ShieldCheck className="w-4 h-4 text-[var(--md-primary-text)]" />
                      ) : (
                        <UserIcon className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{user.name}</p>
                      <p className="text-xs opacity-75 truncate">
                        {user.role === 'admin' ? 'Administrator' : 'Hörer'} · {user.email}
                        {isSuspended ? ' · Deaktiviert' : ''}
                      </p>
                    </div>
                  </div>
                  {isCurrent && <Check className="w-4 h-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
