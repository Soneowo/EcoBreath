import { exploreDecisions, stationDistanceKm, type ExplorationCandidate, type ExplorationCounts } from '../data/explorer';
import { evaluateScenario, ScenarioError } from '../data/scenario';
import type { DataSource, ForecastDataset, ScenarioEvaluation, ScenarioInput } from '../data/types';
import type { SourceKind, LabStatus } from '../data/schema-v2';
import { checkStressRobustness } from './robustness';

/** Historical replay decisions use their published origin, never today's clock. */
export function decisionTimeForDataset(data:ForecastDataset,now=new Date().toISOString()):string {
  return data.meta.source==='mock'||(data.meta as {input_mode?:string}).input_mode==='historical_replay'?data.meta.forecast_start:now;
}

export type FutureKind = 'original' | 'time' | 'place' | 'combined' | 'robust';
export type FutureLock = 'none' | 'place' | 'time';
export type FutureRobustStatus = 'reference' | 'passed' | 'failed' | 'not-improved' | 'not-comparable';
export interface FutureConstraints {
  decisionTime: string;
  maxDistanceKm: number;
  maxShiftHours: number;
  stressPercent: number;
  lock: FutureLock;
}
export interface FutureMetrics {
  relativeLoad: number;
  meanPm25: number;
  /** All costs and the first pair of reductions are relative to this branch's parent. */
  distanceKm: number;
  shiftHours: number;
  reductionPercent: number | null;
  worstCaseReductionPercent: number | null;
  rootDistanceKm: number;
  rootShiftHours: number;
  rootReductionPercent: number | null;
}
export interface FutureBranch {
  id: string;
  rootId: string;
  parentId: string | null;
  depth: number;
  kind: FutureKind;
  label: string;
  source: DataSource;
  sourceKind: SourceKind;
  /** Status of the input dataset; branch.status separately describes this computed action. */
  dataStatus: LabStatus;
  status: 'demonstration' | 'computed';
  datasetVersion: { generatedAt: string; label: string; modelVersion: string | null };
  evaluation: ScenarioEvaluation;
  parentEvaluation: ScenarioEvaluation;
  rootAnchor: ScenarioEvaluation;
  assumptionDelta: {
    station: { from: string; to: string } | null;
    startTime: { from: string; to: string; shiftHours: number } | null;
    preserved: ['activityId', 'activityWeight', 'durationMinutes'];
    lock: FutureLock;
  };
  metrics: FutureMetrics;
  constraints: FutureConstraints;
  robustStatus: FutureRobustStatus;
  stressPercent: number;
  /** Retained provenance: current inspection may differ from the setting used to select this representative. */
  generationStressPercent: number;
  pareto: boolean;
  selectionReason: string;
  methods: string[];
}
export interface FutureForkResult {
  parent: FutureBranch;
  /** Parent comparison + at most four distinct, feasible alternatives. */
  branches: FutureBranch[];
  counts: ExplorationCounts;
  constraints: FutureConstraints;
  recommendation: 'available' | 'insufficient-robustness' | 'no-improvement' | 'no-feasible';
  message: string;
  methods: string[];
}

export const FUTURE_TREE_LIMITS = { nodes: 31, depth: 4, comparisons: 3, branchesPerFork: 5 } as const;
export const FUTURE_LABELS: Record<FutureKind, string> = {
  original: '原计划', time: '只调时间', place: '只调地点', combined: '联合折中', robust: '稳健优先',
};
const HOUR = 3_600_000;
const EPS = 1e-9;
const sourceStatus = (source: DataSource): FutureBranch['status'] => source === 'mock' ? 'demonstration' : 'computed';
export function futureDataProvenance(data: ForecastDataset): { sourceKind: SourceKind; dataStatus: LabStatus } {
  const meta = data.meta as unknown as Record<string, unknown>;
  const kind = meta.source_kind ?? (data.meta.source === 'mock' ? 'DEMO' : 'MODEL');
  if (kind !== 'DEMO' && kind !== 'MODEL' && kind !== 'OBSERVED') throw new ScenarioError('INVALID_SOURCE_KIND', '未来数据的协议来源标签无效。');
  if ((kind === 'DEMO') !== (data.meta.source === 'mock')) throw new ScenarioError('INVALID_SOURCE_KIND', '未来协议来源与底层数据来源不一致。');
  const dataStatus = kind === 'DEMO' ? 'demonstration' : kind === 'OBSERVED' ? 'observed' : 'computed';
  if (meta.status !== undefined && meta.status !== dataStatus) throw new ScenarioError('INVALID_DATA_STATUS', '未来输入数据状态与来源标签不一致。');
  return { sourceKind: kind, dataStatus };
}
const evaluationKey = (e: ScenarioEvaluation) => `${e.input.stationId}:${Date.parse(e.input.startTime)}:${e.input.durationMinutes}:${e.input.activityId}:${e.input.activityWeight}`;
const reduction = (load: number, baseline: number) => baseline > 0 ? (1 - load / baseline) * 100 : null;
const compare = (a: ExplorationCandidate, b: ExplorationCandidate) => a.evaluation.relativeLoad - b.evaluation.relativeLoad || a.distanceKm - b.distanceKm || Math.abs(a.shiftHours) - Math.abs(b.shiftHours) || a.evaluation.input.startTime.localeCompare(b.evaluation.input.startTime) || a.evaluation.input.stationId.localeCompare(b.evaluation.input.stationId);

