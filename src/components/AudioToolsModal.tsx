import React from 'react';
import { Keyboard, Moon, RotateCcw, Sliders, Timer, X } from 'lucide-react';
import {
  EQ_BANDS,
  EQ_PRESETS,
  type EqualizerState,
  clampEqGain,
  findMatchingPresetId,
} from '../utils/audioEqualizer';
import { formatDuration } from '../utils/format';

export type AudioToolsTab = 'equalizer' | 'sleep' | 'shortcuts';
export type SleepTimerMode = 'off' | 'end-of-track' | 'countdown';

interface AudioToolsModalProps {
  open: boolean;
  activeTab: AudioToolsTab;
  equalizer: EqualizerState;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  onChangeTab: (tab: AudioToolsTab) => void;
  onChangeEqualizer: (next: EqualizerState) => void;
  onSetSleepTimerMinutes: (minutes: number | null) => void;
  onSetSleepTimerEndOfTrack: () => void;
  onClose: () => void;
}

const SLEEP_PRESETS = [
  { label: '15 Min.', minutes: 15 },
  { label: '30 Min.', minutes: 30 },
  { label: '45 Min.', minutes: 45 },
  { label: '60 Min.', minutes: 60 },
  { label: '90 Min.', minutes: 90 },
];

const SHORTCUT_ITEMS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Leertaste'], label: 'Wiedergabe starten / pausieren' },
  { keys: ['←', '→'], label: '5 Sekunden zurück / vor' },
  { keys: ['Shift', '←/→'], label: '15 Sekunden zurück / vor' },
  { keys: ['N', 'P'], label: 'Nächster / vorheriger Titel' },
  { keys: ['↑', '↓'], label: 'Lautstärke erhöhen / senken' },
  { keys: ['M'], label: 'Stummschalten' },
  { keys: ['S'], label: 'Zufallswiedergabe umschalten' },
  { keys: ['R'], label: 'Wiederholen (Aus / Alle / Titel)' },
  { keys: ['L'], label: 'Vollbild-Ansicht & Lyrics öffnen' },
  { keys: ['Q'], label: 'Warteschlange öffnen / schließen' },
  { keys: ['Ctrl', 'K'], label: 'Suche fokussieren' },
  { keys: ['?'], label: 'Tastenkürzel anzeigen' },
];

