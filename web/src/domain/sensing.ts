import type { ForecastDataset, Station } from '../data/types';

/** AirScout deliberately models a design experiment, never measured prediction variance. */
export type SensingSiteRole = 'observed_station' | 'candidate_site' | 'demo_site' | 'mobile_sensor' | 'reference_station';
export type SensingSource = 'DEMO' | 'MODEL' | 'OBSERVED';
export type SensorBudget = 1 | 3 | 5;
export interface SensingSite {
  id: string; name: string; lat: number; lon: number; role: SensingSiteRole;
  deployable: boolean; installed: false; relevance: number;
  source: SensingSource; status: 'proxy_experiment';
}
export interface SensingMetrics {
  meanUnknown: number; coveredAnchors: number; totalAnchors: number; coveragePercent: number;
  source: SensingSource; status: 'distance_proxy';
}
export interface SensingCandidate extends SensingSite {
  uncertainty: number; novelty: number; relevance: number; cost: number; score: number;
  nearestKm: number; addedCoverage: number; coverageGainPercent: number;
  components: { uncertainty: number; novelty: number; relevance: number; cost: number };
}
export interface SensingExperiment {
  sites: SensingSite[]; seedIds: string[]; deployedIds: string[]; budget: SensorBudget;
  source: SensingSource; status: 'proxy_experiment';
}
export interface UnknownCell {
  id: string; lon: number; lat: number; unknown: number; nearestKm: number;
  source: SensingSource; status: 'distance_proxy';
}
export const SENSING_CONFIG = {
  coverageRadiusKm: 2,
  unknownDistanceCapKm: 8,
  weights: { uncertainty: 45, novelty: 35, relevance: 20, cost: 5 },
  equalCost: 1,
  mapBounds: [[112.905, 27.955], [113.11, 28.21]] as [[number, number], [number, number]],
  gridColumns: 13,
  gridRows: 18,
} as const;

const clamp = (n: number) => Math.max(0, Math.min(1, n));
type ExtendedStation = Station & { site_role?: SensingSiteRole; deployable?: boolean };

export function distanceKm(a: Pick<SensingSite, 'lat' | 'lon'>, b: Pick<SensingSite, 'lat' | 'lon'>) {
  const rad = Math.PI / 180, dlat = (b.lat - a.lat) * rad, dlon = (b.lon - a.lon) * rad;
  const h = Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlon / 2) ** 2;
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(clamp(h)), Math.sqrt(1 - clamp(h)));
}

export function createSensingExperiment(data: ForecastDataset, budget: SensorBudget = 3): SensingExperiment {
  const declared = (data.meta as ForecastDataset['meta'] & {source_kind?:SensingSource}).source_kind;
  const source: SensingSource = declared ?? (data.meta.source === 'mock' ? 'DEMO' : 'MODEL');
  const demonstration = source === 'DEMO';
  const unique = new Set<string>();
  const sites: SensingSite[] = data.stations.filter(s => {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon) || Math.abs(s.lat) > 90 || Math.abs(s.lon) > 180 || unique.has(s.id)) return false;
    unique.add(s.id); return true;
  }).map(s => {
    const extra = s as ExtendedStation;
    const role = demonstration ? extra.site_role ?? (/^S0[1-6]$/.test(s.id) ? 'demo_site' : 'candidate_site') : 'reference_station';
    return { id: s.id, name: s.name, lat: s.lat, lon: s.lon, role,
      deployable: demonstration && extra.deployable !== false && role === 'candidate_site', installed: false,
      relevance: clamp(new Set(s.supported_activities).size / 4), source, status: 'proxy_experiment' };
  });
  const seedIds = (demonstration ? sites.filter(s => /^S(0[1-9]|1[0-2])$/.test(s.id) && (s.role === 'demo_site' || s.role === 'candidate_site')) : sites).map(s => s.id);
  return { sites, seedIds, deployedIds: [], budget, source, status: 'proxy_experiment' };
}

export function activeSensingSites(experiment: SensingExperiment) {
  const ids = new Set([...experiment.seedIds, ...experiment.deployedIds]);
  return experiment.sites.filter(s => ids.has(s.id));
}
const anchors = (e: SensingExperiment) => e.source === 'DEMO' ? e.sites.filter(s => s.role === 'demo_site' || s.role === 'candidate_site') : e.sites;
const nearest = (site: Pick<SensingSite, 'lat' | 'lon'>, active: SensingSite[]) => active.length ? Math.min(...active.map(s => distanceKm(site, s))) : SENSING_CONFIG.unknownDistanceCapKm;

export function sensingMetrics(experiment: SensingExperiment): SensingMetrics {
  const active = activeSensingSites(experiment), reference = anchors(experiment);
  const distances = reference.map(s => nearest(s, active));
  const coveredAnchors = distances.filter(d => d <= SENSING_CONFIG.coverageRadiusKm).length;
  return { meanUnknown: distances.length ? distances.reduce((sum, d) => sum + clamp(d / SENSING_CONFIG.unknownDistanceCapKm), 0) / distances.length * 100 : 0,
    coveredAnchors, totalAnchors: reference.length, coveragePercent: reference.length ? coveredAnchors / reference.length * 100 : 0,
    source: experiment.source, status: 'distance_proxy' };
}

