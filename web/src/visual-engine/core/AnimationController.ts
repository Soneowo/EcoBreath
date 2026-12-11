import type { PerformanceBudget, PerformanceSample } from '../types/visual.types';
import { PerformanceGovernor } from './PerformanceGovernor';

export const VISUAL_MOTION = Object.freeze({
  micro: 180, ui: 340, world: 850, fork: 1400,
  easing: 'cubic-bezier(.22,1,.36,1)', maximumDeltaSeconds: .1,
});

export type VisualTick = (seconds: number, delta: number, budget: PerformanceBudget) => void;
export interface AnimationEnvironment {
  request(callback: FrameRequestCallback): number;
  cancel(id: number): void;
  now(): number;
  isHidden(): boolean;
  subscribeVisibility(listener: () => void): () => void;
}
export interface AnimationTelemetry extends PerformanceSample {
  paused: boolean; reduced: boolean; hidden: boolean;
  renderedFrames: number; registeredScenes: number;
}
export interface AnimationControllerOptions {
  onTelemetry?: (sample: AnimationTelemetry) => void;
  onError?: (error: unknown) => void;
  governor?: PerformanceGovernor;
  environment?: AnimationEnvironment;
}

function browserEnvironment(): AnimationEnvironment {
  return {
    request: callback => requestAnimationFrame(callback), cancel: id => cancelAnimationFrame(id),
    now: () => performance.now(), isHidden: () => typeof document !== 'undefined' && document.hidden,
    subscribeVisibility: listener => {
      if (typeof document === 'undefined') return () => {};
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  };
}

/** Owns one application RAF across all scenes. MapLibre retains its own internal renderer. */
export class AnimationController {
  private readonly environment: AnimationEnvironment;
  private readonly governor: PerformanceGovernor;
  private readonly scenes = new Map<string, VisualTick>();
  private readonly unsubscribeVisibility: () => void;
  private active: string | null = null;
  private frameId: number | null = null;
  private lastFrame: number | null = null;
  private animationSeconds = 0;
  private lastTelemetry = -Infinity;
  private renderedFrames = 0;
  private paused = false;
  private reduced = false;
  private disposed = false;
  private staticRequested = false;

  constructor(private readonly options: AnimationControllerOptions = {}) {
    this.environment = options.environment ?? browserEnvironment();
    this.governor = options.governor ?? new PerformanceGovernor();
    this.unsubscribeVisibility = this.environment.subscribeVisibility(() => {
      this.stopFrame(); this.lastFrame = null; this.governor.resetSample();
      if (!this.environment.isHidden()) this.invalidate();
      this.publishTelemetry();
    });
  }

  register(name: string, tick: VisualTick): () => void {
    if (this.disposed) return () => {};
    if (!name || this.scenes.has(name)) throw new Error(`Visual scene already registered or invalid: ${name}`);
    this.scenes.set(name, tick);
    if (this.active === name) this.invalidate();
    let registered = true;
    return () => {
      if (!registered) return;
      registered = false; this.scenes.delete(name);
      if (this.active === name) this.setActive(null);
    };
  }

  setActive(name: string | null) {
    if (this.disposed || this.active === name) return;
    if (name !== null && !this.scenes.has(name)) throw new Error(`Visual scene is not registered: ${name}`);
    this.stopFrame(); this.active = name; this.lastFrame = null;
    this.governor.resetSample(); this.invalidate(); this.publishTelemetry();
  }

  setPaused(paused: boolean) {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused; this.stopFrame(); this.lastFrame = null;
    this.governor.resetSample(); this.invalidate(); this.publishTelemetry();
  }

  setReduced(reduced: boolean) {
    if (this.disposed || this.reduced === reduced) return;
    this.reduced = reduced; this.stopFrame(); this.lastFrame = null;
    this.governor.resetSample(); this.invalidate(); this.publishTelemetry();
  }

  /** Render updated data once even when continuous animation is paused/reduced. */
  invalidate() {
    if (this.disposed || this.environment.isHidden() || !this.active || !this.scenes.has(this.active)) return;
    this.staticRequested = true;
    this.scheduleFrame();
  }

  getBudget() { return this.governor.getBudget(this.reduced); }

  getTelemetry(): AnimationTelemetry {
    return {
      ...this.governor.getSample(), scene: this.active ?? '', activeRaf: this.frameId === null ? 0 : 1,
      paused: this.paused, reduced: this.reduced, hidden: this.environment.isHidden(),
      renderedFrames: this.renderedFrames, registeredScenes: this.scenes.size,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.stopFrame(); this.unsubscribeVisibility();
    this.scenes.clear(); this.active = null; this.lastFrame = null; this.staticRequested = false;
  }

  private stopFrame() {
    if (this.frameId !== null) this.environment.cancel(this.frameId);
    this.frameId = null; this.staticRequested = false;
  }

  private scheduleFrame() {
    if (this.frameId !== null || this.disposed || this.environment.isHidden() || !this.active) return;
    this.frameId = this.environment.request(this.tick);
  }

  private tick: FrameRequestCallback = timestamp => {
    this.frameId = null;
    if (this.disposed || this.environment.isHidden() || !this.active) return;
    const render = this.scenes.get(this.active);
    if (!render) return;
    const continuous = !this.paused && !this.reduced;
    if (!continuous && !this.staticRequested) return;
    const interval = this.lastFrame === null ? 0 : Math.max(0, timestamp - this.lastFrame);
    const budget = this.getBudget();
    // High-refresh displays can request 120–240 RAF callbacks/s. Only render at
    // the governor budget; measure rendered-frame intervals, not requested RAF.
    // Paused/reduced invalidation deliberately bypasses this cap for fresh data.
    if (continuous && this.lastFrame !== null && interval + .001 < 1000 / budget.targetFps) {
      this.scheduleFrame(); this.publishTelemetry(); return;
    }
    this.staticRequested = false;
    const delta = continuous ? Math.min(VISUAL_MOTION.maximumDeltaSeconds, interval / 1000) : 0;
    this.lastFrame = continuous ? timestamp : null;
    this.animationSeconds += delta;
    const started = this.environment.now();
    try { render(this.animationSeconds, delta, budget); }
    catch (error) {
      this.options.onError?.(error);
      // A failed scene must not throw every frame or keep a broken loop alive.
      this.paused = true;
    }
    const cpu = Math.max(0, this.environment.now() - started);
    if (continuous && interval > 0) this.governor.recordFrame(interval, cpu);
    ++this.renderedFrames;
    if (this.disposed) return;
    if ((!this.paused && !this.reduced) || this.staticRequested) this.scheduleFrame();
    this.publishTelemetry();
  };

  private publishTelemetry() {
    const now = this.environment.now();
    if (!this.options.onTelemetry || now - this.lastTelemetry < 1000) return;
    this.lastTelemetry = now;
    this.options.onTelemetry(this.getTelemetry());
  }
}

export default AnimationController;