function metrics(data: ForecastDataset, evaluation: ScenarioEvaluation, parent: ScenarioEvaluation, root: ScenarioEvaluation, stressPercent: number): FutureMetrics {
  const place = (id: string) => data.stations.find(s => s.id === id)!;
  const checked = checkStressRobustness(evaluation.relativeLoad, parent.relativeLoad, stressPercent, 1, data.meta.source);
  return {
    relativeLoad: evaluation.relativeLoad, meanPm25: evaluation.meanPm25,
    distanceKm: stationDistanceKm(place(evaluation.input.stationId), place(parent.input.stationId)),
    shiftHours: (Date.parse(evaluation.input.startTime) - Date.parse(parent.input.startTime)) / HOUR,
    reductionPercent: reduction(evaluation.relativeLoad, parent.relativeLoad),
    worstCaseReductionPercent: checked.worstCaseReductionPercent,
    rootDistanceKm: stationDistanceKm(place(evaluation.input.stationId), place(root.input.stationId)),
    rootShiftHours: (Date.parse(evaluation.input.startTime) - Date.parse(root.input.startTime)) / HOUR,
    rootReductionPercent: reduction(evaluation.relativeLoad, root.relativeLoad),
  };
}

function robustStatus(value: FutureMetrics, root: boolean): FutureRobustStatus {
  if (root) return 'reference';
  if (value.reductionPercent === null) return 'not-comparable';
  if (value.reductionPercent + EPS < 1) return 'not-improved';
  return value.worstCaseReductionPercent !== null && value.worstCaseReductionPercent + EPS >= 1 ? 'passed' : 'failed';
}

/** A fully validated reality anchor. It is a reference, never an improvement recommendation. */
export function createRealityAnchor(data: ForecastDataset, plan: ScenarioInput, stressPercent = 15, decisionTime = decisionTimeForDataset(data)): FutureBranch {
  const constraints: FutureConstraints = { decisionTime, maxDistanceKm: 5, maxShiftHours: 3, stressPercent, lock: 'none' };
  // Reuse the engine's option/time validation, without inventing a separate eligibility rule.
  const calculation = exploreDecisions(data, plan, { decisionTime, maxDistanceKm: 0, maxShiftHours: 0, errorPercent: stressPercent });
  const evaluation = calculation.baseline;
  return {
    id: 'reality-anchor', rootId: 'reality-anchor', parentId: null, depth: 0, kind: 'original', label: FUTURE_LABELS.original,
    source: data.meta.source, ...futureDataProvenance(data), status: sourceStatus(data.meta.source),
    datasetVersion: { generatedAt: data.meta.generated_at, label: data.meta.dataset_label, modelVersion: data.meta.model_version },
    evaluation, parentEvaluation: evaluation, rootAnchor: evaluation,
    assumptionDelta: { station: null, startTime: null, preserved: ['activityId', 'activityWeight', 'durationMinutes'], lock: 'none' },
    metrics: metrics(data, evaluation, evaluation, evaluation, stressPercent), constraints, robustStatus: 'reference', stressPercent, generationStressPercent: stressPercent,
    pareto: false, selectionReason: '现实锚点：所有行动未来共享同一数据版本、活动类型、权重与时长。', methods: calculation.notes,
  };
}

