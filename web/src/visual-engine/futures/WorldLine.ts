import type { TheatreLane } from './FutureFork';

export const WORLD_LINE_GEOMETRY = Object.freeze({ width: 1000, height: 405, root: { x: 500, y: 41 }, fork: { x: 500, y: 118 }, worldY: 295, worldRadius: 77 });
export interface WorldLineShape { key: TheatreLane['key']; x: number; y: number; path: string; radius: number }

/** Stable geometry: animation reveals the same world lines rather than generating random paths. */
export function worldLineShapes(): WorldLineShape[] {
  return [190, 500, 810].map((x, index) => ({ key: (['A', 'B', 'C'] as const)[index], x, y: WORLD_LINE_GEOMETRY.worldY,
    radius: WORLD_LINE_GEOMETRY.worldRadius,
    path: `M 500 118 C 500 177 ${x} 139 ${x} 203` }));
}

export function worldLineTrunk() { return 'M 500 41 C 500 67 500 83 500 118'; }

export function signedTimeShift(hours: number) {
  if (!Number.isFinite(hours)) return '—';
  return `${hours > 0 ? '+' : hours < 0 ? '−' : ''}${Math.abs(hours).toFixed(hours % 1 ? 1 : 0)} h`;
}
