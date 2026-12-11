import type {
  ActivityId, ForecastDataset, ForecastPoint, RecommendationKind,
  RecommendationOptions, RecommendationResult, ScenarioAlternative,
  ScenarioEvaluation, ScenarioInput,
} from './types';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;
const EPSILON = 1e-9;
const ACTIVITY_IDS: ActivityId[] = ['sports_day', 'running', 'outdoor_class', 'commute'];

export class ScenarioError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ScenarioError';
    this.code = code;
  }
}

function requireCondition(condition: unknown, code: string, message: string): asserts condition {
  if (!condition) throw new ScenarioError(code, message);
}

function object(value: unknown, label: string): Record<string, unknown> {
  requireCondition(value !== null && typeof value === 'object' && !Array.isArray(value), 'INVALID_SCHEMA', `${label} 必须是对象。`);
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string): string {
  requireCondition(typeof value === 'string' && value.trim().length > 0, 'INVALID_SCHEMA', `${label} 必须是非空文本。`);
  return value;
}

function finiteNumber(value: unknown, label: string, min = -Infinity, max = Infinity): number {
  requireCondition(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max, 'INVALID_NUMBER', `${label} 必须是 ${min} 至 ${max} 范围内的有限数值。`);
  return value;
}

function parseTime(value: unknown, label: string): number {
  const string = text(value, label);
  requireCondition(/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(string), 'INVALID_TIME', `${label} 必须是含时区的 ISO 时间。`);
  const parsed = Date.parse(string);
  requireCondition(Number.isFinite(parsed), 'INVALID_TIME', `${label} 不是有效时间。`);
  return parsed;
}

