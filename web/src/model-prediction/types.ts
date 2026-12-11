import type { LabDataset } from '../data/schema-v2';

export const MODEL_POLLUTANTS = [
  { id: 'pm25', label: 'PM2.5', unit: 'µg/m³' },
  { id: 'pm10', label: 'PM10', unit: 'µg/m³' },
  { id: 'so2', label: 'SO₂', unit: 'µg/m³' },
  { id: 'no2', label: 'NO₂', unit: 'µg/m³' },
  { id: 'o3', label: 'O₃', unit: 'µg/m³' },
] as const;
export type ModelPollutant = typeof MODEL_POLLUTANTS[number]['id'];
export type ModelConcentrations = Record<ModelPollutant, number>;
export interface PredictionStation {
  id: string; name: string; lat: number; lon: number; in_map_scope: boolean;
}
export interface PredictionModel {
  name: string; version: string; seed: number; input_length: number; pred_len: number;
  variables: ModelPollutant[]; units: Record<ModelPollutant, 'µg/m³'>;
}
export interface PredictionStatus {
  available: boolean; model: PredictionModel; default_origin: string;
  origin_min: string; origin_max: string; stations: PredictionStation[];
  feature_columns: string[]; message?: string;
}
export interface PredictionRequest {
  mode: 'historical_replay' | 'uploaded_history'; origin?: string; history_csv?: string;
}
export interface PredictionPoint {
  station_id: string; timestamp: string; horizon_h: number;
  pollutants: ModelConcentrations; raw_pollutants: ModelConcentrations;
}
export interface PredictionResult {
  schema: 'ecobreath-destformer-result/1.0'; run_id: string; produced_at: string;
  model: PredictionModel & { checkpoint_sha256: string };
  input: { mode: PredictionRequest['mode']; history_start: string; history_end: string; source: string; timezone: string };
  stations: PredictionStation[]; forecast: PredictionPoint[];
  postprocessing: { kind: 'negative_to_zero'; negative_count: number; description: string };
  map_dataset: LabDataset | null;
}
export interface PredictionBridge {
  status(): Promise<PredictionStatus>;
  predict(request: PredictionRequest): Promise<PredictionResult>;
  cancel(): Promise<void>;
  latest?(): Promise<{result:unknown|null;source:'saved'|'bundled'|'none'}>;
}
declare global { interface Window { ecoPrediction?: PredictionBridge } }
