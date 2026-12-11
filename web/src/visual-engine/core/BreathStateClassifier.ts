import type { BreathStateName } from '../types/visual.types';

/** Product encoding thresholds, not an AQI, medical, or atmospheric diagnosis. */
export const BREATH_STATE_THRESHOLDS = Object.freeze({ highStress: 90, trend: 2, illustrativeTransportSpeed: 2.2 });

export interface BreathStateInput {
  value: number;
  deltaPerHour: number;
  previousDeltaPerHour?: number | null;
  windSpeed?: number | null;
  weatherSource?: 'illustrative' | 'declared' | 'missing';
}

export interface ClassifiedBreathState { state: BreathStateName; label: string; reason: string }

export function classifyBreathState(input: BreathStateInput): ClassifiedBreathState {
  if (!Number.isFinite(input.value) || input.value < 0 || !Number.isFinite(input.deltaPerHour)) {
    throw new RangeError('空气状态需要非负有限浓度和有限逐时变化率。');
  }
  const thresholds = BREATH_STATE_THRESHOLDS;
  if (input.value >= thresholds.highStress) return { state: 'HIGH STRESS', label: '高压', reason: `达到 ${thresholds.highStress} µg/m³ 的视觉状态阈值；不是官方预警或医学风险。` };
  if (input.deltaPerHour > thresholds.trend && (input.previousDeltaPerHour ?? 0) > thresholds.trend) {
    return { state: 'ACCUMULATING', label: '累积', reason: '相邻两段逐时数值持续上升；描述序列，不推断真实积累机理。' };
  }
  if (input.deltaPerHour < -thresholds.trend && (input.previousDeltaPerHour ?? 0) < -thresholds.trend) {
    return { state: 'RECOVERING', label: '恢复', reason: '相邻两段逐时数值持续下降；不表示达到医学安全水平。' };
  }
  if (input.weatherSource === 'illustrative' && Number.isFinite(input.windSpeed) && input.windSpeed! >= thresholds.illustrativeTransportSpeed) {
    return { state: 'TRANSPORTING', label: '传输 · 示例风', reason: '仅表达集中示例气象通道驱动的方向动画，不是污染传输证据。' };
  }
  return { state: 'SMOOTH', label: '舒缓变化', reason: '未满足持续上升、持续下降或高压视觉判据；不是空气安全结论。' };
}
