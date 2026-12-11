import { useSyncExternalStore } from 'react';
import { loadLabSimulation, toLabDataset } from '../../data/adapters-v2';
import { DEFAULT_SCENARIO, ACTIVITY_OPTIONS, type ScenarioInput } from '../../data/types';
import { createSensingExperiment } from '../../domain/sensing';
import { reassessFutureTreeStress, type FutureForkResult, type FutureBranch } from '../../domain/futures';
import { MAP_BOUNDS } from '../../data/regions';
import { createVisualFrame } from './VisualDataAdapter';
import type { VisualFrame, VisualState } from '../types/visual.types';
import { availablePollutants, type PollutantId } from '../../data/pollutants';
import { parsePredictionResult } from '../../model-prediction/validation';
import type { PredictionResult } from '../../model-prediction/types';

const data = loadLabSimulation();
let state: VisualState = {
  data, selectedTime:8, selectedHorizon:6, selectedStation:'S01', selectedPollutant:'pm25',
  selectedScenario:{...DEFAULT_SCENARIO}, selectedFuture:null, futureBranches:[], pinnedFutureIds:[],futureBatchIds:[],futureForkSerial:0,
  visualMode:'breath',page:'world',globalLocalRatio:0,uncertaintyMode:'hidden',stressPercent:15,
  prediction:null,predictionRestoreState:typeof window!=='undefined'&&window.ecoPrediction?'loading':'none',
  soundEnabled:false,soundPaused:false,soundVolume:0.12,arEnabled:false,animationPaused:false,
  reducedMotion:typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches,
  demoChannels:true,sensing:createSensingExperiment(data,3),networkView:'station',timeReplayRunning:false,
};
const listeners = new Set<()=>void>();
let cachedState:VisualState|null=null, cachedFrame:VisualFrame|null=null;
export const visualStore = {
  getSnapshot:()=>state,
  subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener)}},
  patch:(patch:Partial<VisualState>)=>{
    const next={...state,...patch};
    next.selectedTime=Math.max(next.data.meta.source_kind==='DEMO'&&next.demoChannels?-24:0,Math.min(24,next.selectedTime));
    if(next.data.meta.source_kind!=='DEMO'||!next.demoChannels)next.timeReplayRunning=false;
    if(![1,6,12,24,48,72].includes(next.selectedHorizon))next.selectedHorizon=state.selectedHorizon;
    next.stressPercent=Math.max(0,Math.min(40,next.stressPercent));
    if(next.stressPercent!==state.stressPercent&&next.data===state.data&&next.futureBranches.length){
      next.futureBranches=reassessFutureTreeStress(next.data,next.futureBranches,next.stressPercent);
      next.selectedFuture=next.futureBranches.find(branch=>branch.id===next.selectedFuture?.id)??null;
    }
    next.globalLocalRatio=Math.max(-1,Math.min(1,next.globalLocalRatio));
    next.soundVolume=Math.max(0,Math.min(0.3,next.soundVolume));
    if(!next.data.stations.some(s=>s.id===next.selectedStation))next.selectedStation=next.data.stations[0].id;
    if(next.selectedPollutant!==state.selectedPollutant&&!availablePollutants(next.data).includes(next.selectedPollutant))next.selectedPollutant='pm25';
    if(patch.selectedStation&&next.prediction?.stations.some(s=>s.id===next.selectedStation))next.predictionStationId=next.selectedStation;
    if(Object.keys(next).every(k=>Object.is(state[k as keyof VisualState],next[k as keyof VisualState])))return;
    state=next; listeners.forEach(listener=>listener());
  },
  setTime:(hour:number)=>{if(!Number.isFinite(hour))return;visualStore.patch({selectedTime:hour})},
  setHorizon:(horizon:number)=>{if(![1,6,12,24,48,72].includes(horizon))return;visualStore.patch(horizon<=24?{selectedHorizon:horizon,selectedTime:horizon}:{selectedHorizon:horizon})},
  setStation:(id:string)=>{if(state.data.stations.some(s=>s.id===id))visualStore.patch({selectedStation:id})},
  setPollutant:(id:PollutantId)=>{if(availablePollutants(state.data).includes(id))visualStore.patch({selectedPollutant:id})},
  setPredictionStation:(id:string)=>{if(state.prediction?.stations.some(s=>s.id===id))visualStore.patch({predictionStationId:id,...(state.data.stations.some(s=>s.id===id)?{selectedStation:id}:{})})},
  setScenario:(input:ScenarioInput)=>{visualStore.patch({selectedScenario:{...input},selectedStation:input.stationId,selectedTime:Math.max(0,Math.min(24,(Date.parse(input.startTime)-Date.parse(state.data.meta.forecast_start))/3600000))})},
  nextForkId:()=>{const serial=(state.futureForkSerial??0)+1;visualStore.patch({futureForkSerial:serial});return serial;},
  commitFork:(result:FutureForkResult,nodes:FutureBranch[])=>{
    visualStore.patch({futureBranches:nodes,...(result.parent.parentId===null?{futureBatchIds:result.branches.map(branch=>branch.id)}:{}),selectedFuture:nodes.find(branch=>branch.id===state.selectedFuture?.id)??null,pinnedFutureIds:(state.pinnedFutureIds??[]).filter(id=>nodes.some(branch=>branch.id===id))});
  },
  acceptPrediction:(input:unknown)=>{const result=parsePredictionResult(input);if(!result.map_dataset?.stations.length)throw new Error('本次结果没有当前地图范围内的模型站点。');visualStore.load(result.map_dataset,result);},
  resetBrowse:()=>{const site=state.data.stations[0],activityId=site.supported_activities[0];visualStore.patch({selectedStation:site.id,selectedTime:state.data.meta.source_kind==='MODEL'?6:0,selectedPollutant:'pm25',selectedFuture:null,futureBranches:[],pinnedFutureIds:[],futureBatchIds:[],selectedScenario:{stationId:site.id,startTime:state.data.meta.forecast_start,durationMinutes:60,activityId,activityWeight:ACTIVITY_OPTIONS.find(a=>a.id===activityId)!.defaultWeight}})},
  load:(input:unknown,prediction?:PredictionResult)=>{
    const next=toLabDataset(input),site=next.stations.find(s=>s.id===state.selectedStation)??next.stations[0],activityId=site.supported_activities[0];
    const provenance=next.meta as typeof next.meta&{coordinate_reference_assumption?:string;checkpoint_sha256?:string};
    const disclosedModelCoordinates=provenance.source_kind==='MODEL'&&provenance.checkpoint_sha256==='a1f3be8fde8497146e7ba0cee6f214ffc52fb40a1b1a0dd90945041fd8184856'&&provenance.coordinate_reference_assumption==='display_original_lon_lat_as_EPSG4326_unverified';
    if(!/WGS.?84|EPSG.?4326/i.test(next.meta.coordinate_system)&&!disclosedModelCoordinates)throw new Error('实景地图需要 WGS84 / EPSG:4326 经纬度，请先转换并声明。');
    if(next.stations.some(station=>station.lon<MAP_BOUNDS[0][0]||station.lon>MAP_BOUNDS[1][0]||station.lat<MAP_BOUNDS[0][1]||station.lat>MAP_BOUNDS[1][1]))throw new Error('站点坐标超出天心、洋湖与东侧周边地图覆盖范围。');
    const selected=next.stations.find(s=>s.id===state.selectedStation)??site;
    visualStore.patch({data:next,selectedStation:selected.id,selectedTime:prediction?6:0,selectedHorizon:prediction?6:1,selectedPollutant:availablePollutants(next).includes(state.selectedPollutant)?state.selectedPollutant:'pm25',prediction:prediction??null,predictionStationId:prediction?selected.id:undefined,predictionRestoreState:prediction?'restored':'none',selectedFuture:null,futureBranches:[],pinnedFutureIds:[],futureBatchIds:[],futureForkSerial:0,sensing:createSensingExperiment(next,3),sensingWeights:undefined,timeReplayRunning:false,arEnabled:false,soundEnabled:false,
      selectedScenario:{stationId:site.id,startTime:next.meta.forecast_start,durationMinutes:60,activityId,activityWeight:ACTIVITY_OPTIONS.find(a=>a.id===activityId)!.defaultWeight},demoChannels:next.meta.source_kind==='DEMO'});
  },
  getFrame:()=>{if(state!==cachedState||!cachedFrame){cachedFrame=createVisualFrame(state);cachedState=state}return cachedFrame},
};
export function useVisualState(){return useSyncExternalStore(visualStore.subscribe,visualStore.getSnapshot,visualStore.getSnapshot)}
export function useVisualFrame(){useVisualState();return visualStore.getFrame()}
export function useVisualEngine(){const state=useVisualState();return{state,frame:visualStore.getFrame(),store:visualStore}}
