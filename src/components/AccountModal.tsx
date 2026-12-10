import React, { useEffect, useState } from 'react';
import {
  Check,
  KeyRound,
  LogIn,
  LogOut,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  User as UserIcon,
  Volume2,
  X,
} from 'lucide-react';
import type { User, UserSettings } from '../types';

interface AccountModalProps {
  open: boolean;
  currentUser: User | null;
  requiresAdminSetup: boolean;
  darkMode: boolean;
  onToggleDarkMode: (nextDark: boolean) => void;
  onClose: () => void;
  onLogin: (identifier: string, password: string) => Promise<void>;
  onSetupAdmin: (username: string, email: string, password: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onSaveAccountSettings: (payload: {
    name?: string;
    currentPassword?: string;
    newPassword?: string;
    settings?: Partial<UserSettings>;
  }) => Promise<void>;
}

const DEFAULT_SETTINGS: UserSettings = {
  theme: 'dark',
  autoplay: true,
  defaultVolume: 0.85,
  defaultShuffle: false,
  defaultRepeat: false,
  compactMode: false,
  showAudioSpecs: true,
};

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  currentUser,
  requiresAdminSetup,
  darkMode,
  onToggleDarkMode,
  onClose,
  onLogin,
  onSetupAdmin,
  onLogout,
  onSaveAccountSettings,
}) => {
  const [section, setSection] = useState<'settings' | 'account'>('settings');
  const [settingsDraft, setSettingsDraft] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  // Account profile & password change state
  const [nameDraft, setNameDraft] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingAccount, setSavingAccount] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Fallback Auth Form state (when logged out)
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupEmail, setSetupEmail] = useState('admin@pizzaschleppa.local');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    setAuthError(null);
    if (currentUser) {
      const s = currentUser.settings ?? DEFAULT_SETTINGS;
      setSettingsDraft({
        theme: s.theme ?? (darkMode ? 'dark' : 'light'),
        autoplay: s.autoplay ?? true,
        defaultVolume: typeof s.defaultVolume === 'number' ? s.defaultVolume : 0.85,
        defaultShuffle: s.defaultShuffle ?? false,
        defaultRepeat: s.defaultRepeat ?? false,
        compactMode: s.compactMode ?? false,
        showAudioSpecs: s.showAudioSpecs ?? true,
      });
      setNameDraft(currentUser.name);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    }
  }, [currentUser, open, darkMode]);

  if (!open) return null;

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setSavingSettings(true);
    setFeedback(null);
    try {
      await onSaveAccountSettings({ settings: settingsDraft });
      setFeedback({ type: 'ok', text: 'Einstellungen gespeichert.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Einstellungen konnten nicht gespeichert werden.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveProfileAndPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setFeedback(null);

    const trimmedName = nameDraft.trim();
    if (trimmedName.length < 2) {
      setFeedback({ type: 'err', text: 'Der Anzeigename muss mindestens 2 Zeichen lang sein.' });
      return;
    }

    if (newPassword || currentPassword || confirmNewPassword) {
      if (!currentPassword) {
        setFeedback({ type: 'err', text: 'Bitte aktuelles Passwort eingeben.' });
        return;
      }
      if (newPassword.length < 8) {
        setFeedback({ type: 'err', text: 'Das neue Passwort muss mindestens 8 Zeichen lang sein.' });
        return;
      }
      if (newPassword !== confirmNewPassword) {
        setFeedback({ type: 'err', text: 'Die neuen Passwörter stimmen nicht überein.' });
        return;
      }
    }

    setSavingAccount(true);
    try {
      await onSaveAccountSettings({
        name: trimmedName !== currentUser.name ? trimmedName : undefined,
        ...(newPassword ? { currentPassword, newPassword } : {}),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setFeedback({ type: 'ok', text: 'Kontodaten aktualisiert.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Kontodaten konnten nicht aktualisiert werden.',
      });
    } finally {
      setSavingAccount(false);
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
    : 'Konto & Einstellungen';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="w-full sm:max-w-xl glass-panel rounded-t-3xl sm:rounded-3xl p-6 space-y-5 shadow-2xl border border-[var(--md-outline)] max-h-[90vh] overflow-y-auto spotify-scroll">
        <div className="w-10 h-1.5 bg-[var(--md-outline)] rounded-full mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-4">
          <h2 id="account-modal-title" className="font-display text-lg font-semibold text-[var(--md-on-surface)]">
            {modalTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Einstellungen schließen"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!currentUser && requiresAdminSetup && (
          <form onSubmit={handleSetupSubmit} className="space-y-4">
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

        {currentUser && (
          <>
            {/* User Header Card */}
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

            {/* Section Tabs */}
            <div className="flex items-center gap-1.5 p-1 bg-[var(--md-surface-container-low)] rounded-full">
              <button
                type="button"
                onClick={() => {
                  setSection('settings');
                  setFeedback(null);
                }}
                className={`flex-1 inline-flex items-center justify-center gap-2 min-h-[38px] px-4 rounded-full text-xs font-medium transition-colors ${
                  section === 'settings'
                    ? 'bg-[var(--md-surface)] text-[var(--md-on-surface)] shadow-sm'
                    : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Wiedergabe &amp; Darstellung</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSection('account');
                  setFeedback(null);
                }}
                className={`flex-1 inline-flex items-center justify-center gap-2 min-h-[38px] px-4 rounded-full text-xs font-medium transition-colors ${
                  section === 'account'
                    ? 'bg-[var(--md-surface)] text-[var(--md-on-surface)] shadow-sm'
                    : 'text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Konto &amp; Passwort</span>
              </button>
            </div>

            {feedback && (
              <div
                role="status"
                className={`px-3.5 py-2.5 rounded-xl text-xs border ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/10 border-red-500/25 text-red-600 dark:text-red-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {section === 'settings' ? (
              <form onSubmit={handleSaveSettings} className="space-y-4">
                {/* Theme Selector */}
                <div className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[var(--md-on-surface)]">Erscheinungsbild</p>
                    <p className="text-xs text-[var(--md-on-surface-variant)]">
                      Farbschema für deine Oberfläche festlegen.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 p-1 rounded-full bg-[var(--md-surface)] border border-[var(--md-outline)] self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsDraft((prev) => ({ ...prev, theme: 'dark' }));
                        onToggleDarkMode(true);
                      }}
                      className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full text-xs font-medium transition-colors ${
                        settingsDraft.theme === 'dark'
                          ? 'bg-[var(--md-primary)] text-white'
                          : 'text-[var(--md-on-surface-variant)]'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      <span>Dunkel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsDraft((prev) => ({ ...prev, theme: 'light' }));
                        onToggleDarkMode(false);
                      }}
                      className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full text-xs font-medium transition-colors ${
                        settingsDraft.theme === 'light'
                          ? 'bg-[var(--md-primary)] text-white'
                          : 'text-[var(--md-on-surface-variant)]'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      <span>Hell</span>
                    </button>
                  </div>
                </div>

                {/* Default Volume */}
                <div className="p-4 rounded-2xl bg-[var(--md-surface-container-low)] space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="setting-default-vol" className="text-sm font-medium text-[var(--md-on-surface)]">
                      Standard-Lautstärke beim Start
                    </label>
                    <span className="font-mono-tabular text-xs font-semibold text-[var(--md-primary-text)]">
                      {Math.round(settingsDraft.defaultVolume * 100)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Volume2 className="w-4 h-4 text-[var(--md-on-surface-variant)] shrink-0" />
                    <input
                      id="setting-default-vol"
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={settingsDraft.defaultVolume}
                      onChange={(e) =>
                        setSettingsDraft((prev) => ({
                          ...prev,
                          defaultVolume: Number.parseFloat(e.target.value),
                        }))
                      }
                      className="flex-1 accent-[var(--md-primary)]"
                    />
                  </div>
                </div>

                {/* Boolean Playback & View Switches */}
                <div className="divide-y divide-[var(--md-outline)] rounded-2xl bg-[var(--md-surface-container-low)] overflow-hidden">
                  {(
                    [
                      {
                        key: 'autoplay',
                        title: 'Automatische Wiedergabe',
                        desc: 'Spielt nach Titelende automatisch den nächsten Song in der Warteschlange ab.',
                      },
                      {
                        key: 'defaultShuffle',
                        title: 'Zufallswiedergabe als Standard',
                        desc: 'Aktiviert beim Anmelden automatisch den Shuffle-Modus.',
                      },
                      {
                        key: 'defaultRepeat',
                        title: 'Wiederholen als Standard',
                        desc: 'Wiederholt den aktuellen Titel nach Ablauf automatisch.',
                      },
                      {
                        key: 'compactMode',
                        title: 'Kompakte Listenansicht',
                        desc: 'Zeigt Titellisten mit geringerer Zeilenhöhe ohne Albumspalte an.',
                      },
                      {
                        key: 'showAudioSpecs',
                        title: 'Audio-Qualitätsinfos anzeigen',
                        desc: 'Zeigt Format und Abtastrate wie FLAC oder OPUS in Titellisten und im Player an.',
                      },
                    ] as const
                  ).map((item) => {
                    const checked = settingsDraft[item.key];
                    return (
                      <label
                        key={item.key}
                        className="flex items-center justify-between gap-4 px-4 py-3.5 cursor-pointer hover:bg-[var(--md-surface-container)] transition-colors"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-[var(--md-on-surface)]">
                            {item.title}
                          </span>
                          <span className="block text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                            {item.desc}
                          </span>
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              [item.key]: e.target.checked,
                            }))
                          }
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                            checked ? 'bg-[var(--md-primary)] justify-end' : 'bg-[var(--md-surface-container-high)] justify-start'
                          }`}
                        >
                          <span className="w-5 h-5 rounded-full bg-white shadow" />
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div className="flex items-center justify-end gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="inline-flex items-center gap-2 min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>{savingSettings ? 'Speichert...' : 'Einstellungen speichern'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSaveProfileAndPassword} className="space-y-4">
                <div className="space-y-1">
                  <label htmlFor="acc-display-name" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                    Anzeigename
                  </label>
                  <input
                    id="acc-display-name"
                    type="text"
                    required
                    minLength={2}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                  />
                </div>

                <div className="pt-2 border-t border-[var(--md-outline)] space-y-3">
                  <p className="text-xs font-semibold text-[var(--md-on-surface)]">
                    Passwort ändern (optional)
                  </p>
                  <div className="space-y-1">
                    <label htmlFor="acc-cur-pw" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                      Aktuelles Passwort
                    </label>
                    <input
                      id="acc-cur-pw"
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      autoComplete="current-password"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="acc-new-pw" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Neues Passwort (min. 8 Zeichen)
                      </label>
                      <input
                        id="acc-new-pw"
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="acc-confirm-pw" className="block text-xs font-medium text-[var(--md-on-surface-variant)]">
                        Neues Passwort bestätigen
                      </label>
                      <input
                        id="acc-confirm-pw"
                        type="password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        autoComplete="new-password"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={savingAccount}
                    className="inline-flex items-center gap-2 min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-white text-sm font-medium hover:opacity-92 disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>{savingAccount ? 'Speichert...' : 'Kontodaten speichern'}</span>
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
};
