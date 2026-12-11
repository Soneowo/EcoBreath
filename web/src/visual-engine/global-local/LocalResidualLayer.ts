import type { VisualFrame } from '../types/visual.types';

export const RESIDUAL_PALETTE = Object.freeze({ negative: '#789da6', neutral: '#e6ecd8', positive: '#b49a69', scale: 90 });
export interface ResidualSample { stationId: string; lon: number; lat: number; value: number | null; available: boolean; sign: 'negative' | 'zero' | 'positive' | 'missing'; magnitude: number; color: string }
export function localResidualLayer(frame: VisualFrame): ResidualSample[] {
  return frame.stations.map(station => {
    const value = typeof station.localComponent === 'number' && Number.isFinite(station.localComponent) ? station.localComponent : null;
    const sign = value === null ? 'missing' : value < 0 ? 'negative' : value > 0 ? 'positive' : 'zero';
    return {stationId: station.stationId, lon: station.lon, lat: station.lat, value, available: value !== null, sign,
      magnitude: value === null ? 0 : Math.min(1, Math.abs(value) / RESIDUAL_PALETTE.scale),
      color: sign === 'negative' ? RESIDUAL_PALETTE.negative : sign === 'positive' ? RESIDUAL_PALETTE.positive : RESIDUAL_PALETTE.neutral,
    };
  });
}
export class LocalResidualLayer { static project = localResidualLayer; project = localResidualLayer }
export default LocalResidualLayer;