export const AudioToolsModal: React.FC<AudioToolsModalProps> = ({
  open,
  activeTab,
  equalizer,
  sleepTimerMode,
  sleepTimerRemainingSec,
  onChangeTab,
  onChangeEqualizer,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfTrack,
  onClose,
}) => {
  if (!open) return null;

  const handleSelectPreset = (presetId: string) => {
    const preset = EQ_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChangeEqualizer({
      enabled: true,
      presetId: preset.id,
      gains: [...preset.gains],
    });
  };

  const handleBandChange = (bandIndex: number, rawValue: number) => {
    const nextGains = [...equalizer.gains];
    nextGains[bandIndex] = clampEqGain(rawValue);
    onChangeEqualizer({
      enabled: true,
      presetId: findMatchingPresetId(nextGains),
      gains: nextGains,
    });
  };

  const handleResetEq = () => {
    onChangeEqualizer({
      enabled: equalizer.enabled,
      presetId: 'flat',
      gains: [0, 0, 0, 0, 0],
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[var(--md-surface)] border border-[var(--md-outline)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Klang, Sleep-Timer und Tastenkürzel"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--md-outline)]">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-[var(--md-on-surface)]">
              Audio & Steuerung
            </h2>
            <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
              5-Band-Equalizer, Sleep-Timer mit sanftem Ausblenden und Tastenkürzel
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Clean segmented tabs */}
        <div className="px-5 pt-3 border-b border-[var(--md-outline)] flex items-center gap-1">
          {[
            { id: 'equalizer' as AudioToolsTab, label: 'Equalizer', icon: Sliders },
            { id: 'sleep' as AudioToolsTab, label: 'Sleep-Timer', icon: Moon },
            { id: 'shortcuts' as AudioToolsTab, label: 'Tastenkürzel', icon: Keyboard },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--md-primary)] text-[var(--md-on-surface)]'
                    : 'border-transparent text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto spotify-scroll space-y-5">
          {activeTab === 'equalizer' && (
            <>
              <div className="flex items-center justify-between gap-4 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-[var(--md-on-surface)]">
                    5-Band Studio-Equalizer
                  </p>
                  <p className="text-xs text-[var(--md-on-surface-variant)]">
                    {equalizer.enabled
                      ? 'Aktiv · Echtzeit-Klangregelung über Web Audio'
                      : 'Deaktiviert · unveränderter Originalklang'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetEq}
                    title="Alle Bänder auf 0 dB zurücksetzen"
                    className="h-9 px-3 rounded-lg border border-[var(--md-outline)] text-xs font-medium text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={equalizer.enabled}
                    onClick={() =>
                      onChangeEqualizer({
                        ...equalizer,
                        enabled: !equalizer.enabled,
                      })
                    }
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      equalizer.enabled ? 'bg-[var(--md-primary)]' : 'bg-[var(--md-surface-container-high)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        equalizer.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Presets */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--md-on-surface-variant)] mb-2.5">
                  Klangprofile
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {EQ_PRESETS.map((preset) => {
                    const selected = equalizer.enabled && equalizer.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectPreset(preset.id)}
                        className={`text-left rounded-xl px-3 py-2.5 border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[var(--md-primary-container)] border-[var(--md-primary)] text-[var(--md-on-primary-container)]'
                            : 'bg-[var(--md-surface-container-low)] border-[var(--md-outline)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)]'
                        }`}
                      >
                        <p className="text-sm font-semibold leading-tight">{preset.name}</p>
                        <p className="text-[11px] opacity-75 line-clamp-1 mt-0.5">
                          {preset.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 5 Frequency Bands */}
              <div className="space-y-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] p-4">
                {EQ_BANDS.map((band, idx) => {
                  const gain = equalizer.gains[idx] ?? 0;
                  const formatted = `${gain > 0 ? '+' : ''}${gain.toFixed(1)} dB`;
                  const pct = ((gain + 12) / 24) * 100;
                  return (
                    <div key={band.frequency} className="grid grid-cols-[78px_1fr_64px] items-center gap-3">
                      <div>
                        <p className="text-xs font-semibold text-[var(--md-on-surface)] font-mono-tabular">
                          {band.label}
                        </p>
                        <p className="text-[11px] text-[var(--md-on-surface-variant)]">
                          {band.shortLabel}
                        </p>
                      </div>
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={gain}
                        aria-label={`${band.shortLabel} (${band.label})`}
                        onChange={(e) => handleBandChange(idx, Number(e.target.value))}
                        className="w-full h-2 rounded-full accent-[var(--md-primary)] cursor-pointer"
                        style={{
                          background: `linear-gradient(to right, var(--md-primary) 0%, var(--md-primary) ${pct}%, var(--md-surface-container-high) ${pct}%, var(--md-surface-container-high) 100%)`,
                        }}
                      />
                      <span
                        className={`text-xs font-mono-tabular text-right font-medium ${
                          equalizer.enabled && Math.abs(gain) >= 0.5
                            ? 'text-[var(--md-primary-text)]'
                            : 'text-[var(--md-on-surface-variant)]'
                        }`}
                      >
                        {formatted}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {activeTab === 'sleep' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] px-4 py-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--md-surface-container)] flex items-center justify-center text-[var(--md-primary-text)]">
                    <Timer className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[var(--md-on-surface)]">
                      {sleepTimerMode === 'off'
                        ? 'Sleep-Timer ist aus'
                        : sleepTimerMode === 'end-of-track'
                          ? 'Stoppt am Ende des aktuellen Titels'
                          : 'Wiedergabe stoppt automatisch'}
                    </p>
                    <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                      In den letzten 5 Sekunden wird die Lautstärke sanft ausgeblendet.
                    </p>
                  </div>
                </div>
                {sleepTimerMode === 'countdown' && sleepTimerRemainingSec !== null && (
                  <span className="text-lg font-bold font-mono-tabular text-[var(--md-primary-text)] shrink-0">
                    {formatDuration(sleepTimerRemainingSec)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SLEEP_PRESETS.map((preset) => (
                  <button
                    key={preset.minutes}
                    type="button"
                    onClick={() => onSetSleepTimerMinutes(preset.minutes)}
                    className="min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-semibold bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)] transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onSetSleepTimerEndOfTrack}
                  className={`min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-semibold border transition-colors cursor-pointer ${
                    sleepTimerMode === 'end-of-track'
                      ? 'bg-[var(--md-primary-container)] border-[var(--md-primary)] text-[var(--md-on-primary-container)]'
                      : 'bg-[var(--md-surface-container-low)] border-[var(--md-outline)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container)]'
                  }`}
                >
                  Ende des Titels
                </button>
              </div>

              {sleepTimerMode !== 'off' && (
                <button
                  type="button"
                  onClick={() => onSetSleepTimerMinutes(null)}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--md-outline)] text-sm font-semibold text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                >
                  Sleep-Timer abbrechen
                </button>
              )}
            </div>
          )}

          {activeTab === 'shortcuts' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SHORTCUT_ITEMS.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline)] px-3.5 py-2.5"
                >
                  <span className="text-xs text-[var(--md-on-surface)]">{item.label}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.keys.map((key) => (
                      <kbd
                        key={key}
                        className="px-2 py-0.5 rounded-md bg-[var(--md-surface)] border border-[var(--md-outline)] text-[11px] font-mono-tabular font-semibold text-[var(--md-on-surface)]"
                      >
                        {key}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
