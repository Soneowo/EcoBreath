import { evaluateScenario } from '../../data/scenario';
import { stationDistanceKm } from '../../data/explorer';
import { createRealityAnchor, FUTURE_TREE_LIMITS, type FutureBranch } from '../../domain/futures';
import { checkStressRobustness } from '../../domain/robustness';
import type { RecommendationResult,ScenarioEvaluation,ScenarioInput,ScenarioAlternative } from '../../data/types';
import type { VisualState } from '../types/visual.types';
import { branchesMatchAnchor,scenarioFromBrowse,scenarioIdentity } from '../futures/FutureFork';

/** Explicit action edits validate exact coverage and never move the independent browse clock. */
export function commitPlanPatch(state:VisualState,partial:Partial<ScenarioInput>):Partial<VisualState> {
  const next={...state.selectedScenario,...partial};
  evaluateScenario(state.data,next);
  if(scenarioIdentity(next)===scenarioIdentity(state.selectedScenario))return {};
  return {selectedScenario:next,futureBranches:[],selectedFuture:null,pinnedFutureIds:[],futureBatchIds:[]};
}
export function anchorFromBrowsePatch(state:VisualState){return commitPlanPatch(state,scenarioFromBrowse(state));}

/** User-selected ScenarioLab evaluations are verified before being represented as a traceable action node. */
export function legacyActionBranch(state:VisualState,selected:ScenarioEvaluation,result:RecommendationResult,serial:number):FutureBranch {
  const original=evaluateScenario(state.data,state.selectedScenario),verified=evaluateScenario(state.data,selected.input);
  if(scenarioIdentity(result.baseline.input)!==scenarioIdentity(state.selectedScenario)||Math.abs(result.baseline.relativeLoad-original.relativeLoad)>1e-8||Math.abs(selected.relativeLoad-verified.relativeLoad)>1e-8)throw new Error('比较记录与当前数据 / 锚点不一致，请重新计算。');
  const root=createRealityAnchor(state.data,state.selectedScenario,state.stressPercent,result.search.decisionTime);
  const from=state.data.stations.find(station=>station.id===original.input.stationId)!,to=state.data.stations.find(station=>station.id===verified.input.stationId)!;
  const distance=stationDistanceKm(from,to),shift=(Date.parse(verified.input.startTime)-Date.parse(original.input.startTime))/3_600_000;
  const kind=(selected as ScenarioAlternative).kind??(distance===0?'time':shift===0?'place':'combined');
  const checked=checkStressRobustness(verified.relativeLoad,original.relativeLoad,state.stressPercent,1,state.data.meta.source);
  const reduction=original.relativeLoad>0?(1-verified.relativeLoad/original.relativeLoad)*100:null;
  return {...root,id:`reality-anchor/legacy-${serial}/${kind}`,parentId:root.id,depth:1,kind,label:`经典方案 · ${kind==='time'?'只调时间':kind==='place'?'只调地点':'联合调整'}`,
    evaluation:verified,parentEvaluation:original,rootAnchor:original,
    assumptionDelta:{station:from.id===to.id?null:{from:from.id,to:to.id},startTime:shift===0?null:{from:original.input.startTime,to:verified.input.startTime,shiftHours:shift},preserved:['activityId','activityWeight','durationMinutes'],lock:'none'},
    metrics:{relativeLoad:verified.relativeLoad,meanPm25:verified.meanPm25,distanceKm:distance,shiftHours:shift,reductionPercent:reduction,worstCaseReductionPercent:checked.worstCaseReductionPercent,rootDistanceKm:distance,rootShiftHours:shift,rootReductionPercent:reduction},
    constraints:{decisionTime:result.search.decisionTime,maxDistanceKm:distance,maxShiftHours:Math.abs(shift),stressPercent:state.stressPercent,lock:'none'},
    robustStatus:checked.passed===null?'not-comparable':reduction!==null&&reduction<1?'not-improved':checked.passed?'passed':'failed',pareto:false,
    selectionReason:'用户从经典 ScenarioLab 的实际完整区间计算结果中明确选择；不是自动套用 FutureFork 的代表排序。',
    methods:[...result.notes,'本节点记录实际改动距离与时间；原经典搜索没有用户距离约束。改善相对原计划，压力检查沿用既有对向扰动公式。'],
  };
}
export function legacySelectionPatch(state:VisualState,selected:ScenarioEvaluation,result:RecommendationResult,serial:number):Partial<VisualState> {
  const branch=legacyActionBranch(state,selected,result,serial);
  const current=branchesMatchAnchor(state)?state.futureBranches:[createRealityAnchor(state.data,state.selectedScenario,state.stressPercent,result.search.decisionTime)];
  if(current.length>=FUTURE_TREE_LIMITS.nodes)throw new Error('共享未来树已达 31 节点，请先清空未需保留的比较。');
  return {futureBranches:[...current,branch],selectedFuture:branch,selectedStation:selected.input.stationId,selectedTime:(Date.parse(selected.input.startTime)-Date.parse(state.data.meta.forecast_start))/3_600_000};
}
export function exactBrowseValue(state:VisualState,stationId:string):number {
  const sourceHour=state.selectedTime<0?state.selectedTime+24:state.selectedTime;
  const lower=Math.floor(sourceHour),a=state.data.forecast.find(point=>point.station_id===stationId&&point.horizon_h===lower);
  if(!a)throw new Error('当前节点的原序列未完整覆盖浏览时刻。');
  if(Number.isInteger(sourceHour))return a.pollutants.pm25;
  const b=state.data.forecast.find(point=>point.station_id===stationId&&point.horizon_h===lower+1);
  if(!b)throw new Error('浏览时刻的插值端点缺失。');
  return a.pollutants.pm25+(b.pollutants.pm25-a.pollutants.pm25)*(sourceHour-lower);
}
