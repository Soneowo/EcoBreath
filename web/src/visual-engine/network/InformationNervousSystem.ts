import type { EvidenceKind, PerformanceBudget, VisualFrame, VisualState, VisualStation } from '../types/visual.types';

export type NetworkView = VisualState['networkView'];
export type InformationCategory = 'regional_background' | 'local_history' | 'neighbor_stations' | 'meteorology' | 'cross_pollutant';
export interface NetworkNode {
  id: string; name: string; type: 'station' | 'variable' | 'region'; stationId: string | null;
  lat: number | null; lon: number | null; value: number | null; category: InformationCategory | null;
  layout: { x: number; y: number }; selected: boolean;
}
export interface NetworkEdge {
  id: string; source: string; target: string; category: InformationCategory;
  from: { lat: number; lon: number }; to: { lat: number; lon: number };
  importance: number; width: number; opacity: number; color: string;
  direction: 'source-to-target' | null; lagHours: number | null; stability: number | null;
  animationSeconds: number | null; illustrative: boolean; explanation: string;
}
export interface InformationGraph {
  nodes: NetworkNode[]; edges: NetworkEdge[]; view: NetworkView; horizon: number; selectedStation: string;
  metadata: { title: 'Model Information Flow'; evidence: EvidenceKind[]; weightMethod: string; topologyMethod: string; directionMethod: string; windowMethod: string; missing: string[]; limit: number; animationLimit:number };
}

export const INFORMATION_CATEGORIES: Record<InformationCategory, { name: string; color: string; meaning: string }> = {
  regional_background: { name: '区域共同背景', color: '#7a946b', meaning: '解释记录对区域共同信息的相对占比；不等于区域浓度或区域污染来源。' },
  local_history: { name: '本站历史信息', color: '#526c5d', meaning: '解释记录对本站过去信息的相对占比；没有历史观测时无法重建真实记忆。' },
  neighbor_stations: { name: '邻站信息', color: '#718e91', meaning: '邻站信息类别占比；本页空间分配是距离加权示意，不是站点级真实归因。' },
  meteorology: { name: '气象辅助信息', color: '#b19a68', meaning: '解释记录中的气象信息占比；不证明风、温湿度实测或污染原因。' },
  cross_pollutant: { name: '跨变量信息', color: '#a28c77', meaning: '解释记录中的跨变量类别；当前浓度只有 PM2.5，没有补造其他污染物。' },
};
export const NETWORK_CONFIG = Object.freeze({
  horizons: [1,6,12,24,48,72] as const, edges: { HIGH: 80, MEDIUM: 48, LOW: 24 },
  visibleNeighbors: { 1: 6, 6: 10, 12: 14, 24: 20, 48: 28, 72: 36 } as Record<number,number>,
  visibleCategories:{1:3,6:4,12:5,24:5,48:5,72:5} as Record<number,number>,
  visibleRegions:{1:2,6:3,12:4,24:5,48:5,72:5} as Record<number,number>,
  variableOrder:['local_history','neighbor_stations','meteorology','regional_background','cross_pollutant'] as InformationCategory[],
  distanceFloorKm: .2, width: { min: .8, importanceScale: 7 },
  stabilityFloor: .2, stabilityCeiling: .95, lagDistanceKmPerHour: 2, illustrativeWindowLagRatio:.05,
  animation: { shortest: 3, longest: 8 },
});
const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const categories = Object.keys(INFORMATION_CATEGORIES) as InformationCategory[];
const hasWeight = (station: VisualStation, category: InformationCategory) => typeof station.weights[category] === 'number' && Number.isFinite(station.weights[category]) && station.weights[category] >= 0 && station.weights[category] <= 1;
const distance = (a: VisualStation, b: VisualStation) => Math.hypot((a.lon - b.lon) * .882, a.lat - b.lat) * 111.32;
const at = (station: VisualStation) => ({ lat: station.lat, lon: station.lon });

