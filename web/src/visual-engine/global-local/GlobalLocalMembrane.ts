import type { VisualFrame } from '../types/visual.types';
import { regionalLayer } from './RegionalLayer';
import { localResidualLayer, RESIDUAL_PALETTE } from './LocalResidualLayer';

export interface MembraneSample {
  stationId: string; lon: number; lat: number; concentration: number;
  global: number | null; residual: number | null; reconstructionError: number | null;
  value: number | null; negative: boolean; available: boolean; color: string;
}
export interface MembraneProjection {
  ratio: number; available: boolean; mode: 'concentration' | 'global' | 'residual' | 'blend';
  label: string; isConcentration: boolean; source: 'ILLUSTRATIVE' | 'DECLARED' | 'MISSING';
  samples: MembraneSample[]; min: number | null; max: number | null; mean: number | null;
  method: string; boundary: string;
}

export function project(frame: VisualFrame, ratio: number): MembraneProjection {
  if (!Number.isFinite(ratio) || ratio < -1 || ratio > 1) throw new RangeError('背景 / 局地投影必须在 −1…1 内。');
  const globals = regionalLayer(frame), residuals = localResidualLayer(frame);
  const samples: MembraneSample[] = frame.stations.map((station, index) => {
    const global = globals[index].value, residual = residuals[index].value;
    const error = global === null || residual === null ? null : Math.abs(global + residual - station.value);
    const available = error !== null && error <= 1e-6 * Math.max(1, station.value);
    const value = ratio === 0 ? station.value : !available ? null : ratio === -1 ? global : ratio === 1 ? residual : ratio < 0
      ? station.value + (global! - station.value) * -ratio
      : station.value + (residual! - station.value) * ratio;
    const color = value === null ? RESIDUAL_PALETTE.neutral : ratio > 0
      ? value < 0 ? RESIDUAL_PALETTE.negative : value > 0 ? RESIDUAL_PALETTE.positive : RESIDUAL_PALETTE.neutral
      : '#8ea678';
    return {stationId: station.stationId, lon: station.lon, lat: station.lat, concentration: station.value,
      global, residual, reconstructionError: error, value, negative: value !== null && value < 0, available, color};
  });
  const available = samples.length > 0 && samples.every(sample => sample.available);
  const values = samples.map(sample => sample.value).filter((value): value is number => value !== null);
  const mode = ratio === 0 ? 'concentration' : ratio === -1 ? 'global' : ratio === 1 ? 'residual' : 'blend';
  const label = mode === 'concentration' ? '原始浓度 C' : mode === 'global' ? '共同背景 G' : mode === 'residual' ? '有符号局地残差 R' : ratio < 0 ? '浓度 → 背景混合编码' : '浓度 → 残差混合编码';
  const source = !available ? 'MISSING' : frame.metadata.sourceType === 'DEMO' ? 'ILLUSTRATIVE' : 'DECLARED';
  return {ratio, available, mode, label, isConcentration: ratio === 0, source, samples,
    min: values.length ? Math.min(...values) : null, max: values.length ? Math.max(...values) : null,
    mean: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
    method: `${frame.metadata.decompositionMethod} 显示规则：r≤0 为 C + (G−C)×(−r)；r≥0 为 C + (R−C)×r。r=0 精确保留 C。`,
    boundary: 'G 与 R 是指定分解的两个数值项，不是污染来源或因果效应。局地残差及过渡混合值可为负，不作为实际浓度或医学风险。',
  };
}

export class GlobalLocalMembrane { static project = project; project = project }
export default GlobalLocalMembrane;