/** Select representatives from the existing exploration engine; no synthetic future is fabricated. */
export function generateFutureFork(data: ForecastDataset, parent: FutureBranch, constraints: FutureConstraints, forkId: string | number = 1): FutureForkResult {
  if (!['none', 'place', 'time'].includes(constraints.lock)) throw new ScenarioError('INVALID_LOCK', '未来锁定维度无效。');
  if (parent.depth >= FUTURE_TREE_LIMITS.depth) throw new ScenarioError('TREE_DEPTH_LIMIT', '已到达 4 层未来树边界，请回到较早节点再次分叉。');
  if (parent.datasetVersion.generatedAt !== data.meta.generated_at || parent.datasetVersion.label !== data.meta.dataset_label || parent.source !== data.meta.source || parent.sourceKind !== futureDataProvenance(data).sourceKind) throw new ScenarioError('DATASET_CHANGED', '未来节点的数据版本与当前数据不一致，请建立新的现实锚点。');
  // Validate declared limits even when a lock effectively narrows one of them.
  const result = exploreDecisions(data, parent.evaluation.input, { decisionTime: constraints.decisionTime, maxDistanceKm: constraints.maxDistanceKm, maxShiftHours: constraints.maxShiftHours, errorPercent: constraints.stressPercent });
  const effective = { ...constraints, maxDistanceKm: constraints.lock === 'place' ? 0 : constraints.maxDistanceKm, maxShiftHours: constraints.lock === 'time' ? 0 : constraints.maxShiftHours };
  const calculation = constraints.lock === 'none' ? result : exploreDecisions(data, parent.evaluation.input, { decisionTime: effective.decisionTime, maxDistanceKm: effective.maxDistanceKm, maxShiftHours: effective.maxShiftHours, errorPercent: effective.stressPercent });
  const improved = calculation.candidates.filter(c => c.improved);
  const selected: Array<{ kind: FutureKind; candidate: ExplorationCandidate; reason: string }> = [];
  const seen = new Set([evaluationKey(parent.evaluation)]);
  const add = (kind: FutureKind, candidates: ExplorationCandidate[], reason: string) => {
    const candidate = candidates.find(c => !seen.has(evaluationKey(c.evaluation)));
    if (!candidate) return;
    seen.add(evaluationKey(candidate.evaluation)); selected.push({ kind, candidate, reason });
  };
  add('time', improved.filter(c => c.evaluation.input.stationId === parent.evaluation.input.stationId), '在父节点地点不变的可行安排中，先选相对负荷最低者。');
  add('place', improved.filter(c => Date.parse(c.evaluation.input.startTime) === Date.parse(parent.evaluation.input.startTime)), '在父节点准确开始时刻不变的可行地点中，先选相对负荷最低者。');
  const jointlyChanged = improved.filter(c => c.evaluation.input.stationId !== parent.evaluation.input.stationId && Date.parse(c.evaluation.input.startTime) !== Date.parse(parent.evaluation.input.startTime));
  const normalizedCost = (c: ExplorationCandidate) => .55 * c.evaluation.relativeLoad / Math.max(calculation.baseline.relativeLoad, Number.MIN_VALUE) + .25 * c.distanceKm / Math.max(1, effective.maxDistanceKm) + .2 * Math.abs(c.shiftHours) / Math.max(.5, effective.maxShiftHours);
  const frontier = jointlyChanged.filter(c => c.pareto);
  add('combined', [...(frontier.length ? frontier : jointlyChanged)].sort((a, b) => normalizedCost(a) - normalizedCost(b) || compare(a, b)), '在联合变化候选中优先选择距离—负荷优势边界，以 0.55×归一化负荷 + 0.25×距离代价 + 0.20×时间代价选折中代表；这些是公开的产品取舍权重。');
  add('robust', improved.filter(c => c.robust).sort((a, b) => (a.distanceKm / Math.max(1, effective.maxDistanceKm) + Math.abs(a.shiftHours) / Math.max(.5, effective.maxShiftHours)) - (b.distanceKm / Math.max(1, effective.maxDistanceKm) + Math.abs(b.shiftHours) / Math.max(.5, effective.maxShiftHours)) || compare(a, b)), `在生成时通过 ±${constraints.stressPercent}% 保守压力检查的候选中，先选距离与时间归一化改动总和最小者；重复方案跳过。`);
  const updatedParent = { ...parent, stressPercent: constraints.stressPercent, constraints: { ...parent.constraints, stressPercent: constraints.stressPercent }, metrics: metrics(data, parent.evaluation, parent.parentEvaluation, parent.rootAnchor, constraints.stressPercent) };
  updatedParent.robustStatus = robustStatus(updatedParent.metrics, parent.parentId === null);
  const branches = selected.map(({ kind, candidate, reason }): FutureBranch => {
    const evaluation = candidate.evaluation;
    const value = metrics(data, evaluation, parent.evaluation, parent.rootAnchor, constraints.stressPercent);
    return {
      id: `${parent.id}/fork-${forkId}/${kind}`, rootId: parent.rootId, parentId: parent.id, depth: parent.depth + 1, kind, label: FUTURE_LABELS[kind],
      source: data.meta.source, ...futureDataProvenance(data), status: sourceStatus(data.meta.source), datasetVersion: { ...parent.datasetVersion },
      evaluation, parentEvaluation: parent.evaluation, rootAnchor: parent.rootAnchor,
      assumptionDelta: {
        station: evaluation.input.stationId === parent.evaluation.input.stationId ? null : { from: parent.evaluation.input.stationId, to: evaluation.input.stationId },
        startTime: Date.parse(evaluation.input.startTime) === Date.parse(parent.evaluation.input.startTime) ? null : { from: parent.evaluation.input.startTime, to: evaluation.input.startTime, shiftHours: candidate.shiftHours },
        preserved: ['activityId', 'activityWeight', 'durationMinutes'], lock: constraints.lock,
      }, metrics: value, constraints: { ...effective }, robustStatus: robustStatus(value, false), stressPercent: constraints.stressPercent, generationStressPercent: constraints.stressPercent,
      pareto: candidate.pareto, selectionReason: reason, methods: [...calculation.notes, reason],
    };
  });
  const recommendation = !calculation.counts.eligible ? 'no-feasible' : !branches.length ? 'no-improvement' : !branches.some(b => b.robustStatus === 'passed') ? 'insufficient-robustness' : 'available';
  const messages = {
    'no-feasible': '没有可信分支：当前约束内没有完整落入数据覆盖、活动窗口且支持此活动的替代安排。',
    'no-improvement': '暂不推荐：当前可行替代安排没有达到至少 1% 的相对负荷改善；保留当前锚点。',
    'insufficient-robustness': `暂不推荐：展示的行动未来在 ±${constraints.stressPercent}% 压力情境下均未保留至少 1% 的优势。`,
    available: `打开 ${branches.length} 个去重行动未来；每项都能回溯到当前父节点与现实锚点。`,
  };
  return { parent: updatedParent, branches: [updatedParent, ...branches], counts: calculation.counts, constraints: effective, recommendation, message: messages[recommendation], methods: calculation.notes };
}

