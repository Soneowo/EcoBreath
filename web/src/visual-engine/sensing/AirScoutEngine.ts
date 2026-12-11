import { deriveUnknownGrid, rankSensingCandidates, sensingMetrics, resetSensingExperiment, SENSING_CONFIG, type SensingExperiment, type SensorBudget, type SensingSource } from '../../domain/sensing';
import type { VisualFrame } from '../types/visual.types';
import { stationFogStrength } from '../uncertainty/UncertaintyFog';
import { SCOUT_CONFIG, SCOUT_VALUE_RANGE, type ScoutConfig, type ScoutMetric } from './SCOUT_CONFIG';

export interface ScoutCandidate {
  id: string; name: string; lon: number; lat: number; score: number | null;
  values: Record<ScoutMetric, number | null>; contributions: Record<ScoutMetric, number | null>;
  availableWeight: number; nearestKm: number; addedCoverage: number; coverageGainPercent: number;
  missing: ScoutMetric[]; source: 'SIMULATED' | Exclude<SensingSource, 'DEMO'>; method: string; informationValue: number | null;
}
const metrics = ['spatialGap', 'localVariability', 'interpolationUncertainty', 'coverageGain'] as const;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
function validateConfig(config: ScoutConfig) {
  if (!metrics.every(metric => Number.isFinite(config.weights[metric]) && config.weights[metric] >= 0 && config.weights[metric] <= 100) || metrics.every(metric => config.weights[metric] === 0)) throw new RangeError('感知权重必须在 0–100 内，且至少一个权重大于 0。');
}
function validateExperiment(experiment: SensingExperiment) {
  if (![1, 3, 5].includes(experiment.budget) || new Set(experiment.sites.map(site => site.id)).size !== experiment.sites.length || new Set(experiment.deployedIds).size !== experiment.deployedIds.length || experiment.deployedIds.length > experiment.budget) throw new RangeError('模拟网络预算、节点或部署记录无效。');
  const seeds = new Set(experiment.seedIds);
  if (experiment.seedIds.some(id => !experiment.sites.some(site => site.id === id)) || experiment.deployedIds.some(id => seeds.has(id) || !experiment.sites.some(site => site.id === id && site.deployable && site.role === 'candidate_site'))) throw new RangeError('部署只能选择尚未选中的可部署候选节点。');
}
export function rank(frame: VisualFrame, experiment: SensingExperiment, config: ScoutConfig = SCOUT_CONFIG): ScoutCandidate[] {
  validateConfig(config); validateExperiment(experiment);
  const canonical = new Map(frame.stations.map(station => [station.stationId, station]));
  const beforeGrid = deriveUnknownGrid(experiment), uncoveredCells = beforeGrid.filter(cell => cell.nearestKm > SENSING_CONFIG.coverageRadiusKm);
  const candidates = rankSensingCandidates(experiment);
  return candidates.map(candidate => {
    const station = canonical.get(candidate.id), afterGrid = deriveUnknownGrid({...experiment, deployedIds: [...experiment.deployedIds, candidate.id]});
    const afterDistances = new Map(afterGrid.map(cell => [cell.id, cell.nearestKm]));
    const newGridCoverage = uncoveredCells.filter(cell => afterDistances.get(cell.id)! <= SENSING_CONFIG.coverageRadiusKm).length;
    const values: Record<ScoutMetric, number | null> = {
      spatialGap: clamp(candidate.nearestKm / SENSING_CONFIG.unknownDistanceCapKm),
      localVariability: station && Number.isFinite(station.deltaPerHour) ? clamp(Math.abs(station.deltaPerHour) / SCOUT_VALUE_RANGE.changeMaximum) : null,
      interpolationUncertainty: station ? stationFogStrength(station) * clamp(candidate.nearestKm / SENSING_CONFIG.unknownDistanceCapKm) : null,
      coverageGain: uncoveredCells.length ? newGridCoverage / uncoveredCells.length : 0,
    };
    const availableWeight = metrics.reduce((sum, metric) => sum + (values[metric] === null ? 0 : config.weights[metric]), 0);
    const contributions = Object.fromEntries(metrics.map(metric => [metric, values[metric] === null || !availableWeight ? null : values[metric]! * config.weights[metric] / availableWeight * 100])) as Record<ScoutMetric, number | null>;
    const score = availableWeight ? metrics.reduce((sum, metric) => sum + (contributions[metric] ?? 0), 0) : null;
    return {id: candidate.id, name: candidate.name, lon: candidate.lon, lat: candidate.lat, score, values, contributions, availableWeight,
      nearestKm: candidate.nearestKm, addedCoverage: candidate.addedCoverage, coverageGainPercent: candidate.coverageGainPercent,
      informationValue: station?.informationValue ?? null,
      missing: metrics.filter(metric => values[metric] === null), source: experiment.source === 'DEMO' ? 'SIMULATED' as const : experiment.source,
      method: 'Prototype active-sensing score：四个公开代理的加权均值；缺失项移除，并按可用权重归一化。贪心候选设计实验，不是已验证最优监测网络。'};
  }).sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity) || a.id.localeCompare(b.id, 'en'));
}

