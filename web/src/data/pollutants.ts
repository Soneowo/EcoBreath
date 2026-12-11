import simulatedDataset from './simulated-pollutants.json';
import type { ForecastDataset } from './types';

export type PollutantId = 'pm25' | 'pm10' | 'so2' | 'no2' | 'o3';
export type PollutantKey = PollutantId;
export type PollutantUnit = 'µg/m³' | 'mg/m³';

export interface PollutantDefinition {
  id: PollutantId;
  key: PollutantId;
  label: string;
  unit: PollutantUnit;
  decimals: number;
}

/** Concentration only: these are not AQI thresholds or health classifications. */
export const POLLUTANTS: readonly PollutantDefinition[] = [
  { id: 'pm25', key: 'pm25', label: 'PM2.5', unit: 'µg/m³', decimals: 1 },
  { id: 'pm10', key: 'pm10', label: 'PM10', unit: 'µg/m³', decimals: 1 },
  { id: 'so2', key: 'so2', label: 'SO₂', unit: 'µg/m³', decimals: 1 },
  { id: 'no2', key: 'no2', label: 'NO₂', unit: 'µg/m³', decimals: 1 },
  { id: 'o3', key: 'o3', label: 'O₃', unit: 'µg/m³', decimals: 1 },
];

export const POLLUTANT_BY_ID = Object.fromEntries(POLLUTANTS.map(item => [item.id, item])) as Record<PollutantId, PollutantDefinition>;
export const getPollutant = (id: PollutantId): PollutantDefinition => POLLUTANT_BY_ID[id];

type RecordLike = Record<string, unknown>;
const record = (value: unknown): value is RecordLike => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Canonical point reader; absent, negative and non-finite concentrations remain unavailable. */
export function readPollutant(point: unknown, id: PollutantId): number | null {
  if (!POLLUTANT_BY_ID[id] || !record(point) || !record(point.pollutants)) return null;
  const value = point.pollutants[id];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Enable a channel only with its exact unit and complete hourly coverage for every canonical site. */
export function availablePollutants(data: unknown): PollutantId[] {
  if (!record(data) || !record(data.meta) || !record(data.meta.pollutant_units)
    || !Array.isArray(data.stations) || !data.stations.length || !Array.isArray(data.forecast)) return [];
  const units = data.meta.pollutant_units;
  const stationIds = data.stations.map(site => record(site) && typeof site.id === 'string' ? site.id : null);
  if (stationIds.some(id => id === null) || new Set(stationIds).size !== stationIds.length) return [];
  const first = typeof data.meta.forecast_start === 'string' ? Date.parse(data.meta.forecast_start) : NaN;
  if (!Number.isFinite(first)) return [];
  const points = new Map<string, unknown>();
  for (const point of data.forecast) {
    if (!record(point) || typeof point.station_id !== 'string' || !stationIds.includes(point.station_id)
      || typeof point.horizon_h !== 'number' || !Number.isInteger(point.horizon_h) || point.horizon_h < 0 || point.horizon_h > 24
      || typeof point.timestamp !== 'string' || Date.parse(point.timestamp) !== first + point.horizon_h * 3_600_000) return [];
    const key = `${point.station_id}:${point.horizon_h}`;
    if (points.has(key)) return [];
    points.set(key, point);
  }
  if (points.size !== stationIds.length * 25) return [];
  return POLLUTANTS.filter(item => units[item.id] === item.unit
    && stationIds.every(id => Array.from({ length: 25 }, (_, hour) => readPollutant(points.get(`${id}:${hour}`), item.id)).every(value => value !== null)))
    .map(item => item.id);
}

export interface PollutantSeriesPoint { hour: number; timestamp: string; value: number }

/** Published valid endpoints only; never fills absent measurements with zero. */
export function pollutantSeries(data: ForecastDataset, stationId: string, id: PollutantId): PollutantSeriesPoint[] {
  return data.forecast.filter(point => point.station_id === stationId)
    .flatMap(point => {
      const value = readPollutant(point, id);
      return value === null ? [] : [{ hour: point.horizon_h, timestamp: point.timestamp, value }];
    }).sort((a, b) => a.hour - b.hour);
}

/** Interpolates two existing endpoints within 0…24 h; unavailable history is never invented here. */
export function pollutantAt(data: ForecastDataset, stationId: string, hour: number, id: PollutantId): number | null {
  if (!Number.isFinite(hour) || hour < 0 || hour > 24) return null;
  const lower = Math.floor(hour), points = data.forecast.filter(point => point.station_id === stationId);
  const a = readPollutant(points.find(point => point.horizon_h === lower), id);
  if (a === null || Number.isInteger(hour)) return a;
  const b = readPollutant(points.find(point => point.horizon_h === lower + 1), id);
  return b === null ? null : a + (b - a) * (hour - lower);
}

export interface SimulatedForecastDataset extends ForecastDataset {
  meta: ForecastDataset['meta'] & {
    pollutant_units: Record<PollutantId, PollutantUnit> & { pm25: 'µg/m³' };
    air_data_are_simulated: true;
    simulation: {
      kind: 'SIMULATED'; generator: string; seed: number; observed: false;
      baseline_pm25: string; added_channels: string[]; description: string;
    };
  };
  forecast: Array<ForecastDataset['forecast'][number] & { pollutants: Record<PollutantId, number> }>;
}

/** A fresh canonical payload; callers pass this through toLabDataset, retaining source:'mock'. */
export function loadSimulatedDataset(): SimulatedForecastDataset {
  return structuredClone(simulatedDataset) as SimulatedForecastDataset;
}