export function buildNetwork(frame: VisualFrame, state: VisualState, budget?: PerformanceBudget): InformationGraph {
  const horizon = state.selectedHorizon;
  if (!NETWORK_CONFIG.horizons.includes(horizon as typeof NETWORK_CONFIG.horizons[number])) throw new RangeError('Information window must be 1/6/12/24/48/72h.');
  const selected = frame.stations.find(station => station.stationId === state.selectedStation);
  if (!selected) throw new RangeError('Selected information node is absent from the frame.');
  const tier = budget?.tier ?? 'MEDIUM', limit = NETWORK_CONFIG.edges[tier];
  const illustrativeChannels = frame.metadata.isMock && state.demoChannels;
  const availableGroups = categories.filter(category => hasWeight(selected, category));
  const neighbors = frame.stations.filter(station => station.stationId !== selected.stationId)
    .sort((a,b) => distance(a,selected) - distance(b,selected) || a.stationId.localeCompare(b.stationId))
    .slice(0, Math.min(NETWORK_CONFIG.visibleNeighbors[horizon],limit));
  const nodes: NetworkNode[] = [], edges: NetworkEdge[] = [];
  const selectedId = `station:${selected.stationId}`;
  nodes.push({ id:selectedId,name:selected.name,type:'station',stationId:selected.stationId,lat:selected.lat,lon:selected.lon,value:selected.value,category:null,layout:{x:400,y:270},selected:true });
  const stationNode = (station: VisualStation, index: number, count: number) => {
    const angle = -Math.PI / 2 + index / Math.max(1,count) * Math.PI * 2;
    const node: NetworkNode = { id:`station:${station.stationId}`,name:station.name,type:'station',stationId:station.stationId,lat:station.lat,lon:station.lon,value:station.value,category:null,layout:{x:400+Math.cos(angle)*280,y:270+Math.sin(angle)*195},selected:false };
    nodes.push(node); return node;
  };
  const makeEdge = (source: NetworkNode, target: NetworkNode, physicalSource: VisualStation, category: InformationCategory, share: number, suppliedWeight: number) => {
    const lagHours = illustrativeChannels ? Math.max(1,Math.min(horizon,Math.round(distance(physicalSource,selected) / NETWORK_CONFIG.lagDistanceKmPerHour+horizon*NETWORK_CONFIG.illustrativeWindowLagRatio) || 1)) : null;
    const stability = illustrativeChannels ? clamp(1 - Math.abs(physicalSource.deltaPerHour) / Math.max(1,physicalSource.value),NETWORK_CONFIG.stabilityFloor,NETWORK_CONFIG.stabilityCeiling) : null;
    const importance = suppliedWeight * share;
    edges.push({ id:`${source.id}/${target.id}/${category}`,source:source.id,target:target.id,category,from:at(physicalSource),to:at(selected),importance,
      width:NETWORK_CONFIG.width.min+Math.sqrt(importance)*NETWORK_CONFIG.width.importanceScale,
      opacity:stability===null?.55:.3+stability*.5,color:INFORMATION_CATEGORIES[category].color,
      direction:illustrativeChannels?'source-to-target':null,lagHours,stability,
      animationSeconds:lagHours===null?null:NETWORK_CONFIG.animation.shortest+clamp(lagHours / 24)*(NETWORK_CONFIG.animation.longest-NETWORK_CONFIG.animation.shortest),
      illustrative:true,explanation:`${INFORMATION_CATEGORIES[category].name}占比 ${(suppliedWeight*100).toFixed(1)}%；展示份额 ${(share*100).toFixed(1)}%，边值 ${(importance*100).toFixed(2)}%。空间拓扑/类别分配是界面示意，不是站点级真实信息增益。${illustrativeChannels?'时滞、方向与稳定度为明确示意编码。':'没有真实时滞、方向或稳定性数据，保持空缺。'}` });
  };
  if (state.networkView === 'station') {
    const stationNodes = neighbors.map((station,index) => stationNode(station,index,neighbors.length));
    neighbors.forEach((station,index) => {
      const category = availableGroups[index%Math.max(1,availableGroups.length)]; if (!category) return;
      const denominator = neighbors.reduce((sum,neighbor,neighborIndex) => availableGroups[neighborIndex%availableGroups.length]===category?sum+1/Math.max(NETWORK_CONFIG.distanceFloorKm,distance(neighbor,selected)):sum,0);
      const share = denominator ? (1/Math.max(NETWORK_CONFIG.distanceFloorKm,distance(station,selected)))/denominator : 0;
      makeEdge(stationNodes[index],nodes[0],station,category,share,selected.weights[category]);
    });
  } else if (state.networkView === 'variable') {
    const shownCategories=NETWORK_CONFIG.variableOrder.filter(category=>availableGroups.includes(category)).slice(0,NETWORK_CONFIG.visibleCategories[horizon]);
    shownCategories.forEach((category,index) => {
      const angle = -Math.PI / 2+index/Math.max(1,shownCategories.length)*Math.PI*2;
      const node:NetworkNode={id:`variable:${category}`,name:INFORMATION_CATEGORIES[category].name,type:'variable',stationId:null,lat:null,lon:null,value:selected.weights[category],category,layout:{x:400+Math.cos(angle)*265,y:270+Math.sin(angle)*190},selected:false};
      nodes.push(node);makeEdge(node,nodes[0],neighbors[index%Math.max(1,neighbors.length)]??selected,category,1,selected.weights[category]);
    });
  } else {
    const zoneById = new Map(state.data.stations.map(station=>[station.id,station.zone??'未分区']));
    const groups = new Map<string,VisualStation[]>();
    for (const station of frame.stations) { const zone=zoneById.get(station.stationId)??'未分区';if(!groups.has(zone))groups.set(zone,[]);groups.get(zone)!.push(station); }
    const names:Record<string,string>={north:'北部城芯',central:'中部城区',south:'南部暮云',east:'东侧周边',yanghu:'洋湖对照'};
    const shownRegions=[...groups].sort((a,b)=>Math.min(...a[1].map(station=>distance(station,selected)))-Math.min(...b[1].map(station=>distance(station,selected)))||a[0].localeCompare(b[0])).slice(0,NETWORK_CONFIG.visibleRegions[horizon]);
    shownRegions.forEach(([zone,stations],index) => {
      const angle=-Math.PI/2+index/shownRegions.length*Math.PI*2,lon=stations.reduce((sum,station)=>sum+station.lon,0)/stations.length,lat=stations.reduce((sum,station)=>sum+station.lat,0)/stations.length;
      const node:NetworkNode={id:`region:${zone}`,name:names[zone]??zone,type:'region',stationId:null,lat,lon,value:stations.reduce((sum,station)=>sum+station.value,0)/stations.length,category:'regional_background',layout:{x:400+Math.cos(angle)*260,y:270+Math.sin(angle)*185},selected:false};
      nodes.push(node);
      if(hasWeight(selected,'regional_background'))makeEdge(node,nodes[0],{...stations[0],lon,lat},'regional_background',stations.length/frame.stations.length,selected.weights.regional_background);
    });
  }
  edges.sort((a,b)=>b.importance-a.importance||a.id.localeCompare(b.id));
  return { nodes,edges:edges.slice(0,limit),view:state.networkView,horizon,selectedStation:selected.stationId,metadata:{
    title:'Model Information Flow',evidence:[frame.metadata.isMock?'DEMO':frame.metadata.sourceType==='MODEL'?'MODEL FORECAST':'REAL DATA','ILLUSTRATIVE'],limit,animationLimit:Math.floor(Math.min(edges.length,limit)*(budget?.networkAmount??.65)),
    weightMethod:'读取同一 VisualFrame 的解释类别占比。不是因果贡献，也不是测得的信息增益。',
    topologyMethod:'地图边复用真实地名锚点/节点均值位置；类别与距离份额为可解释的示意拓扑，未宣称真实信息传播路径。',
    directionMethod:illustrativeChannels?'DEMO：距离/2 km + 信息窗口×0.05 映射示意时滞（截断到窗口），节点变化率/浓度映射示意稳定度；箭头仅为图示读取方向。':'未提供方向、时滞或稳定性，字段为 null；图中无箭头或流动。',
    windowMethod:horizon>24?`${horizon}h 是信息结构展示窗口，扩展可见邻点；仍引用当前 −24…+24h 空气帧，没有生成超范围预测或历史。`:`${horizon}h 展示窗口决定可见邻点范围；重要度仍取当前帧，未声称模型已为该窗口重新训练。`,
    missing:[...(availableGroups.length?[]:['informationWeights']),...(illustrativeChannels?[]:['informationDirection','informationLag','informationStability'])],
  } };
}

export class InformationNervousSystem { build(frame:VisualFrame,state:VisualState,budget?:PerformanceBudget) { return buildNetwork(frame,state,budget); } }
export default InformationNervousSystem;