export function rankSensingCandidates(experiment: SensingExperiment): SensingCandidate[] {
  const active = activeSensingSites(experiment), taken = new Set(active.map(s => s.id));
  const reference = anchors(experiment);
  const uncovered = reference.filter(s => nearest(s, active) > SENSING_CONFIG.coverageRadiusKm);
  return experiment.sites.filter(s => s.deployable && s.role === 'candidate_site' && !taken.has(s.id)).map(site => {
    const nearestKm = nearest(site, active);
    const uncertainty = clamp(nearestKm / SENSING_CONFIG.unknownDistanceCapKm);
    const addedCoverage = uncovered.filter(s => distanceKm(s, site) <= SENSING_CONFIG.coverageRadiusKm).length;
    const novelty = uncovered.length ? addedCoverage / uncovered.length : 0;
    const relevance = site.relevance, cost = SENSING_CONFIG.equalCost;
    const w = SENSING_CONFIG.weights;
    const components = { uncertainty: uncertainty * w.uncertainty, novelty: novelty * w.novelty,
      relevance: relevance * w.relevance, cost: cost * w.cost };
    return { ...site, uncertainty, novelty, relevance, cost, nearestKm, addedCoverage,
      coverageGainPercent: reference.length ? addedCoverage / reference.length * 100 : 0,
      components, score: components.uncertainty + components.novelty + components.relevance - components.cost };
  }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id, 'en'));
}

export function deployNextSensor(experiment: SensingExperiment): SensingExperiment {
  if (experiment.deployedIds.length >= experiment.budget) return experiment;
  const next = rankSensingCandidates(experiment)[0];
  return next ? { ...experiment, deployedIds: [...experiment.deployedIds, next.id] } : experiment;
}
export function undoSensor(experiment: SensingExperiment): SensingExperiment {
  return experiment.deployedIds.length ? { ...experiment, deployedIds: experiment.deployedIds.slice(0, -1) } : experiment;
}
export function resetSensingExperiment(experiment: SensingExperiment, budget: SensorBudget = experiment.budget): SensingExperiment {
  return { ...experiment, budget, deployedIds: [] };
}
export function deriveUnknownGrid(experiment: SensingExperiment): UnknownCell[] {
  const active = activeSensingSites(experiment), [[west, south], [east, north]] = SENSING_CONFIG.mapBounds;
  return Array.from({ length: SENSING_CONFIG.gridRows * SENSING_CONFIG.gridColumns }, (_, index) => {
    const row = Math.floor(index / SENSING_CONFIG.gridColumns), col = index % SENSING_CONFIG.gridColumns;
    const lon = west + (col + .5) / SENSING_CONFIG.gridColumns * (east - west);
    const lat = north - (row + .5) / SENSING_CONFIG.gridRows * (north - south);
    const nearestKm = nearest({ lat, lon }, active);
    return { id: `cell-${row}-${col}`, lon, lat, nearestKm, unknown: clamp(nearestKm / SENSING_CONFIG.unknownDistanceCapKm), source: experiment.source, status: 'distance_proxy' };
  });
}
export function exportSensingRecord(experiment: SensingExperiment) {
  const demonstration = experiment.source === 'DEMO';
  const initial = resetSensingExperiment(experiment), history: { step: number; siteId: string | null; metrics: SensingMetrics }[] = [{ step: 0, siteId: null, metrics: sensingMetrics(initial) }];
  for (let i = 0; i < experiment.deployedIds.length; i++) history.push({ step: i + 1, siteId: experiment.deployedIds[i], metrics: sensingMetrics({ ...experiment, deployedIds: experiment.deployedIds.slice(0, i + 1) }) });
  return { schema_version: '2.0', type: demonstration ? 'AirScout_candidate_network_experiment' : 'AirScout_native_reference_network', source: experiment.source, status: 'proxy_experiment',
    exported_at: new Date().toISOString(), config: SENSING_CONFIG, budget: experiment.budget,
    ...(demonstration ? {simulated_seed_ids: experiment.seedIds, simulated_deployment_ids: experiment.deployedIds} : {reference_seed_ids: experiment.seedIds, planned_deployment_ids: experiment.deployedIds}),
    sites: experiment.sites, steps: history, remaining_candidates: rankSensingCandidates(experiment),
    methods: { unknown: demonstration ? '候选锚点到最近模拟节点的距离 / 8 km，上限 1；不是实测预测方差。' : '格网参考点到最近原生站点的距离 / 8 km，上限 1；不是污染浓度、预测方差或模型误差。',
      coverage: demonstration ? 'DEMO / candidate 锚点中，距离模拟节点不超过 2 km 的锚点比例；不是覆盖面积或居民比例。' : '仅统计原生参考站点到参考网络的距离；本站到自身为零，100% 不代表城区覆盖或预测精度。',
      novelty: '本次新增覆盖锚点数 / 当前未覆盖锚点数。', relevance: '已有活动支持种类数 / 4，仅任务代理；不是人口或真实需求权重。',
      cost: '所有候选点成本 = 1，等成本假设；没有硬件、场地许可或交通成本数据。',
      score: '45 × U + 35 × D + 20 × R − 5 × C，确定性代理评分；不构成已验证的最优监测网络。' },
    actual_device_installations: 0, disclaimer: demonstration ? '本实验全部是模拟选择，未安装设备、未采集新观测、未更新空气预测。' : '当前仅显示原生数据站点的参考网络和距离代理。未提供独立候选点，不推荐新增设备；未安装设备、未采集新观测、未更新空气预测。' };
}
