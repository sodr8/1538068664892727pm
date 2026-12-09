import React, { useEffect, useState } from 'react';
import { Check, KeyRound, LogIn, LogOut, Moon, ShieldCheck, Sun, User as UserIcon, X } from 'lucide-react';
import type { User } from '../types';

interface AccountModalProps {
  open: boolean;
  currentUser: User | null;
  requiresAdminSetup: boolean;
  availableGenres: string[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onClose: () => void;
  onLogin: (identifier: string, password: string) => Promise<void>;
  onSetupAdmin: (username: string, email: string, password: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onSavePreferences: (preferredGenres: string[]) => Promise<void>;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  currentUser,
  requiresAdminSetup,
  availableGenres,
  darkMode,
  onToggleDarkMode,
  onClose,
  onLogin,
  onSetupAdmin,
  onLogout,
  onSavePreferences,
}) => {
  const [selectedGenres, setSelectedGenres] = useState<string[]>(currentUser?.preferredGenres ?? []);
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Login form state
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // First-run Admin Setup state
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupEmail, setSetupEmail] = useState('admin@pizzaschleppa.local');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedGenres(currentUser?.preferredGenres ?? []);
    setAuthError(null);
  }, [currentUser, open]);

  if (!open) return null;

  const toggleGenre = (genre: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  };

  const handleSavePrefs = async () => {
    setSavingPrefs(true);
    try {
      await onSavePreferences(selectedGenres);
      onClose();
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!identifier.trim() || !loginPassword) {
      setAuthError('Bitte Benutzername oder E-Mail und Passwort eingeben.');
      return;
    }
    setAuthSubmitting(true);
    try {
      await onLogin(identifier.trim(), loginPassword);
      setLoginPassword('');
      onClose();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (setupUsername.trim().length < 2) {
      setAuthError('Der Admin-Benutzername muss mindestens 2 Zeichen lang sein.');
      return;
    }
    if (setupPassword.length < 8) {
      setAuthError('Das Passwort muss mindestens 8 Zeichen lang sein.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setAuthError('Die Passwörter stimmen nicht überein.');
      return;
    }
    setAuthSubmitting(true);
    try {
      await onSetupAdmin(setupUsername.trim(), setupEmail.trim(), setupPassword);
      setSetupPassword('');
      setSetupConfirm('');
      onClose();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Einrichtung fehlgeschlagen.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const modalTitle = !currentUser
    ? requiresAdminSetup
      ? 'Administrator-Konto einrichten'
      : 'Anmelden'
    : 'Konto & Geschmacksprofil';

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
            {modalTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Konto-Fenster schließen"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* First-Run Admin Setup OR Standard Credential Login when logged out */}
        {!currentUser && requiresAdminSetup && (
          <form onSubmit={handleSetupSubmit} className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] text-xs leading-relaxed">
              Es ist noch kein Administrator-Passwort über die Server-Umgebung (<code className="font-mono-tabular">ADMIN_PASSWORD</code>) hinterlegt. Richte jetzt das initiale Admin-Konto ein.
            </div>

            {authError && (
              <p role="alert" className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-600 dark:text-red-300">
                {authError}
              </p>
            )}

            <div className="space-y-1">
              <label htmlFor="setup-admin-user" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                Admin-Benutzername *
              </label>
              <input
                id="setup-admin-user"
                type="text"
                required
                minLength={2}
                value={setupUsername}
                onChange={(e) => setSetupUsername(e.target.value)}
                autoComplete="username"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="setup-admin-email" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                E-Mail-Adresse (optional)
              </label>
              <input
                id="setup-admin-email"
                type="email"
                value={setupEmail}
                onChange={(e) => setSetupEmail(e.target.value)}
                autoComplete="email"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="setup-admin-password" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                  Passwort (min. 8 Zeichen) *
                </label>
                <input
                  id="setup-admin-password"
                  type="password"
                  required
                  minLength={8}
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  autoComplete="new-password"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="setup-admin-confirm" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                  Passwort bestätigen *
                </label>
                <input
                  id="setup-admin-confirm"
                  type="password"
                  required
                  minLength={8}
                  value={setupConfirm}
                  onChange={(e) => setSetupConfirm(e.target.value)}
                  autoComplete="new-password"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              <span>{authSubmitting ? 'Wird eingerichtet...' : 'Admin-Konto anlegen & anmelden'}</span>
            </button>
          </form>
        )}

        {!currentUser && !requiresAdminSetup && (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <p className="text-xs text-[var(--md-on-surface-variant)] leading-relaxed">
              Melde dich mit deinem Benutzernamen oder deiner E-Mail-Adresse an, um Playlists, Favoriten, Song-Anfragen oder das Admin-Studio zu nutzen.
            </p>

            {authError && (
              <p role="alert" className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-600 dark:text-red-300">
                {authError}
              </p>
            )}

            <div className="space-y-1">
              <label htmlFor="login-identifier" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                Benutzername oder E-Mail
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="login-password" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                Passwort
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                autoComplete="current-password"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
              />
            </div>

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              <span>{authSubmitting ? 'Anmeldung läuft...' : 'Anmelden'}</span>
            </button>
          </form>
        )}

        {/* Authenticated User Details & Preferences */}
        {currentUser && (
          <>
            <div className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--md-surface-container-low)]">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-full bg-[var(--md-surface)] flex items-center justify-center shrink-0">
                  {currentUser.role === 'admin' ? (
                    <ShieldCheck className="w-5 h-5 text-[var(--md-primary-text)]" />
                  ) : (
                    <UserIcon className="w-5 h-5" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--md-on-surface)] truncate">
                    {currentUser.name}
                  </p>
                  <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                    {currentUser.role === 'admin' ? 'Administrator' : 'Hörer'} · {currentUser.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await onLogout();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-[var(--md-surface)] border border-[var(--md-outline)] text-xs font-medium text-[var(--md-on-surface)] hover:bg-red-500/10 hover:text-red-500 whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Abmelden</span>
              </button>
            </div>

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
                disabled={savingPrefs}
                onClick={handleSavePrefs}
                className="min-h-[44px] px-5 rounded-full bg-[var(--md-on-surface)] text-[var(--md-surface)] text-xs font-medium hover:opacity-90 disabled:opacity-50"
              >
                {savingPrefs ? 'Speichert...' : 'Geschmacksprofil speichern'}
              </button>
            </div>
          </>
        )}

        {/* Theme Switch */}
        <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--md-surface-container-low)] border-t border-[var(--md-outline)]">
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
      </div>
    </div>
  );
};