export function deploy(experiment: SensingExperiment, siteId: string): SensingExperiment {
  validateExperiment(experiment);
  if (experiment.deployedIds.length >= experiment.budget) return experiment;
  if (experiment.seedIds.includes(siteId) || experiment.deployedIds.includes(siteId) || !experiment.sites.some(site => site.id === siteId && site.deployable && site.role === 'candidate_site')) throw new RangeError('这个位置不是尚未选择的可部署候选节点。');
  return {...experiment, deployedIds: [...experiment.deployedIds, siteId]};
}
export function applyBatch(frame: VisualFrame, experiment: SensingExperiment, config: ScoutConfig = SCOUT_CONFIG): SensingExperiment {
  validateConfig(config); validateExperiment(experiment);
  let current = experiment;
  while (current.deployedIds.length < current.budget) {
    const next = rank(frame, current, config).find(candidate => candidate.score !== null);
    if (!next) break;
    current = deploy(current, next.id);
  }
  return current;
}
export function withBudget(experiment: SensingExperiment, budget: SensorBudget) {
  if (![1, 3, 5].includes(budget)) throw new RangeError('候选预算仅支持 1、3、5。');
  return {...experiment, budget, deployedIds: experiment.deployedIds.slice(0, budget)};
}
export function replayAt(experiment: SensingExperiment, historyIds: readonly string[], step: number): SensingExperiment {
  if (!Number.isInteger(step) || step < 0 || step > historyIds.length || historyIds.length > experiment.budget) throw new RangeError('模拟回放步骤无效。');
  const frame = {...experiment, deployedIds: [...historyIds].slice(0, step)};
  validateExperiment(frame);
  return frame;
}
export function summarize(experiment: SensingExperiment) {
  validateExperiment(experiment);
  const before = sensingMetrics(resetSensingExperiment(experiment)), after = sensingMetrics(experiment);
  return {before, after, coverageGain: after.coveragePercent - before.coveragePercent, unknownChange: before.meanUnknown - after.meanUnknown,
    actualInstallations: 0, forecastUpdated: false, boundary: '前后变化是空间距离与参考锚点覆盖代理；未安装设备、未取得新观测、未实际降低预测误差。'};
}
export function scoutRecord(frame: VisualFrame, experiment: SensingExperiment, config: ScoutConfig) {
  return {schema: 'BreathViz-AirScout-1.0', inputDataSource: frame.metadata.sourceType, experimentSource: experiment.source === 'DEMO' ? 'SIMULATED' : experiment.source, timestamp: frame.timestamp,
    weights: config.weights, distanceConfig: SENSING_CONFIG, seedIds: experiment.seedIds, deploymentIds: experiment.deployedIds, budget: experiment.budget,
    steps: Array.from({length: experiment.deployedIds.length + 1}, (_, step) => ({step, siteId: experiment.deployedIds[step - 1] ?? null, ...summarize(replayAt(experiment, experiment.deployedIds, step))})),
    remainingCandidates: rank(frame, experiment, config), ...summarize(experiment)};
}
export class AirScoutEngine { static rank = rank; static deploy = deploy; static applyBatch = applyBatch; static summarize = summarize; static replayAt = replayAt; static withBudget = withBudget }
export default AirScoutEngine;
