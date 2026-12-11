import type { VisualFrame, VisualState, VisualStation } from '../types/visual.types';

export interface StressEnvelope {
  lower: number; value: number; upper: number; stressPercent: number;
  halfWidth: number; normalizedWidth: number;
  method: 'user_stress_scenario'; boundary: string;
}

export const FOG_MAPPING = Object.freeze({ concentrationMaximum: 180, stressMaximumPercent: 40, absoluteHalfWidthMaximum: 72 });

/** C × e normalized on a fixed 180 × 40% scale; higher C does not imply a worse model. */
export function stationFogStrength(station: Pick<VisualStation, 'value' | 'uncertaintyProxy'>): number {
  if (!Number.isFinite(station.value) || station.value < 0 || !Number.isFinite(station.uncertaintyProxy)) return 0;
  const stressFraction = Math.max(0, Math.min(1, station.uncertaintyProxy)) * FOG_MAPPING.stressMaximumPercent / 100;
  return Math.max(0, Math.min(1, station.value * stressFraction / FOG_MAPPING.absoluteHalfWidthMaximum));
}

/** The envelope varies with the canonical frame; it is still a user scenario, never measured variance. */
export function fogStrength(frame: VisualFrame, state?: Pick<VisualState, 'uncertaintyMode'>): number {
  if (state?.uncertaintyMode === 'hidden' || !frame.stations.length) return 0;
  const values = frame.stations.map(stationFogStrength);
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function buildStressEnvelope(station: Pick<VisualStation, 'value'>, stressPercent: number): StressEnvelope {
  if (!Number.isFinite(station.value) || station.value < 0 || !Number.isFinite(stressPercent) || stressPercent < 0 || stressPercent > 40) throw new RangeError('压力包络需要有效浓度与 0–40% 用户设定。');
  const lower = station.value * (1 - stressPercent / 100), upper = station.value * (1 + stressPercent / 100);
  if (!Number.isFinite(lower) || !Number.isFinite(upper)) throw new RangeError('压力情境数值超出可计算范围。');
  const halfWidth = station.value * stressPercent / 100;
  return {lower, value: station.value, upper, stressPercent, halfWidth, normalizedWidth: Math.max(0, Math.min(1, halfWidth / FOG_MAPPING.absoluteHalfWidthMaximum)), method: 'user_stress_scenario', boundary: '人为 ±e 扰动范围；不是预测区间、概率或经校准的不确定性。'};
}

export class UncertaintyFog { static strength = fogStrength; static envelope = buildStressEnvelope }
export default UncertaintyFog;
