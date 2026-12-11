import type { ForecastDataset } from './types';
import { POLLUTANTS, readPollutant } from './pollutants';

/** Quoting alone does not stop spreadsheet formulas, so neutralize formula-leading cells first. */
const csvCell = (value: unknown): string => {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = /^[\s\uFEFF]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

/** Wide CSV, one actual canonical endpoint per row. Missing channels remain empty. */
export function datasetCsv(data: ForecastDataset): string {
  const meta = data.meta as ForecastDataset['meta'] & {
    air_data_are_simulated?: boolean;
    simulation?: { seed?: number; kind?: string };
    source_kind?: string;
  };
  const units = data.meta.pollutant_units as Partial<Record<string, string>>;
  const names = new Map(data.stations.map(site => [site.id, site.name]));
  const source = meta.air_data_are_simulated || meta.simulation?.kind === 'SIMULATED'
    ? 'SIMULATED / 非实测' : meta.source === 'mock' ? 'MOCK / 非实测' : meta.source_kind ?? 'MODEL';
  const header = ['station_id', 'station_name', 'timestamp', 'horizon_h',
    ...POLLUTANTS.map(pollutant => `${pollutant.label} (${units[pollutant.id] ?? '单位未声明'})`),
    'data_source', 'simulation_seed'];
  const rows: unknown[][] = [header];
  for (const point of data.forecast) rows.push([
    point.station_id, names.get(point.station_id) ?? '', point.timestamp, point.horizon_h,
    ...POLLUTANTS.map(pollutant => readPollutant(point, pollutant.id)),
    source, meta.simulation?.seed ?? '',
  ]);
  return `\uFEFF${rows.map(row => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
