import { useEffect, useMemo, useState } from 'react';
import { Activity, Network, RotateCcw, Search } from 'lucide-react';
import EvidenceBadge from '../core/EvidenceBadge';
import { useVisualEngine } from '../core/VisualState';
import { useVisualRuntime, useVisualTelemetry } from '../core/VisualRuntime';
import FlowEdge, { edgeCurve } from './FlowEdge';
import LagRibbon from './LagRibbon';
import { buildNetwork, INFORMATION_CATEGORIES, NETWORK_CONFIG, type NetworkView } from './InformationNervousSystem';
import { useNetworkVisibility } from './NetworkOverlay';
import './network.css';

const views:{id:NetworkView;label:string;en:string}[]=[{id:'station',label:'站点',en:'STATION'},{id:'variable',label:'变量',en:'VARIABLE'},{id:'regional',label:'区域',en:'REGIONAL'}];

export default function NetworkPanel({compact=false,active=true}:{compact?:boolean;active?:boolean}) {
  const {state,frame,store}=useVisualEngine(),runtime=useVisualRuntime(),metrics=useVisualTelemetry(),visible=useNetworkVisibility();
  const budget=runtime?.animation.getBudget()??metrics?.budget;
  const graph=useMemo(()=>buildNetwork(frame,state,budget),[frame,state.selectedHorizon,state.selectedStation,state.networkView,state.demoChannels,budget?.tier]);
  const [focus,setFocus]=useState<string|null>(null),[edgeId,setEdgeId]=useState<string|null>(null);
  useEffect(()=>{setFocus(null);setEdgeId(null)},[state.selectedStation,state.networkView,state.selectedHorizon]);
  const edge=graph.edges.find(candidate=>candidate.id===edgeId)??graph.edges[0]??null;
  const moving=active&&state.visualMode==='network'&&state.page==='world'&&!state.animationPaused&&!state.reducedMotion&&visible;
  const selectEdge=(id:string)=>{setEdgeId(id);const selected=graph.edges.find(candidate=>candidate.id===id);if(selected)setFocus(selected.source)};
  const nodesById=new Map(graph.nodes.map(node=>[node.id,node]));
  return <section className={`bv-network-panel ${compact?'is-compact':''} ${moving?'':'is-static'}`} aria-label="城市空气信息神经网络" data-network-horizon={graph.horizon} data-network-view={graph.view} data-network-edges={graph.edges.length} data-visual-time={frame.horizon} data-network-motion={moving?'flow':'still'}>
    <header className="bv-network-heading"><span><Network size={14}/> MODEL INFORMATION FLOW</span><small>INFORMATION DEPENDENCY</small></header>
    <h3>让信息，<br/>显现它的连接。</h3><p className="bv-network-intro">窗口改变观看范围。线的宽度来自当前解释占比，地图连接与流动语法另行标为示意。</p>
    <EvidenceBadge kinds={graph.metadata.evidence} compact/>
    <div className="bv-network-view" role="group" aria-label="信息网络视图">{views.map(view=><button type="button" key={view.id} aria-pressed={state.networkView===view.id} className={state.networkView===view.id?'active':''} onClick={()=>store.patch({networkView:view.id})}><strong>{view.label}</strong><small>{view.en}</small></button>)}</div>
    <div className="bv-network-windows" role="group" aria-label="信息网络窗口">{NETWORK_CONFIG.horizons.map(horizon=><button type="button" key={horizon} aria-pressed={state.selectedHorizon===horizon} className={state.selectedHorizon===horizon?'active':''} onClick={()=>store.patch({selectedHorizon:horizon})}>{horizon}H</button>)}</div>
    <div className="bv-network-frame-note"><Activity size={12}/><span>空气帧 {frame.horizon>=0?'+':''}{frame.horizon}h</span><span>信息窗口 {graph.horizon}h</span></div>
    <div className="bv-network-graph-frame" tabIndex={0} role="region" aria-label="信息网络图；窄屏可横向浏览"><svg className="bv-network-diagram" viewBox="0 0 800 535" role="group" aria-label={`${state.networkView} 信息展示网络，${graph.horizon}小时窗口，${graph.edges.length}条示意边`}>
      <ellipse cx="400" cy="270" rx="280" ry="195" fill="none" stroke="#d9e3cd" strokeWidth="1" strokeDasharray="2 8"/>
      <ellipse cx="400" cy="270" rx="170" ry="120" fill="none" stroke="#e4eadb" strokeWidth="1"/>
      {graph.edges.map((candidate,index)=>{const from=nodesById.get(candidate.source),to=nodesById.get(candidate.target);if(!from||!to)return null;const highlighted=!focus||candidate.source===focus||candidate.target===focus;return <g key={candidate.id} opacity={highlighted?1:.16}><FlowEdge edge={candidate} path={edgeCurve(from.layout,to.layout)} active={moving&&highlighted&&index<graph.metadata.animationLimit} onSelect={()=>selectEdge(candidate.id)}/></g>})}
      {graph.nodes.map((node,index)=>{const related=!focus||node.id===focus||graph.edges.some(candidate=>(candidate.source===focus&&candidate.target===node.id)||(candidate.target===focus&&candidate.source===node.id));const label=node.selected||node.type!=='station'||graph.nodes.length<22||index%3===0;return <g key={node.id} className="bv-network-node" transform={`translate(${node.layout.x},${node.layout.y})`} opacity={related?1:.3} role="button" tabIndex={0} aria-pressed={focus===node.id} aria-label={`高亮信息节点 ${node.name}`} onClick={()=>setFocus(focus===node.id?null:node.id)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setFocus(focus===node.id?null:node.id)}}}><title>{node.name} · {node.value===null?'无数值':node.type==='variable'?`${(node.value*100).toFixed(1)}%解释占比`:`${node.value.toFixed(1)}µg/m³`}</title><circle r={node.selected?51:node.type==='station'?12:28} fill={node.selected?'#e2edcf':'#f3f6eb'} stroke={node.selected?'#819d70':'#a9b99a'} strokeWidth={node.selected?1.2:.9}/><circle r={node.selected?38:node.type==='station'?4:7} fill={node.selected?'#d2e1ba':node.category?INFORMATION_CATEGORIES[node.category].color:'#879e74'} opacity={node.selected ? .6 : .85}/>{node.selected?<><text y="-3" textAnchor="middle" className="bv-network-core-value">{node.value?.toFixed(0)}</text><text y="17" textAnchor="middle" className="bv-network-core-unit">PM2.5</text><text y="73" textAnchor="middle" className="bv-network-node-name selected">{node.name}</text></>:label&&<text y={node.type==='station'?27:45} textAnchor="middle" className="bv-network-node-name">{node.name}</text>}</g>})}
    </svg></div>
    <div className="bv-network-map-summary"><span>{graph.nodes.length} 个展示节点 · {graph.edges.length} 条边</span><button type="button" onClick={()=>{setFocus(null);setEdgeId(null)}}><RotateCcw size={11}/> 清除高亮</button></div>
    <label className="bv-network-station"><span>当前目标站点</span><select aria-label="信息网络目标站点" value={state.selectedStation} onChange={event=>store.setStation(event.target.value)}>{frame.stations.map(station=><option key={station.stationId} value={station.stationId}>{station.name}</option>)}</select></label>
    {edge?<div className="bv-network-edge-detail"><span className="bv-network-detail-kicker"><Search size={11}/> 当前信息连接</span><strong>{nodesById.get(edge.source)?.name} {edge.direction===null?'—':'→'} {nodesById.get(edge.target)?.name}</strong><span className="bv-network-category"><i style={{background:edge.color}} aria-hidden="true"/>{INFORMATION_CATEGORIES[edge.category].name} · {edge.direction===null?'无方向资料':'示意读取方向'}</span><LagRibbon edge={edge}/><p>{edge.explanation}</p></div>:<div className="bv-network-empty"><Network size={23}/><strong>解释占比尚未提供</strong><p>节点仍来自统一空气帧；没有用随机权重填补信息连接。</p></div>}
    <details className="bv-network-method"><summary>信息连接意味着什么</summary><p>{graph.metadata.weightMethod}</p><p>{graph.metadata.topologyMethod}</p><p>{graph.metadata.directionMethod}</p><p>{graph.metadata.windowMethod}</p><p>信息依赖不是污染原因，界面连接不能用于推断干预效果。</p></details>
  </section>;
}
