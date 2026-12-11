import { ACTIVITY_OPTIONS, type ForecastDataset, type ScenarioInput } from '../../data/types';
import { evaluateScenario } from '../../data/scenario';
import type { VisualState } from '../types/visual.types';
import { branchesMatchAnchor, currentForkBranchIds, forkTheatre, makeTheatreLanes, mergeTheatreFork, scenarioIdentity, type TheatreConstraints } from '../futures/FutureFork';

/** Half-hour starts whose complete activity lies inside the actual dataset. */
export function plannerStartHours(data: ForecastDataset, durationMinutes: number, exactStartTime?: string): number[] {
  const first = Date.parse(data.meta.forecast_start), last = Date.parse(data.meta.forecast_end);
  const max = (last - first) / 3_600_000 - durationMinutes / 60;
  const result = Array.from({ length: Math.max(0, Math.floor(max * 2) + 1) }, (_, index) => index / 2);
  if (exactStartTime) {
    const hour = (Date.parse(exactStartTime) - first) / 3_600_000;
    if (Number.isFinite(hour) && hour >= 0 && hour <= max && !result.includes(hour)) result.push(hour);
  }
  return result.sort((a, b) => a - b);
}

/** A site switch keeps the activity when supported; otherwise it selects a declared option. */
export function plannerDraftAtSite(data: ForecastDataset, plan: ScenarioInput, stationId: string): ScenarioInput {
  const station = data.stations.find(site => site.id === stationId);
  if (!station) throw new Error('所选地点不在当前数据中，请重新选择。');
  if (station.supported_activities.includes(plan.activityId)) return { ...plan, stationId };
  const activityId = station.supported_activities[0], option = ACTIVITY_OPTIONS.find(activity => activity.id === activityId);
  if (!option) throw new Error('所选地点没有已声明的活动类型。');
  return { ...plan, stationId, activityId, activityWeight: option.defaultWeight };
}

/** Pure, atomic preparation. A failed calculation cannot partially change the shared plan. */
export function preparePlannerComparison(state: VisualState, plan: ScenarioInput, constraints: TheatreConstraints) {
  evaluateScenario(state.data, plan);
  const sameAnchor = scenarioIdentity(plan) === scenarioIdentity(state.selectedScenario) && branchesMatchAnchor(state);
  const snapshot: VisualState = { ...state, selectedScenario: { ...plan }, ...(sameAnchor ? {} : { futureBranches: [], futureBatchIds: [], pinnedFutureIds: [], selectedFuture: null }) };
  const serial = (state.futureForkSerial ?? 0) + 1;
  const result = forkTheatre(snapshot, constraints, serial), branches = mergeTheatreFork(snapshot, result);
  const batchIds = currentForkBranchIds(result, branches);
  const patch: Partial<VisualState> = {
    selectedScenario: { ...plan }, futureBranches: branches, futureBatchIds: batchIds,
    futureForkSerial: serial, selectedFuture: null,
    pinnedFutureIds: (snapshot.pinnedFutureIds ?? []).filter(id => branches.some(branch => branch.id === id)),
  };
  return { patch, result, lanes: makeTheatreLanes(branches, batchIds) };
}

export function plannerSummary(state: VisualState) {
  const lanes = branchesMatchAnchor(state) ? makeTheatreLanes(state.futureBranches, state.futureBatchIds) : [];
  return {
    schema_version: 'ecobreath-practical-plan-1.0', exported_at: new Date().toISOString(),
    source_kind: state.data.meta.source_kind, data_label: state.data.meta.dataset_label,
    forecast_start: state.data.meta.forecast_start, forecast_end: state.data.meta.forecast_end,
    plan: state.selectedScenario, selected_id: state.selectedFuture?.id ?? null,
    pinned_ids: state.pinnedFutureIds ?? [], stress_percent: state.stressPercent,
    comparisons: lanes.map(lane => ({
      option: lane.label, branch_id: lane.branch?.id ?? null,
      station: state.data.stations.find(site => site.id === lane.branch?.evaluation.input.stationId)?.name ?? null,
      evaluation: lane.branch?.evaluation ?? null, metrics: lane.branch?.metrics ?? null,
      robust_status: lane.branch?.robustStatus ?? null, missing_reason: lane.branch ? null : lane.missingReason,
    })),
    boundaries: ['本页不生成路径、道路距离或出行时间。', '活动权重是公开的比较参数；相对活动负荷不是医学风险、官方 AQI 或吸入剂量。', '替代安排只在当地 08:00–19:00、完整预测覆盖和已声明支持的活动中搜索。', '压力检查是人为偏差情境，不是概率；改变安排不改变空气预测。', '浏览地点与浏览时间独立于已建立计划；本摘要只在用户点击保存时下载。'],
  };
}

/** Formula-leading text is neutralised for spreadsheet applications. Numeric values stay numeric. */
export function plannerCsv(state: VisualState): string {
  const summary = plannerSummary(state);
  const rows: Array<Array<string | number>> = [
    ['数据来源', '数据版本', '方案', '地点', '开始时间', '结束时间', '活动', '时长(分钟)', '活动权重', '时段平均PM2.5(µg/m³)', '相对活动负荷', '较原方案差值', '较原方案降低(%)', '直线距离(km)', '时间调整(h)', '压力检查', '已选中', '已保留'],
    ...summary.comparisons.filter(row => row.evaluation).map(row => {
      const evaluation = row.evaluation!, metrics = row.metrics!, branchId = row.branch_id!;
      const root = state.futureBranches.find(branch => branch.parentId === null)!;
      return [summary.source_kind, summary.data_label, row.option, row.station ?? '', evaluation.input.startTime, evaluation.endTime,
        ACTIVITY_OPTIONS.find(activity => activity.id === evaluation.input.activityId)?.label ?? evaluation.input.activityId,
        evaluation.input.durationMinutes, evaluation.input.activityWeight, evaluation.meanPm25, evaluation.relativeLoad,
        evaluation.relativeLoad - root.evaluation.relativeLoad, metrics.rootReductionPercent ?? '', metrics.rootDistanceKm,
        metrics.rootShiftHours, row.robust_status ?? '', state.selectedFuture?.id === branchId ? '是' : '否',
        (state.pinnedFutureIds ?? []).includes(branchId) ? '是' : '否'];
    }),
  ];
  const cell = (value: string | number) => {
    const text = typeof value === 'string' && /^\s*[=+\-@]/.test(value) ? `'${value}` : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}
