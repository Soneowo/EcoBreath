export interface ReducedMotionSource {
  readonly matches: boolean;
  subscribe(listener: () => void): () => void;
}

function browserPreference(): ReducedMotionSource {
  if (typeof matchMedia === 'undefined') return { matches: false, subscribe: () => () => {} };
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  return {
    get matches() { return media.matches; },
    subscribe(listener) {
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    },
  };
}

/** Explicit user preference overrides the live system preference; null restores system. */
export class ReducedMotionManager {
  private readonly listeners = new Set<(reduced: boolean) => void>();
  private readonly unsubscribe: () => void;
  private override: boolean | null;
  private effective: boolean;
  private disposed = false;

  constructor(private readonly source: ReducedMotionSource = browserPreference(), userOverride: boolean | null = null) {
    this.override = userOverride; this.effective = this.getValue();
    this.unsubscribe = source.subscribe(() => this.notify());
  }

  getValue() { return this.override ?? this.source.matches; }
  getState() { return { system: this.source.matches, userOverride: this.override, reduced: this.getValue() }; }

  setUserOverride(value: boolean | null) {
    if (this.disposed) return;
    this.override = value; this.notify();
  }

  subscribe(listener: (reduced: boolean) => void): () => void {
    if (this.disposed) return () => {};
    this.listeners.add(listener); listener(this.getValue());
    return () => this.listeners.delete(listener);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.unsubscribe(); this.listeners.clear();
  }

  private notify() {
    if (this.disposed) return;
    const next = this.getValue();
    if (next === this.effective) return;
    this.effective = next;
    for (const listener of [...this.listeners]) listener(next);
  }
}

export default ReducedMotionManager;
