import type { VisualFrame } from '../types/visual.types';

export interface RegionalSample { stationId: string; lon: number; lat: number; value: number | null; available: boolean }
export function regionalLayer(frame: VisualFrame): RegionalSample[] {
  return frame.stations.map(station => ({stationId: station.stationId, lon: station.lon, lat: station.lat,
    value: typeof station.globalComponent === 'number' && Number.isFinite(station.globalComponent) && station.globalComponent >= 0 ? station.globalComponent : null,
    available: typeof station.globalComponent === 'number' && Number.isFinite(station.globalComponent) && station.globalComponent >= 0,
  }));
}
export class RegionalLayer { static project = regionalLayer; project = regionalLayer }
export default RegionalLayer;