/** Strict import adapter validation: complete hourly PM2.5 coverage, no silent fill or extrapolation. */
export function validateDataset(input: unknown): asserts input is ForecastDataset {
  const data = object(input, 'dataset');
  const meta = object(data.meta, 'meta');
  requireCondition(meta.schema_version === '1.0', 'INVALID_SCHEMA', '仅支持 schema_version 1.0。');
  for (const field of ['city', 'dataset_label', 'source_details', 'timezone', 'coordinate_system', 'disclaimer', 'explanation_note']) text(meta[field], `meta.${field}`);
  requireCondition(meta.source === 'mock' || meta.source === 'model', 'INVALID_SOURCE', 'meta.source 必须是 mock 或 model。');
  if (meta.source === 'model') text(meta.model_version, '真实模型的 model_version');
  else requireCondition(meta.model_version === null || typeof meta.model_version === 'string', 'INVALID_SCHEMA', 'model_version 必须是文本或 null。');
  requireCondition(typeof meta.coordinates_are_fictional === 'boolean', 'INVALID_SCHEMA', '必须明确声明 coordinates_are_fictional。');
  const offset = finiteNumber(meta.utc_offset_minutes, 'utc_offset_minutes', -840, 840);
  requireCondition(Number.isInteger(offset), 'INVALID_SCHEMA', 'UTC 偏移量必须是整数分钟。');
  requireCondition(object(meta.pollutant_units, 'pollutant_units').pm25 === 'µg/m³', 'INVALID_UNIT', 'PM2.5 单位必须为 µg/m³。');
  parseTime(meta.generated_at, 'generated_at');
  const first = parseTime(meta.forecast_start, 'forecast_start');
  const last = parseTime(meta.forecast_end, 'forecast_end');
  requireCondition(last - first === DAY, 'INVALID_COVERAGE', '数据覆盖必须为完整 24 小时，包含两端点。');
  requireCondition(Array.isArray(data.stations) && data.stations.length > 0, 'MISSING_STATIONS', '至少需要一个站点。');
  const stationIds = new Set<string>();
  for (const entry of data.stations) {
    const station = object(entry, 'station');
    const id = text(station.id, 'station.id');
    requireCondition(!stationIds.has(id), 'DUPLICATE_STATION', `站点 ${id} 重复。`);
    stationIds.add(id);
    text(station.name, 'station.name');
    if (station.zone !== undefined) requireCondition(['north', 'central', 'south', 'yanghu', 'east'].includes(station.zone as string), 'INVALID_ZONE', `${id} 的展示片区无效。`);
    if (station.areaLabel !== undefined) text(station.areaLabel, `${id}.areaLabel`);
    finiteNumber(station.lat, `${id}.lat`, -90, 90);
    finiteNumber(station.lon, `${id}.lon`, -180, 180);
    finiteNumber(station.x, `${id}.x`, 0, 100);
    finiteNumber(station.y, `${id}.y`, 0, 100);
    requireCondition(Array.isArray(station.supported_activities) && station.supported_activities.length > 0, 'INVALID_ACTIVITIES', `${id} 必须声明可承办活动。`);
    requireCondition(new Set(station.supported_activities).size === station.supported_activities.length, 'INVALID_ACTIVITIES', `${id} 的活动类型重复。`);
    for (const activity of station.supported_activities) requireCondition(ACTIVITY_IDS.includes(activity as ActivityId), 'INVALID_ACTIVITIES', `${id} 的活动类型未知。`);
  }
  requireCondition(Array.isArray(data.forecast), 'MISSING_FORECAST', '缺少 forecast 数组。');
  const available = new Set<string>();
  for (const entry of data.forecast) {
    const point = object(entry, 'forecast point');
    const id = text(point.station_id, 'forecast.station_id');
    requireCondition(stationIds.has(id), 'UNKNOWN_STATION', `预测引用未知站点 ${id}。`);
    const at = parseTime(point.timestamp, 'forecast.timestamp');
    const horizon = finiteNumber(point.horizon_h, 'horizon_h', 0, 24);
    requireCondition(Number.isInteger(horizon) && at === first + horizon * HOUR, 'INVALID_HORIZON', `${id} 的 timestamp 与 horizon_h 不一致。`);
    finiteNumber(object(point.pollutants, 'pollutants').pm25, `${id}.pm25`, 0);
    const key = `${id}:${at}`;
    requireCondition(!available.has(key), 'DUPLICATE_FORECAST', `${id} 存在重复预测时刻。`);
    available.add(key);
  }
  for (const id of stationIds) for (let horizon = 0; horizon <= 24; horizon++) {
    requireCondition(available.has(`${id}:${first + horizon * HOUR}`), 'MISSING_FORECAST', `${id} 缺少 +${horizon}h 预测，不进行补值或外推。`);
  }
  requireCondition(Array.isArray(data.explanations), 'INVALID_EXPLANATION', 'explanations 必须是数组；没有解释时请提供空数组。');
  const explanationKeys = new Set<string>();
  const groupNames = ['regional_background', 'local_history', 'neighbor_stations', 'meteorology', 'cross_pollutant'];
  for (const entry of data.explanations) {
    const explanation = object(entry, 'explanation');
    const id = text(explanation.station_id, 'explanation.station_id');
    const at = parseTime(explanation.timestamp, 'explanation.timestamp');
    const key = `${id}:${at}`;
    requireCondition(available.has(key), 'INVALID_EXPLANATION', '解释必须对应已有站点预测时刻。');
    requireCondition(!explanationKeys.has(key), 'INVALID_EXPLANATION', '解释记录重复。');
    explanationKeys.add(key);
    requireCondition(explanation.source === 'mock' || explanation.source === 'model', 'INVALID_EXPLANATION', '每条解释必须声明 mock 或 model 来源。');
    text(explanation.method, 'explanation.method');
    requireCondition(Array.isArray(explanation.groups) && explanation.groups.length > 0, 'INVALID_EXPLANATION', '解释分组不能为空。');
    let sum = 0;
    const seen = new Set<string>();
    for (const entry of explanation.groups) {
      const group = object(entry, 'explanation group');
      const name = text(group.name, 'group.name');
      requireCondition(groupNames.includes(name) && !seen.has(name), 'INVALID_EXPLANATION', '解释分组名称无效或重复。');
      seen.add(name);
      sum += finiteNumber(group.value, 'group.value', 0, 1);
    }
    requireCondition(Math.abs(sum - 1) < 1e-6, 'INVALID_EXPLANATION', '每条解释的相对信息占比之和必须为 1。');
  }
}

type Context = { data: ForecastDataset; first: number; last: number; series: Map<string, ForecastPoint[]> };

function context(data: ForecastDataset): Context {
  validateDataset(data);
  const series = new Map<string, ForecastPoint[]>(data.stations.map(station => [station.id, []]));
  for (const point of data.forecast) series.get(point.station_id)!.push(point);
  for (const points of series.values()) points.sort((a, b) => a.horizon_h - b.horizon_h);
  return { data, first: Date.parse(data.meta.forecast_start), last: Date.parse(data.meta.forecast_end), series };
}

