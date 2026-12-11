import { evaluateScenario, ScenarioError } from './scenario';
import type { ForecastDataset, ScenarioEvaluation, ScenarioInput, Station } from './types';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;
const STEP = 30 * MINUTE;
const EPSILON = 1e-9;
const MINIMUM_IMPROVEMENT = 1;

export interface ExplorationOptions {
  /** Explicit clock; the sample dataset uses its fixed issue time. */
  decisionTime: string;
  /** Straight-line distance from the original site, in kilometres (0–40). Zero keeps the original site only. */
  maxDistanceKm: number;
  /** Maximum absolute change to the original start time, in hours (0–8). */
  maxShiftHours: number;
  /** Symmetric user-selected stress assumption (0–40%), not a statistical interval. */
  errorPercent: number;
}

export interface ExplorationCandidate {
  evaluation: ScenarioEvaluation;
  distanceKm: number;
  /** Signed: negative means earlier than the original start. */
  shiftHours: number;
  /** Null when the baseline is zero: a relative percentage then has no denominator. */
  reductionPercent: number | null;
  worstCaseReductionPercent: number | null;
  /** Meets the nominal reduction threshold of at least 1%. */
  improved: boolean;
  /** Still meets the 1% threshold under the selected opposing-error stress assumption. */
  robust: boolean;
  /** Non-dominated in distance/load; exact objective ties use the smallest absolute time shift. */
  pareto: boolean;
}

export interface ExplorationCounts {
  totalStations: number;
  unsupportedStations: number;
  supportedStations: number;
  outsideRadiusStations: number;
  eligibleStations: number;
  /** Local half-hour grid starts within coverage, plus an exact non-grid original start when necessary. */
  startTimesConsidered: number;
  /** Eligible sites × start times. The following exclusions are mutually exclusive, in listed order. */
  combinationsConsidered: number;
  excludedOriginal: number;
  excludedCoverage: number;
  excludedPast: number;
  excludedDaylight: number;
  excludedShift: number;
  /** All feasible alternatives, including unchanged/worse load, for a complete trade-off view. */
  eligible: number;
  improved: number;
  robust: number;
  pareto: number;
}

export interface ExplorationResult {
  baseline: ScenarioEvaluation;
  candidates: ExplorationCandidate[];
  /** Lowest-load alternative that improves at least 1%; null if none qualifies. */
  best: ExplorationCandidate | null;
  candidateCount: number;
  counts: ExplorationCounts;
  options: ExplorationOptions;
  minimumImprovementPercent: number;
  notes: string[];
}

function requireRange(value: unknown, label: string, maximum: number): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > maximum) {
    throw new ScenarioError('INVALID_EXPLORATION_OPTION', `${label} 必须是 0 至 ${maximum} 范围内的有限数值。`);
  }
}

function planningTime(value: unknown): number {
  if (typeof value !== 'string' || !/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new ScenarioError('INVALID_TIME', 'decisionTime 必须是含时区的有效 ISO 时间。');
  }
  return Date.parse(value);
}

