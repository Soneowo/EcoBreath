import { ArrowUpRight,Download,GitBranch } from 'lucide-react';
import { clockText } from '../../data/adapters';
import { exportFutureEvidence } from '../../domain/futures';
import { checkStressRobustness } from '../../domain/robustness';
import { download } from '../../features/export';
import { useVisualEngine } from '../core/VisualState';
export default function SharedFutureEvidence(){
  const {state,store}=useVisualEngine(),branch=state.selectedFuture;if(!branch)return null;
  const checked=branch.parentId?checkStressRobustness(branch.evaluation.relativeLoad,branch.parentEvaluation.relativeLoad,state.stressPercent,1,state.data.meta.source):null;
  return <section className="compat-future-evidence" aria-label="共享所选行动未来"><span>SHARED ACTION FUTURE / {branch.sourceKind}</span><h2>{state.data.stations.find(station=>station.id===branch.evaluation.input.stationId)?.name} · {branch.label}</h2><h3>{clockText(state.data,branch.evaluation.input.startTime)}—{clockText(state.data,branch.evaluation.endTime)}</h3><p>相对活动负荷 {branch.evaluation.relativeLoad.toFixed(2)} · {branch.evaluation.input.durationMinutes} 分钟 · 当前压力 ±{state.stressPercent}%</p><p>{branch.parentId?checked?.passed?'当前对向压力检查保留至少 1% 优势。':'当前压力下优势不足，保留证据并继续比较。':'原计划是对照，不作为改善推荐。'}</p><small>这是共享 FutureBranch 证据；经典 PNG 只用于 ScenarioLab 实际生成的比较结果，不混用两类结构。相对负荷非医学风险。</small><div><button onClick={()=>download(new Blob([JSON.stringify({...exportFutureEvidence(state.data,state.futureBranches,[branch.id],branch.id),pinnedFutureIds:state.pinnedFutureIds},null,2)],{type:'application/json'}),'EcoBreath_共享行动未来.json')}><Download size={15}/>保存共享分支 JSON</button><button onClick={()=>store.patch({page:'futures'})}><GitBranch size={15}/>回到平行未来<ArrowUpRight size={13}/></button></div></section>;
}
