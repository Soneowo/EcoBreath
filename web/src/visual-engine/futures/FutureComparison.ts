import { evaluateStressProfile, type StressProfile } from '../../domain/robustness';
import type { FutureBranch } from '../../domain/futures';
import { createVisualFrame } from '../core/VisualDataAdapter';
import type { VisualFrame, VisualState } from '../types/visual.types';

export interface FutureWorldCell { x: number; y: number; value: number; radius: number; opacity: number; color: string }
export interface FutureComparison {
  branch: FutureBranch; frame: VisualFrame; stress: StressProfile | null;
  fieldCells: FutureWorldCell[]; stationName: string; startHour: number;
}
const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
export function futureFieldColor(value: number) { return value >= 90 ? '#b29a67' : value >= 65 ? '#96a16c' : value >= 40 ? '#a4bb82' : '#82ac94'; }

/** A small disclosed IDW encoding, using actual same-frame station values and geographic positions. */
export function miniatureField(frame: VisualFrame, columns = 12): FutureWorldCell[] {
  const [west, south, east, north] = frame.field.bounds;
  const cells: FutureWorldCell[] = [];
  const epsilon = 1e-12;
  for (let row = 0; row < columns; row++) for (let col = 0; col < columns; col++) {
    const x = -1 + (col + .5) / columns * 2, y = -1 + (row + .5) / columns * 2;
    if (x * x + y * y > .91) continue;
    const lon = west + (x + 1) / 2 * (east - west), lat = north - (y + 1) / 2 * (north - south);
    let numerator = 0, denominator = 0;
    for (const station of frame.stations) {
      const squared = ((station.lon - lon) * Math.cos(lat * Math.PI / 180)) ** 2 + (station.lat - lat) ** 2;
      const weight = 1 / Math.max(epsilon, squared);
      numerator += station.value * weight; denominator += weight;
    }
    const value = denominator ? numerator / denominator : 0, level = clamp(value / 180);
    cells.push({ x: x * 71, y: y * 71, value, radius: 11 + level * 5, opacity: .12 + level * .37, color: futureFieldColor(value) });
  }
  return cells;
}

export function compareFuture(state: VisualState, branch: FutureBranch): FutureComparison {
  const startHour = (Date.parse(branch.evaluation.input.startTime) - Date.parse(state.data.meta.forecast_start)) / 3_600_000;
  if (!Number.isFinite(startHour) || startHour < 0 || startHour > 24) throw new Error('保留分支已超出当前数据覆盖，请核对数据版本。');
  const frame = createVisualFrame({ ...state, selectedTime: startHour, selectedStation: branch.evaluation.input.stationId });
  return { branch, frame, stationName: frame.selected.name, startHour, fieldCells: miniatureField(frame),
    stress: branch.parentId ? evaluateStressProfile(branch.evaluation.relativeLoad, branch.parentEvaluation.relativeLoad, state.data.meta.source) : null };
}

export function comparisonRows(comparisons: readonly FutureComparison[]) {
  return [
    { label: '相对活动负荷', unit: 'µg·h/m³ × 活动权重', values: comparisons.map(item => item.branch.evaluation.relativeLoad.toFixed(2)) },
    { label: '活动全程 PM2.5 均值', unit: 'µg/m³', values: comparisons.map(item => item.branch.evaluation.meanPm25.toFixed(1)) },
    { label: '距原锚点直线距离', unit: 'km · 非路程', values: comparisons.map(item => item.branch.metrics.rootDistanceKm.toFixed(2)) },
    { label: '九种压力情境通过', unit: '固定 0–40% · 非概率', values: comparisons.map(item => item.stress ? `${item.stress.passedCount}/${item.stress.totalCount}` : '对照锚点') },
  ];
}
