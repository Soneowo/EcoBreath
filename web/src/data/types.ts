export type DataSource = 'mock' | 'model';
export type ActivityId = 'sports_day' | 'running' | 'outdoor_class' | 'commute';
export type DurationMinutes = 30 | 60 | 120;
export type RecommendationKind = 'time' | 'place' | 'combined';

export interface DatasetMeta {
  schema_version: '1.0';
  city: string;
  generated_at: string;
  forecast_start: string;
  forecast_end: string;
  source: DataSource;
  model_version: string | null;
  dataset_label: string;
  source_details: string;
  timezone: string;
  utc_offset_minutes: number;
  pollutant_units: { pm25: 'µg/m³'; pm10?: 'µg/m³'; so2?: 'µg/m³'; no2?: 'µg/m³'; o3?: 'µg/m³' };
  coordinates_are_fictional: boolean;
  coordinate_system: string;
  disclaimer: string;
  explanation_note: string;
}

export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  x: number;
  y: number;
  supported_activities: ActivityId[];
  zone?: 'north' | 'central' | 'south' | 'yanghu' | 'east';
  areaLabel?: string;
}

export interface ForecastPoint {
  station_id: string;
  timestamp: string;
  horizon_h: number;
  pollutants: { pm25: number; pm10?: number; so2?: number; no2?: number; o3?: number };
}

export interface ExplanationGroup {
  name: 'regional_background' | 'local_history' | 'neighbor_stations' | 'meteorology' | 'cross_pollutant';
  value: number;
}

export interface Explanation {
  station_id: string;
  timestamp: string;
  source: DataSource;
  method: string;
  groups: ExplanationGroup[];
}

export interface ForecastDataset {
  meta: DatasetMeta;
  stations: Station[];
  forecast: ForecastPoint[];
  explanations: Explanation[];
}

export interface ScenarioInput {
  stationId: string;
  startTime: string;
  durationMinutes: DurationMinutes;
  activityId: ActivityId;
  activityWeight: number;
}

export interface ScenarioEvaluation {
  input: ScenarioInput;
  endTime: string;
  meanPm25: number;
  concentrationTime: number;
  relativeLoad: number;
  loadUnit: 'µg·h/m³ × 活动权重';
}

export interface ScenarioAlternative extends ScenarioEvaluation {
  kind: RecommendationKind;
  absoluteReduction: number;
  reductionPercent: number;
  candidateCount: number;
}

export interface RecommendationOptions {
  /** Explicit planning clock. Use the fixed issue time for the demo, real current time for live use. */
  decisionTime: string;
  /** Full activity must fit within [08:00,19:00] by default. */
  daylightStartHour?: number;
  daylightEndHour?: number;
  candidateStepMinutes?: 30 | 60;
  /** Relative fraction, default 0.01 (1%). */
  minimumImprovementFraction?: number;
}

export interface RecommendationResult {
  baseline: ScenarioEvaluation;
  recommendations: ScenarioAlternative[];
  search: {
    decisionTime: string;
    candidateStepMinutes: number;
    daylightStartHour: number;
    daylightEndHour: number;
    minimumImprovementFraction: number;
    candidatesByKind: Record<RecommendationKind, number>;
    ranking: string;
  };
  notes: string[];
}

export const ACTIVITY_OPTIONS: ReadonlyArray<{ id: ActivityId; label: string; defaultWeight: number }> = [
  { id: 'sports_day', label: '运动会', defaultWeight: 1.5 },
  { id: 'running', label: '跑步', defaultWeight: 1.8 },
  { id: 'outdoor_class', label: '户外课程', defaultWeight: 1.1 },
  { id: 'commute', label: '步行通勤', defaultWeight: 1.0 },
];

export const DEFAULT_SCENARIO: ScenarioInput = {
  stationId: 'S01',
  startTime: '2026-10-03T16:00:00+08:00',
  durationMinutes: 60,
  activityId: 'sports_day',
  activityWeight: 1.5,
};