function valueAt(ctx: Context, stationId: string, at: number): number {
  const points = ctx.series.get(stationId);
  requireCondition(points, 'UNKNOWN_STATION', `未知站点 ${stationId}。`);
  requireCondition(at >= ctx.first && at <= ctx.last, 'OUT_OF_COVERAGE', '所选时刻超出预测覆盖，不进行外推。');
  const position = (at - ctx.first) / HOUR;
  const lower = Math.floor(position);
  if (lower === 24 || Number.isInteger(position)) return points[lower].pollutants.pm25;
  const fraction = position - lower;
  return points[lower].pollutants.pm25 * (1 - fraction) + points[lower + 1].pollutants.pm25 * fraction;
}

/** Linear interpolation between adjacent measured/model/mock hourly endpoints. */
export function interpolatePm25(data: ForecastDataset, stationId: string, timestamp: string): number {
  return valueAt(context(data), stationId, parseTime(timestamp, 'timestamp'));
}

function isoAtOffset(at: number, offsetMinutes: number): string {
  const local = new Date(at + offsetMinutes * MINUTE).toISOString().slice(0, 19);
  const sign = offsetMinutes < 0 ? '-' : '+';
  const absolute = Math.abs(offsetMinutes);
  return `${local}${sign}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
}

function evaluate(ctx: Context, input: ScenarioInput): ScenarioEvaluation {
  requireCondition([30, 60, 120].includes(input.durationMinutes), 'INVALID_DURATION', '活动时长仅支持 30、60、120 分钟。');
  finiteNumber(input.activityWeight, 'activityWeight', Number.MIN_VALUE);
  requireCondition(ACTIVITY_IDS.includes(input.activityId), 'INVALID_ACTIVITIES', '活动类型未知。');
  const station = ctx.data.stations.find(station => station.id === input.stationId);
  requireCondition(station, 'UNKNOWN_STATION', `未知站点 ${input.stationId}。`);
  requireCondition(station.supported_activities.includes(input.activityId), 'UNSUPPORTED_ACTIVITY', `${station.name} 未声明可承办此活动。`);
  const start = parseTime(input.startTime, 'startTime');
  const end = start + input.durationMinutes * MINUTE;
  requireCondition(start >= ctx.first && end <= ctx.last, 'OUT_OF_COVERAGE', '活动全程必须处于预测覆盖内。');
  const knots = [start];
  for (let at = ctx.first + HOUR; at < end; at += HOUR) if (at > start) knots.push(at);
  knots.push(end);
  let concentrationTime = 0;
  for (let index = 1; index < knots.length; index++) {
    const left = knots[index - 1], right = knots[index];
    concentrationTime += (valueAt(ctx, input.stationId, left) + valueAt(ctx, input.stationId, right)) / 2 * (right - left) / HOUR;
  }
  const relativeLoad = concentrationTime * input.activityWeight;
  requireCondition(Number.isFinite(relativeLoad), 'INVALID_NUMBER', '活动权重过大，计算结果超出数值范围。');
  return {
    input: { ...input }, endTime: isoAtOffset(end, ctx.data.meta.utc_offset_minutes),
    meanPm25: concentrationTime / (input.durationMinutes / 60), concentrationTime,
    relativeLoad, loadUnit: 'µg·h/m³ × 活动权重',
  };
}

/** Integral of concentration over the complete duration, multiplied by a user-defined activity weight. */
export function evaluateScenario(data: ForecastDataset, input: ScenarioInput): ScenarioEvaluation {
  return evaluate(context(data), input);
}

function inDaylight(start: number, end: number, offsetMinutes: number, firstHour: number, lastHour: number): boolean {
  const shiftedStart = start + offsetMinutes * MINUTE;
  const dayStart = Math.floor(shiftedStart / DAY) * DAY;
  return shiftedStart >= dayStart + firstHour * HOUR && end + offsetMinutes * MINUTE <= dayStart + lastHour * HOUR;
}

function compare(a: ScenarioEvaluation, b: ScenarioEvaluation): number {
  return a.relativeLoad - b.relativeLoad || Date.parse(a.input.startTime) - Date.parse(b.input.startTime) || a.input.stationId.localeCompare(b.input.stationId);
}

/** Best feasible choice from each of the three change categories; ranking has no clipping or saturation. */
export function recommendScenarios(data: ForecastDataset, input: ScenarioInput, options: RecommendationOptions): RecommendationResult {
  const ctx = context(data);
  const baseline = evaluate(ctx, input);
  const decision = parseTime(options.decisionTime, 'decisionTime');
  const originalStart = Date.parse(input.startTime);
  requireCondition(originalStart >= decision, 'PAST_PLAN', '原计划早于决策时刻，请先选择尚未开始的活动。');
  const firstHour = options.daylightStartHour ?? 8;
  const lastHour = options.daylightEndHour ?? 19;
  requireCondition(Number.isInteger(firstHour) && Number.isInteger(lastHour) && firstHour >= 0 && lastHour <= 24 && firstHour < lastHour, 'INVALID_DAYLIGHT', '白天活动窗口无效。');
  const step = options.candidateStepMinutes ?? 60;
  requireCondition(step === 30 || step === 60, 'INVALID_STEP', '候选起点步长仅支持 30 或 60 分钟。');
  const threshold = options.minimumImprovementFraction ?? 0.01;
  finiteNumber(threshold, 'minimumImprovementFraction', 0, 1);
  const categories: Record<RecommendationKind, ScenarioEvaluation[]> = { time: [], place: [], combined: [] };
  const eligible = data.stations.filter(station => station.supported_activities.includes(input.activityId));
  const duration = input.durationMinutes * MINUTE;
  const add = (stationId: string, start: number, kind: RecommendationKind) => {
    if (start < decision || start < ctx.first || start + duration > ctx.last) return;
    if (!inDaylight(start, start + duration, data.meta.utc_offset_minutes, firstHour, lastHour)) return;
    categories[kind].push(evaluate(ctx, { ...input, stationId, startTime: isoAtOffset(start, data.meta.utc_offset_minutes) }));
  };
  // Same-time alternatives retain the exact original minute, including non-grid start times.
  for (const station of eligible) if (station.id !== input.stationId) add(station.id, originalStart, 'place');
  // Candidate start times align with local wall-clock 00/30 minutes, not with the issue timestamp.
  const offsetMs = data.meta.utc_offset_minutes * MINUTE;
  const earliest = Math.max(ctx.first, decision);
  const firstCandidate = Math.ceil((earliest + offsetMs) / (step * MINUTE)) * step * MINUTE - offsetMs;
  for (let start = firstCandidate; start + duration <= ctx.last; start += step * MINUTE) {
    if (start === originalStart) continue;
    add(input.stationId, start, 'time');
    for (const station of eligible) if (station.id !== input.stationId) add(station.id, start, 'combined');
  }
  const candidatesByKind = { time: categories.time.length, place: categories.place.length, combined: categories.combined.length };
  const recommendations: ScenarioAlternative[] = [];
  for (const kind of ['time', 'place', 'combined'] as const) {
    categories[kind].sort(compare);
    const best = categories[kind][0];
    if (!best || baseline.relativeLoad <= 0) continue;
    const absoluteReduction = baseline.relativeLoad - best.relativeLoad;
    const fraction = absoluteReduction / baseline.relativeLoad;
    if (absoluteReduction > EPSILON && fraction + EPSILON >= threshold) recommendations.push({
      ...best, kind, absoluteReduction, reductionPercent: fraction * 100, candidateCount: categories[kind].length,
    });
  }
  recommendations.sort(compare);
  return {
    baseline, recommendations,
    search: {
      decisionTime: options.decisionTime, candidateStepMinutes: step,
      daylightStartHour: firstHour, daylightEndHour: lastHour,
      minimumImprovementFraction: threshold, candidatesByKind,
      ranking: '各类先按未截断相对暴露负荷升序；同负荷按开始时间、站点 ID 排序。各取最优且改善至少阈值的一项，再按相同规则排列。',
    },
    notes: [
      '相对暴露负荷 = 活动权重 × PM2.5 浓度的时间积分。浓度在相邻整点间线性插值，并对完整活动区间作梯形积分。',
      '活动权重为自定义示例规则，无生理或医学标定；本指标不是吸入剂量、官方 AQI 或医学风险。',
      '替代方案保持原活动类型、权重与持续时间；仅搜索已声明支持该活动且全程落入白天窗口的地点和时段。',
      '负荷下降指活动方案之间的相对比较，不表示污染物减排或空气浓度被活动调整改变。',
      '示例时钟仅用于复现场景；真实使用必须传入实际决策时间。低负荷不等于已证明安全或适宜开展活动。',
    ],
  };
}
