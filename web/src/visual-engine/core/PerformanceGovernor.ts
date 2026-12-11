import type { PerformanceBudget, PerformanceSample, PerformanceTier } from '../types/visual.types';

export interface PerformanceGovernorOptions {
  devicePixelRatio?: number;
  hardwareConcurrency?: number;
  initialTier?: PerformanceTier;
}

const TIERS: PerformanceTier[] = ['LOW', 'MEDIUM', 'HIGH'];
const BUDGETS: Record<PerformanceTier, Omit<PerformanceBudget, 'pixelRatio'>> = {
  HIGH: { tier: 'HIGH', particles: 8192, fieldResolution: 384, terrainMesh: 80, networkAmount: 1, targetFps: 60 },
  MEDIUM: { tier: 'MEDIUM', particles: 4096, fieldResolution: 256, terrainMesh: 56, networkAmount: .65, targetFps: 30 },
  LOW: { tier: 'LOW', particles: 1024, fieldResolution: 144, terrainMesh: 32, networkAmount: .35, targetFps: 30 },
};

const percentile = (values: number[], ratio: number) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)];
};

/** Measures application frame cadence / CPU time; never claims GPU or screen FPS. */
export class PerformanceGovernor {
  private tier: PerformanceTier;
  private readonly maximumTier: number;
  private readonly pixelRatio: number;
  private intervals: number[] = [];
  private cpuTimes: number[] = [];
  private evaluationElapsed = 0;
  private unhealthyWindows = 0;
  private healthyWindows = 0;

  constructor(options: PerformanceGovernorOptions = {}) {
    const concurrency = options.hardwareConcurrency ?? (typeof navigator === 'undefined' ? 4 : navigator.hardwareConcurrency);
    this.maximumTier = concurrency <= 2 ? 0 : concurrency <= 4 ? 1 : 2;
    this.tier = options.initialTier ?? TIERS[this.maximumTier];
    this.tier = TIERS[Math.min(TIERS.indexOf(this.tier), this.maximumTier)];
    const ratio = options.devicePixelRatio ?? (typeof window === 'undefined' ? 1 : window.devicePixelRatio);
    this.pixelRatio = Number.isFinite(ratio) ? Math.max(1, Math.min(2, ratio)) : 1;
  }

  getBudget(reduced = false): PerformanceBudget {
    const cap = this.tier === 'HIGH' ? 2 : this.tier === 'MEDIUM' ? 1.5 : 1;
    const budget = { ...BUDGETS[this.tier], pixelRatio: Math.min(cap, this.pixelRatio) };
    return reduced ? { ...budget, particles: Math.min(256, budget.particles), networkAmount: 0 } : budget;
  }

  recordFrame(frameMilliseconds: number, cpuMilliseconds: number) {
    if (!Number.isFinite(frameMilliseconds) || frameMilliseconds <= 0 || !Number.isFinite(cpuMilliseconds) || cpuMilliseconds < 0) return;
    this.intervals.push(frameMilliseconds);
    this.cpuTimes.push(cpuMilliseconds);
    // A bounded 180-frame rolling window, not an ever-growing performance log.
    if (this.intervals.length > 180) { this.intervals.shift(); this.cpuTimes.shift(); }
    this.evaluationElapsed += frameMilliseconds;
    if (this.evaluationElapsed < 1000 || this.intervals.length < 24) return;
    this.evaluationElapsed = 0;
    const sample = this.getSample();
    const index = TIERS.indexOf(this.tier);
    const unhealthy = this.tier === 'HIGH' ? sample.fps < 48 || sample.cpuP95 > 14 : sample.fps < 25 || sample.cpuP95 > 25;
    // LOW/MEDIUM render at 30 Hz by design. Requiring >40/55 would prevent
    // recovery forever once the controller obeys those budgets.
    const healthy = sample.fps > (this.tier === 'HIGH' ? 55 : 27) && sample.cpuP95 < (this.tier === 'LOW' ? 16 : 9);
    this.unhealthyWindows = unhealthy ? this.unhealthyWindows + 1 : 0;
    this.healthyWindows = healthy && !unhealthy ? this.healthyWindows + 1 : 0;
    if (this.unhealthyWindows >= 2 && index > 0) this.changeTier(index - 1);
    else if (this.healthyWindows >= 5 && index < this.maximumTier) this.changeTier(index + 1);
  }

  getSample(): PerformanceSample {
    const elapsed = this.intervals.reduce((total, value) => total + value, 0);
    return {
      fps: elapsed ? 1000 * this.intervals.length / elapsed : 0,
      frameP50: percentile(this.intervals, .5), frameP95: percentile(this.intervals, .95),
      cpuP95: percentile(this.cpuTimes, .95), samples: this.intervals.length, seconds: elapsed / 1000,
      tier: this.tier, activeRaf: 0, scene: '',
    };
  }

  /** Clear timing history after hidden/pause so wall-clock gaps do not imply poor FPS. */
  resetSample() {
    this.intervals = []; this.cpuTimes = []; this.evaluationElapsed = 0;
    this.unhealthyWindows = 0; this.healthyWindows = 0;
  }

  private changeTier(index: number) {
    this.tier = TIERS[index];
    this.resetSample();
  }
}

export default PerformanceGovernor;