/** Changing stress changes the check, never the physical forecast or the branch's action. */
export function reassessFutureTreeStress(data: ForecastDataset, nodes: FutureBranch[], stressPercent: number): FutureBranch[] {
  return nodes.map(node => {
    const value = metrics(data, node.evaluation, node.parentEvaluation, node.rootAnchor, stressPercent);
    return { ...node, metrics: value, stressPercent, constraints: { ...node.constraints, stressPercent }, robustStatus: robustStatus(value, node.parentId === null) };
  });
}

/** Return JSON-ready evidence; download remains the UI's responsibility. */
export function exportFutureEvidence(data: ForecastDataset, nodes: FutureBranch[], comparedIds: string[], selectedId?: string) {
  return {
    schema_version: 'ecobreath-action-futures-2.0', source: data.meta.source, ...futureDataProvenance(data), status: sourceStatus(data.meta.source),
    exported_at: new Date().toISOString(), data_meta: data.meta,
    selected_id: selectedId ?? null, comparison_ids: comparedIds.slice(0, FUTURE_TREE_LIMITS.comparisons),
    reality_anchor: nodes.find(n => n.parentId === null) ?? null, branches: nodes,
    branch_count: nodes.length, tree_limits: FUTURE_TREE_LIMITS,
    methods: [...new Set(nodes.flatMap(n => n.methods))],
    boundaries: [
      'Action Futures 改变人的地点与活动时间，不改变大气本身。',
      'stressPercent 是用户设定的对向偏差压力情境，不是概率、统计置信区间或模型校准误差。',
      '每个子节点的改善与改动相对它的父节点；root 指标另行保存，相对最初现实锚点。',
      '完整区间梯形积分沿用 scenario.ts / explorer.ts；直线距离不是道路距离、出行时间或途中负荷。',
      '相对活动负荷仅用于同类活动安排比较，不是吸入剂量、官方 AQI、医学风险或污染治理效果。',
    ],
  };
}

export function verifyBranchEvaluation(data: ForecastDataset, branch: FutureBranch) {
  return evaluateScenario(data, branch.evaluation.input);
}
