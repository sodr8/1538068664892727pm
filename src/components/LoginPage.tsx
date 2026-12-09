import React, { useState } from 'react';
import { KeyRound, Lock, LogIn, Moon, ShieldCheck, Sun } from 'lucide-react';
import { BrandMark } from './BrandMark';

interface LoginPageProps {
  requiresAdminSetup: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onLogin: (identifier: string, password: string) => Promise<void>;
  onSetupAdmin: (username: string, email: string, password: string) => Promise<void>;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  requiresAdminSetup,
  darkMode,
  onToggleDarkMode,
  onLogin,
  onSetupAdmin,
}) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Bitte Benutzername oder E-Mail und Passwort eingeben.');
      return;
    }
    setSubmitting(true);
    try {
      await onLogin(identifier.trim(), password);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupUsername.trim().length < 2) {
      setError('Der Admin-Benutzername muss mindestens 2 Zeichen lang sein.');
      return;
    }
    if (setupPassword.length < 8) {
      setError('Das Passwort muss mindestens 8 Zeichen lang sein.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Die Passwörter stimmen nicht überein.');
      return;
    }
    setSubmitting(true);
    try {
      await onSetupAdmin(setupUsername.trim(), setupEmail.trim(), setupPassword);
      setSetupPassword('');
      setSetupConfirm('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Einrichtung fehlgeschlagen.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--md-canvas)] text-[var(--md-on-surface)] flex flex-col relative overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          background:
            'radial-gradient(circle at 50% 0%, rgba(37, 99, 235, 0.22) 0%, transparent 55%)',
        }}
      />

      <header className="relative z-10 flex items-center justify-between px-5 sm:px-8 h-16">
        <BrandMark />
        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={darkMode ? 'Hellen Modus aktivieren' : 'Dunklen Modus aktivieren'}
          className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-full bg-[var(--md-surface)] border border-[var(--md-outline)] text-xs font-medium text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-low)] transition-colors"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{darkMode ? 'Hell' : 'Dunkel'}</span>
        </button>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md rounded-2xl bg-[var(--md-surface)] border border-[var(--md-outline)] shadow-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 rounded-full bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] flex items-center justify-center mx-auto">
              {requiresAdminSetup ? (
                <ShieldCheck className="w-6 h-6" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--md-on-surface)]">
              {requiresAdminSetup ? 'Initialen Administrator einrichten' : 'Bei pizzaschleppa anmelden'}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--md-on-surface-variant)] leading-relaxed">
              {requiresAdminSetup
                ? 'Lege einmalig das Administrator-Konto fest. Es existiert keine öffentliche Benutzerregistrierung.'
                : 'Privater Musikserver — bitte authentifizieren, um Bibliothek und Wiedergabe zu öffnen.'}
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-600 dark:text-red-300"
            >
              {error}
            </p>
          )}

          {requiresAdminSetup ? (
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <div className="p-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-[11px] text-[var(--md-on-surface-variant)] leading-relaxed">
                Optional kannst du Zugangsdaten auch direkt als Umgebungsvariablen (<code className="font-mono-tabular">ADMIN_USER</code> &amp; <code className="font-mono-tabular">ADMIN_PASSWORD</code>) hinterlegen.
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="login-setup-username"
                  className="block text-xs font-medium text-[var(--md-on-surface-variant)]"
                >
                  Admin-Benutzername *
                </label>
                <input
                  id="login-setup-username"
                  type="text"
                  required
                  minLength={2}
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  autoComplete="username"
                  autoFocus
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="login-setup-email"
                  className="block text-xs font-medium text-[var(--md-on-surface-variant)]"
                >
                  E-Mail-Adresse (optional)
                </label>
                <input
                  id="login-setup-email"
                  type="email"
                  value={setupEmail}
                  onChange={(e) => setSetupEmail(e.target.value)}
                  placeholder="admin@pizzaschleppa.local"
                  autoComplete="email"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="login-setup-password"
                    className="block text-xs font-medium text-[var(--md-on-surface-variant)]"
                  >
                    Passwort (min. 8) *
                  </label>
                  <input
                    id="login-setup-password"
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
                  <label
                    htmlFor="login-setup-confirm"
                    className="block text-xs font-medium text-[var(--md-on-surface-variant)]"
                  >
                    Bestätigen *
                  </label>
                  <input
                    id="login-setup-confirm"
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
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-semibold hover:opacity-92 disabled:opacity-50 transition-opacity"
              >
                <KeyRound className="w-4 h-4" />
                <span>{submitting ? 'Wird eingerichtet...' : 'Admin-Konto anlegen & anmelden'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div className="space-y-1">
                <label
                  htmlFor="gate-login-identifier"
                  className="block text-xs font-medium text-[var(--md-on-surface-variant)]"
                >
                  Benutzername oder E-Mail
                </label>
                <input
                  id="gate-login-identifier"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admin"
                  autoComplete="username"
                  autoFocus
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="gate-login-password"
                  className="block text-xs font-medium text-[var(--md-on-surface-variant)]"
                >
                  Passwort
                </label>
                <input
                  id="gate-login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-sm text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-full bg-[var(--md-primary)] text-white text-sm font-semibold hover:opacity-92 disabled:opacity-50 transition-opacity"
              >
                <LogIn className="w-4 h-4" />
                <span>{submitting ? 'Anmeldung läuft...' : 'Anmelden'}</span>
              </button>

              <p className="text-center text-[11px] text-[var(--md-on-surface-variant)] pt-1">
                Keine Selbstregistrierung. Weitere Konten vergibt ausschließlich der Administrator.
              </p>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};
