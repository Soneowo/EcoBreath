import { useSyncExternalStore } from 'react';
import { loadLabSimulation } from '../../data/adapters-v2';
import type { ScenarioInput,ScenarioEvaluation,RecommendationResult } from '../../data/types';
import { useVisualEngine } from '../core/VisualState';
import { useVisualRuntime } from '../core/VisualRuntime';
import { commitPlanPatch,anchorFromBrowsePatch,legacySelectionPatch } from './WorkbenchBridge';
import './workbench-compat.css';

const visibilityListeners=new Set<()=>void>();
const visibilityChanged=()=>visibilityListeners.forEach(listener=>listener());
function subscribeVisibility(listener:()=>void){if(typeof document==='undefined')return()=>{};if(!visibilityListeners.size)document.addEventListener('visibilitychange',visibilityChanged);visibilityListeners.add(listener);return()=>{visibilityListeners.delete(listener);if(!visibilityListeners.size)document.removeEventListener('visibilitychange',visibilityChanged);};}
const hidden=()=>typeof document!=='undefined'&&document.hidden;
export function useWorkbenchBridge(active=true){
  const engine=useVisualEngine(),runtime=useVisualRuntime();
  const isHidden=useSyncExternalStore(subscribeVisibility,hidden,()=>false),operating=active&&!isHidden;
  return {...engine,operating,
    browseTime:(hour:number)=>engine.store.setTime(hour),browseStation:(id:string)=>engine.store.setStation(id),
    commitAction:(partial:Partial<ScenarioInput>)=>engine.store.patch(commitPlanPatch(engine.store.getSnapshot(),partial)),
    anchorFromBrowse:()=>engine.store.patch(anchorFromBrowsePatch(engine.store.getSnapshot())),
    setStress:(stressPercent:number)=>engine.store.patch({stressPercent}),
    setReduced:(reduced:boolean)=>runtime?runtime.setReducedOverride(reduced):engine.store.patch({reducedMotion:reduced}),
    selectLegacy:(evaluation:ScenarioEvaluation,result:RecommendationResult)=>{const serial=engine.store.nextForkId();engine.store.patch(legacySelectionPatch(engine.store.getSnapshot(),evaluation,result,serial));},
    resetDemo:()=>engine.state.data.meta.source_kind==='DEMO'?engine.store.load(loadLabSimulation()):engine.store.resetBrowse(),
  };
}