function isoAtOffset(at: number, offsetMinutes: number): string {
  const local = new Date(at + offsetMinutes * MINUTE).toISOString().slice(0, 19);
  const absolute = Math.abs(offsetMinutes);
  return `${local}${offsetMinutes < 0 ? '-' : '+'}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
}

/** Geographic great-circle separation; no routing, travel-time or route-exposure claim. */
export function stationDistanceKm(a: Pick<Station, 'lat' | 'lon'>, b: Pick<Station, 'lat' | 'lon'>): number {
  const radians = Math.PI / 180;
  const dLat = (b.lat - a.lat) * radians;
  const dLon = (b.lon - a.lon) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}

function compare(a: ExplorationCandidate, b: ExplorationCandidate): number {
  return a.evaluation.relativeLoad - b.evaluation.relativeLoad || a.distanceKm - b.distanceKm ||
    Math.abs(a.shiftHours) - Math.abs(b.shiftHours) ||
    Date.parse(a.evaluation.input.startTime) - Date.parse(b.evaluation.input.startTime) ||
    a.evaluation.input.stationId.localeCompare(b.evaluation.input.stationId);
}

/**
 * Explore full-duration alternatives within distance/time constraints.
 *
 * evaluateScenario validates the dataset and the baseline once. The immutable local
 * hourly index below then uses the same piecewise-linear trapezoidal integral for
 * every candidate, without validating/scanning all forecast records repeatedly.
 *
 * Usage: exploreDecisions(data, plan, { decisionTime: data.meta.generated_at,
 *   maxDistanceKm: 5, maxShiftHours: 3, errorPercent: 15 });
 */
export function exploreDecisions(data: ForecastDataset, plan: ScenarioInput, options: ExplorationOptions): ExplorationResult {
  if (!options || typeof options !== 'object') throw new ScenarioError('INVALID_EXPLORATION_OPTION', '缺少决策探索约束。');
  requireRange(options.maxDistanceKm, '场地半径（km）', 40);
  requireRange(options.maxShiftHours, '时间调整范围（h）', 8);
  requireRange(options.errorPercent, '偏差压力（%）', 40);
  const decision = planningTime(options.decisionTime);
  const baseline = evaluateScenario(data, plan);
  const originalStart = Date.parse(plan.startTime);
  if (originalStart < decision) throw new ScenarioError('PAST_PLAN', '原计划早于决策时刻，请先选择尚未开始的活动。');
  const first = Date.parse(data.meta.forecast_start);
  const last = Date.parse(data.meta.forecast_end);
  const offset = data.meta.utc_offset_minutes;
  const offsetMs = offset * MINUTE;
  const duration = plan.durationMinutes * MINUTE;
  const source = data.stations.find(station => station.id === plan.stationId)!;
  const series = new Map<string, Float64Array>(data.stations.map(station => [station.id, new Float64Array(25)]));
  for (const point of data.forecast) series.get(point.station_id)![point.horizon_h] = point.pollutants.pm25;

  const valueAt = (values: Float64Array, at: number) => {
    const position = (at - first) / HOUR;
    const lower = Math.floor(position);
    if (lower === 24 || Number.isInteger(position)) return values[lower];
    return values[lower] + (values[lower + 1] - values[lower]) * (position - lower);
  };
  const evaluate = (stationId: string, start: number): ScenarioEvaluation => {
    const end = start + duration;
    const values = series.get(stationId)!;
    let concentrationTime = 0;
    let left = start;
    while (left < end) {
      const nextKnot = first + (Math.floor((left - first) / HOUR) + 1) * HOUR;
      const right = Math.min(end, nextKnot);
      concentrationTime += (valueAt(values, left) + valueAt(values, right)) / 2 * ((right - left) / HOUR);
      left = right;
    }
    const relativeLoad = concentrationTime * plan.activityWeight;
    if (!Number.isFinite(relativeLoad)) throw new ScenarioError('INVALID_NUMBER', '活动权重过大，计算结果超出数值范围。');
    return {
      input: { ...plan, stationId, startTime: isoAtOffset(start, offset) },
      endTime: isoAtOffset(end, offset),
      meanPm25: concentrationTime / (plan.durationMinutes / 60), concentrationTime,
      relativeLoad, loadUnit: 'µg·h/m³ × 活动权重',
    };
  };

  const counts: ExplorationCounts = {
    totalStations: data.stations.length, unsupportedStations: 0, supportedStations: 0,
    outsideRadiusStations: 0, eligibleStations: 0, startTimesConsidered: 0,
    combinationsConsidered: 0, excludedOriginal: 0, excludedCoverage: 0, excludedPast: 0,
    excludedDaylight: 0, excludedShift: 0, eligible: 0, improved: 0, robust: 0, pareto: 0,
  };
  const stations: Array<{ station: Station; distanceKm: number }> = [];
  for (const station of data.stations) {
    if (!station.supported_activities.includes(plan.activityId)) { counts.unsupportedStations++; continue; }
    counts.supportedStations++;
    const distanceKm = stationDistanceKm(source, station);
    if ((options.maxDistanceKm === 0 && station.id !== source.id) || distanceKm > options.maxDistanceKm + EPSILON) {
      counts.outsideRadiusStations++; continue;
    }
    stations.push({ station, distanceKm });
  }
  counts.eligibleStations = stations.length;
  const starts = new Set<number>();
  for (let at = Math.ceil((first + offsetMs) / STEP) * STEP - offsetMs; at <= last; at += STEP) starts.add(at);
  // An exact original time (e.g. 10:15) permits pure site changes without an unintended time shift.
  starts.add(originalStart);
  const sortedStarts = [...starts].sort((a, b) => a - b);
  counts.startTimesConsidered = sortedStarts.length;
  counts.combinationsConsidered = stations.length * sortedStarts.length;
  const candidates: ExplorationCandidate[] = [];
  const error = options.errorPercent / 100;
  for (const { station, distanceKm } of stations) for (const start of sortedStarts) {
    const end = start + duration;
    if (station.id === plan.stationId && start === originalStart) { counts.excludedOriginal++; continue; }
    if (start < first || end > last) { counts.excludedCoverage++; continue; }
    if (start < decision) { counts.excludedPast++; continue; }
    const localDay = Math.floor((start + offsetMs) / DAY) * DAY;
    if (start + offsetMs < localDay + 8 * HOUR || end + offsetMs > localDay + 19 * HOUR) {
      counts.excludedDaylight++; continue;
    }
    const shiftHours = (start - originalStart) / HOUR;
    if (Math.abs(shiftHours) > options.maxShiftHours + EPSILON) { counts.excludedShift++; continue; }
    const evaluation = evaluate(station.id, start);
    const reductionPercent = baseline.relativeLoad > 0 ? (1 - evaluation.relativeLoad / baseline.relativeLoad) * 100 : null;
    const worstCaseReductionPercent = baseline.relativeLoad > 0 ?
      (1 - evaluation.relativeLoad * (1 + error) / (baseline.relativeLoad * (1 - error))) * 100 : null;
    const improved = reductionPercent !== null && reductionPercent + EPSILON >= MINIMUM_IMPROVEMENT;
    const robust = improved && worstCaseReductionPercent !== null && worstCaseReductionPercent + EPSILON >= MINIMUM_IMPROVEMENT;
    candidates.push({ evaluation, distanceKm, shiftHours, reductionPercent, worstCaseReductionPercent, improved, robust, pareto: false });
  }

  // At equal distance the lowest load is first; equal objective pairs retain the
  // least disruptive time change, then the earlier time and lexical station ID.
  const byDistance = [...candidates].sort((a, b) => a.distanceKm - b.distanceKm || compare(a, b));
  let minimumLoad = Infinity;
  for (const candidate of byDistance) {
    if (candidate.evaluation.relativeLoad < minimumLoad - EPSILON) {
      candidate.pareto = true;
      minimumLoad = candidate.evaluation.relativeLoad;
    }
  }
  candidates.sort(compare);
  counts.eligible = candidates.length;
  counts.improved = candidates.filter(candidate => candidate.improved).length;
  counts.robust = candidates.filter(candidate => candidate.robust).length;
  counts.pareto = candidates.filter(candidate => candidate.pareto).length;
  return {
    baseline, candidates, best: candidates.find(candidate => candidate.improved) ?? null,
    candidateCount: candidates.length, counts, options: { ...options }, minimumImprovementPercent: MINIMUM_IMPROVEMENT,
    notes: [
      '保持活动类型、权重和完整时长；仅搜索支持该活动的站点、当地 08:00–19:00 内的完整活动区间，且开始时间不早于决策时刻，不作预测外推。',
      '时间候选按当地每半小时枚举；额外保留原始精确开始时间用于只换地点。原场地原时间仅作为对照，从候选中排除。',
      '距离是原场地与候选场地之间的球面直线距离，不是步行路线、道路距离或到达时间；半径为 0 时仅调整原场地的活动时间。',
      '全部可行候选用于展示权衡；至少降低 1% 相对暴露负荷才列入推荐。按负荷、距离、时间位移绝对值、较早时刻、站点 ID 排序。',
      '偏差压力测试将原负荷乘以 (1−偏差比例)、候选负荷乘以 (1＋偏差比例)；仍至少改善 1% 时标为抗偏差。它不是统计置信度或经验证的误差分布。',
      '帕累托前沿比较距离与负荷：不存在另一候选在两项均不更差且至少一项更好。两项目标相同只保留时间位移最小的一项作为展示代表。',
      '负荷按相邻整点浓度线性插值后对完整活动区间作梯形积分，再乘以自定义活动权重。此指标不是吸入剂量、官方 AQI 或医学风险；低负荷不等于已证明安全。',
      '当原方案负荷为 0 时，改善百分比无定义，显示为空且不产生改善推荐。站点活动支持与空气数据以当前数据集声明为准。',
    ],
  };
}
