import type { ScenarioInput } from '../../data/types';
import { ACTIVITY_OPTIONS } from '../../data/types';
import { createRealityAnchor, generateFutureFork, reassessFutureTreeStress, exportFutureEvidence, decisionTimeForDataset, FUTURE_TREE_LIMITS, type FutureBranch, type FutureConstraints, type FutureForkResult } from '../../domain/futures';
import type { VisualState } from '../types/visual.types';

export interface TheatreConstraints { maxDistanceKm: number; maxShiftHours: number; lock: FutureConstraints['lock'] }
export interface TheatreLane { key: 'A' | 'B' | 'C'; kind: 'original' | 'time' | 'place'; label: string; branch: FutureBranch | null; missingReason: string }

export const THEATRE_LANES = [
  { key: 'A', kind: 'original', label: '保留原计划' },
  { key: 'B', kind: 'time', label: '改变活动时间' },
  { key: 'C', kind: 'place', label: '改变活动地点' },
] as const;

export function scenarioIdentity(plan: ScenarioInput) {
  return `${plan.stationId}/${Date.parse(plan.startTime)}/${plan.durationMinutes}/${plan.activityId}/${plan.activityWeight}`;
}

export function branchesMatchAnchor(state: VisualState) {
  const root = state.futureBranches.find(branch => branch.parentId === null);
  return !!root && scenarioIdentity(root.evaluation.input) === scenarioIdentity(state.selectedScenario)
    && root.datasetVersion.generatedAt === state.data.meta.generated_at
    && root.datasetVersion.label === state.data.meta.dataset_label && root.sourceKind === state.data.meta.source_kind;
}

/** The browse clock is inspected exactly. No +24h clamping and no historical action is fabricated. */
export function scenarioFromBrowse(state: VisualState): ScenarioInput {
  const first = Date.parse(state.data.meta.forecast_start), last = Date.parse(state.data.meta.forecast_end);
  const start = first + state.selectedTime * 3_600_000;
  if (!Number.isFinite(start) || state.selectedTime < 0 || start + state.selectedScenario.durationMinutes * 60_000 > last) throw new Error('这个浏览时刻无法容纳完整活动。请在预测覆盖内选择更早的开始时刻；不会自动挪动到别的时刻。');
  const site = state.data.stations.find(station => station.id === state.selectedStation);
  if (!site) throw new Error('当前浏览节点不可用。');
  const activityId = site.supported_activities.includes(state.selectedScenario.activityId) ? state.selectedScenario.activityId : site.supported_activities[0];
  const option = ACTIVITY_OPTIONS.find(activity => activity.id === activityId);
  if (!option) throw new Error('当前节点没有可用活动。');
  return { ...state.selectedScenario, stationId: site.id, startTime: new Date(start).toISOString(), activityId,
    activityWeight: activityId === state.selectedScenario.activityId ? state.selectedScenario.activityWeight : option.defaultWeight };
}

/** Calls the existing action-future engine without altering any forecast. */
export function forkTheatre(state: VisualState, constraints: TheatreConstraints, forkId: string | number): FutureForkResult {
  const decisionTime = decisionTimeForDataset(state.data);
  const root = createRealityAnchor(state.data, state.selectedScenario, state.stressPercent, decisionTime);
  return generateFutureFork(state.data, root, { ...constraints, decisionTime, stressPercent: state.stressPercent }, forkId);
}

export function makeTheatreLanes(branches: readonly FutureBranch[], activeBatchIds?: readonly string[]): TheatreLane[] {
  const active = activeBatchIds ? branches.filter(branch => activeBatchIds.includes(branch.id)) : branches;
  const recent = [...active].reverse();
  return THEATRE_LANES.map(lane => {
    const branch = lane.kind === 'original' ? active.find(candidate => candidate.parentId === null) : recent.find(candidate => candidate.kind === lane.kind);
    return { ...lane, branch: branch ?? null, missingReason: lane.kind === 'time'
      ? '当前时间约束内没有至少改善 1% 的只调时间方案。保留空缺，不重复原计划。'
      : lane.kind === 'place' ? '当前距离约束内没有至少改善 1% 的只调地点方案。保留空缺，不补造候选。'
      : '尚未分叉；点击 FORK THE FUTURE 后建立经过数值校验的对照锚点。' };
  });
}

/** A retained pin can replace an equivalent new ID, but never fill a missing current lane. */
export function currentForkBranchIds(result: FutureForkResult, merged: readonly FutureBranch[]) {
  return result.branches.map(branch => merged.find(candidate => scenarioIdentity(candidate.evaluation.input) === scenarioIdentity(branch.evaluation.input))?.id)
    .filter((id): id is string => typeof id === 'string');
}

/** Preserve pinned evidence when forking the same anchor again; never evict a pin silently. */
export function mergeTheatreFork(state: VisualState, result: FutureForkResult): FutureBranch[] {
  const pins = new Set(state.pinnedFutureIds ?? []);
  // Preserve all ancestors of pinned multi-level evidence so parent references never become dangling.
  for(const id of [...pins]){let branch=state.futureBranches.find(candidate=>candidate.id===id);while(branch?.parentId){pins.add(branch.parentId);branch=state.futureBranches.find(candidate=>candidate.id===branch!.parentId);}}
  const kept = branchesMatchAnchor(state) ? state.futureBranches.filter(branch => branch.parentId !== null && pins.has(branch.id)) : [];
  const branches = [result.parent, ...kept, ...result.branches.filter(branch => branch.parentId !== null && !kept.some(pinned => scenarioIdentity(pinned.evaluation.input) === scenarioIdentity(branch.evaluation.input)))];
  if (branches.length > FUTURE_TREE_LIMITS.nodes) throw new Error('保留的未来已达到 31 个节点边界。请先取消部分保留，再生成新的分支。');
  return reassessFutureTreeStress(state.data, branches, state.stressPercent);
}

export function exportTheatreEvidence(state: VisualState, comparedIds: string[]) {
  return { ...exportFutureEvidence(state.data, state.futureBranches, comparedIds, state.selectedFuture?.id),
    visualEngine: 'BreathViz Future Fork Theatre', pinnedFutureIds: state.pinnedFutureIds ?? [],
    browseTime: state.selectedTime, browseStation: state.selectedStation,
    realityAnchorRemainsSeparate: true,
    note: '浏览时刻可与保留的行动开始时刻不同。分支只改变人的时空安排，未重写 canonical 空气预测。' };
}
