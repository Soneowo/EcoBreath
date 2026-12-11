import { VISUAL_MOTION } from '../core/AnimationController';
import type { FieldGrid } from './ConcentrationField';

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const sameBounds = (a: FieldGrid, b: FieldGrid) => a.bounds.every((value, index) => value === b.bounds[index]);

function channelAt(data: Uint8Array, grid: FieldGrid, u: number, v: number, channel: number) {
  const x = u * (grid.width - 1), y = v * (grid.height - 1), x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(grid.width - 1, x0 + 1), y1 = Math.min(grid.height - 1, y0 + 1), dx = x - x0, dy = y - y0;
  const top = data[(y0 * grid.width + x0) * 4 + channel] * (1 - dx) + data[(y0 * grid.width + x1) * 4 + channel] * dx;
  const bottom = data[(y1 * grid.width + x0) * 4 + channel] * (1 - dx) + data[(y1 * grid.width + x1) * 4 + channel] * dx;
  return top * (1 - dy) + bottom * dy;
}

/** Snapshot the already displayed blend when a newer frame interrupts its transition. */
export function blendFieldGrids(previous: FieldGrid, target: FieldGrid, progress: number): FieldGrid {
  if (!sameBounds(previous, target)) return target;
  const amount = clamp(progress), rgba = new Uint8Array(target.rgba.length), flow = new Uint8Array(target.flow.length);
  const identicalSize = previous.width === target.width && previous.height === target.height;
  for (let pixel = 0; pixel < target.width * target.height; pixel++) {
    const u = pixel % target.width / (target.width - 1), v = Math.floor(pixel / target.width) / (target.height - 1);
    for (let channel = 0; channel < 4; channel++) {
      const offset = pixel * 4 + channel;
      const oldRgba = identicalSize ? previous.rgba[offset] : channelAt(previous.rgba, previous, u, v, channel);
      const oldFlow = identicalSize ? previous.flow[offset] : channelAt(previous.flow, previous, u, v, channel);
      rgba[offset] = Math.round(oldRgba * (1 - amount) + target.rgba[offset] * amount);
      flow[offset] = Math.round(oldFlow * (1 - amount) + target.flow[offset] * amount);
    }
  }
  return { ...target, revision: -1, rgba, flow };
}

/** At most one prior snapshot and one canonical target, never a queue of futures. */
export class FieldTransition {
  private previous: FieldGrid | null = null;
  private target: FieldGrid | null = null;
  private started = 0;
  private animated = false;

  accept(target: FieldGrid, seconds: number, animated: boolean) {
    const prior = this.target;
    if (animated && prior && sameBounds(prior, target)) {
      this.previous = this.previous ? blendFieldGrids(this.previous, prior, this.progress(seconds)) : prior;
      this.animated = true;
    } else { this.previous = null; this.animated = false; }
    this.target = target; this.started = seconds;
  }

  progress(seconds: number, animated = true) {
    if (!animated || !this.animated || !this.previous) return 1;
    const linear = clamp((seconds - this.started) / (VISUAL_MOTION.world / 1000));
    return linear * linear * (3 - 2 * linear);
  }

  finish() { this.previous = null; this.animated = false; }
  getPair() { return this.target ? { previous: this.previous ?? this.target, target: this.target } : null; }
  getRetainedGrids() { return this.target ? this.previous ? 2 : 1 : 0; }
  dispose() { this.previous = null; this.target = null; this.animated = false; }
}

export function smoothVisualRatio(current: number, target: number, delta: number, animated: boolean) {
  const validTarget = Math.max(-1, Math.min(1, target));
  if (!animated) return validTarget;
  const amount = 1 - Math.exp(-Math.max(0, delta) / (VISUAL_MOTION.ui / 3000));
  const next = current + (validTarget - current) * amount;
  return Math.abs(next - validTarget) < .001 ? validTarget : next;
}
