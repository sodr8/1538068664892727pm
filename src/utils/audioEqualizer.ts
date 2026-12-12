export interface EqBandDefinition {
  frequency: number;
  label: string;
  shortLabel: string;
  type: BiquadFilterType;
  q?: number;
}

export interface EqPreset {
  id: string;
  name: string;
  description: string;
  gains: [number, number, number, number, number];
}

export interface EqualizerState {
  enabled: boolean;
  presetId: string;
  gains: number[];
}

export const EQ_BANDS: EqBandDefinition[] = [
  { frequency: 60, label: '60 Hz', shortLabel: 'Tiefbass', type: 'lowshelf' },
  { frequency: 230, label: '230 Hz', shortLabel: 'Bass', type: 'peaking', q: 1.0 },
  { frequency: 910, label: '910 Hz', shortLabel: 'Mitten', type: 'peaking', q: 1.0 },
  { frequency: 3600, label: '3,6 kHz', shortLabel: 'Präsenz', type: 'peaking', q: 1.0 },
  { frequency: 14000, label: '14 kHz', shortLabel: 'Höhen', type: 'highshelf' },
];

export const EQ_PRESETS: EqPreset[] = [
  {
    id: 'flat',
    name: 'Linear',
    description: 'Neutraler Klang ohne Betonung',
    gains: [0, 0, 0, 0, 0],
  },
  {
    id: 'bass',
    name: 'Bass-Boost',
    description: 'Kraftvolles Fundament für Club & Kopfhörer',
    gains: [5.5, 3.5, 0, -0.5, 1.5],
  },
  {
    id: 'vocal',
    name: 'Gesang',
    description: 'Klare Stimmen und präsente Mitten',
    gains: [-1.5, 0.5, 4.0, 3.5, 1.0],
  },
  {
    id: 'acoustic',
    name: 'Akustik',
    description: 'Warmer Raumklang mit feinen Höhen',
    gains: [2.0, 1.5, 1.0, 2.5, 3.0],
  },
  {
    id: 'electronic',
    name: 'Elektronik',
    description: 'Präziser Subbass und brillante Höhen',
    gains: [4.5, 2.0, -1.5, 2.5, 4.5],
  },
  {
    id: 'latenight',
    name: 'Nachtmodus',
    description: 'Sanfte Bässe und ausgewogene Lautheit',
    gains: [-3.0, -1.0, 2.0, 1.5, -2.5],
  },
];

const EQ_STORAGE_KEY = 'pizzaschleppa_eq_v1';

export function clampEqGain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(-12, Math.min(12, value));
  return Math.round(clamped * 2) / 2;
}

export function normalizeEqualizerState(raw?: Partial<EqualizerState> | null): EqualizerState {
  const defaultGains = [0, 0, 0, 0, 0];
  if (!raw || typeof raw !== 'object') {
    return { enabled: false, presetId: 'flat', gains: defaultGains };
  }
  const gains = EQ_BANDS.map((_, idx) => {
    const val = Array.isArray(raw.gains) ? Number(raw.gains[idx]) : 0;
    return clampEqGain(val);
  });
  const presetId = typeof raw.presetId === 'string' && raw.presetId.trim() ? raw.presetId.trim() : 'custom';
  return {
    enabled: Boolean(raw.enabled),
    presetId,
    gains,
  };
}

export function loadEqualizerState(): EqualizerState {
  if (typeof window === 'undefined') {
    return normalizeEqualizerState(null);
  }
  try {
    const raw = window.localStorage.getItem(EQ_STORAGE_KEY);
    if (!raw) return normalizeEqualizerState(null);
    return normalizeEqualizerState(JSON.parse(raw) as Partial<EqualizerState>);
  } catch {
    return normalizeEqualizerState(null);
  }
}

export function saveEqualizerState(state: EqualizerState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(normalizeEqualizerState(state)));
  } catch {
    // Ignore storage quota errors
  }
}

export function findMatchingPresetId(gains: number[]): string {
  for (const preset of EQ_PRESETS) {
    const matches = preset.gains.every((val, idx) => Math.abs((gains[idx] ?? 0) - val) < 0.05);
    if (matches) return preset.id;
  }
  return 'custom';
}

/**
 * Lazy Web Audio 5-band studio equalizer attached to an <audio> element.
 * Only instantiates an AudioContext once the user activates the EQ so normal playback
 * has zero overhead and never runs into autoplay context warnings.
 */
export class AudioEqualizerController {
  private context: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private attachedElement: HTMLAudioElement | null = null;
  private supported = true;

  public isAttached(): boolean {
    return Boolean(this.context && this.sourceNode);
  }

  private ensureAttached(audioEl: HTMLAudioElement): boolean {
    if (!this.supported || typeof window === 'undefined') return false;
    if (this.context && this.attachedElement === audioEl) return true;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      this.supported = false;
      return false;
    }

    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audioEl);
      const filters = EQ_BANDS.map((band) => {
        const filter = ctx.createBiquadFilter();
        filter.type = band.type;
        filter.frequency.value = band.frequency;
        if (band.q) {
          filter.Q.value = band.q;
        }
        filter.gain.value = 0;
        return filter;
      });

      let previousNode: AudioNode = source;
      for (const filter of filters) {
        previousNode.connect(filter);
        previousNode = filter;
      }
      previousNode.connect(ctx.destination);

      this.context = ctx;
      this.sourceNode = source;
      this.filters = filters;
      this.attachedElement = audioEl;
      return true;
    } catch {
      this.supported = false;
      return false;
    }
  }

  public apply(audioEl: HTMLAudioElement | null, state: EqualizerState): void {
    if (!audioEl) return;

    // Do not spin up Web Audio until EQ is actually enabled at least once
    if (!state.enabled && !this.context) {
      return;
    }

    if (!this.ensureAttached(audioEl) || !this.context) {
      return;
    }

    const now = this.context.currentTime;
    this.filters.forEach((filter, idx) => {
      const targetGain = state.enabled ? clampEqGain(state.gains[idx] ?? 0) : 0;
      filter.gain.setTargetAtTime(targetGain, now, 0.025);
    });
  }

  public resume(): void {
    if (this.context && this.context.state === 'suspended') {
      void this.context.resume().catch(() => {});
    }
  }

  public dispose(): void {
    try {
      this.filters.forEach((f) => f.disconnect());
      this.sourceNode?.disconnect();
      if (this.context && this.context.state !== 'closed') {
        void this.context.close().catch(() => {});
      }
    } catch {
      // Ignore cleanup errors
    } finally {
      this.filters = [];
      this.sourceNode = null;
      this.context = null;
      this.attachedElement = null;
    }
  }
}
