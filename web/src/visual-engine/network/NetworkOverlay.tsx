import { useEffect, useState } from 'react';
import FlowEdge, { edgeCurve } from './FlowEdge';
import type { InformationGraph, NetworkEdge, NetworkNode } from './InformationNervousSystem';
import './network.css';

export function useNetworkVisibility() {
  const [visible,setVisible]=useState(()=>typeof document==='undefined'||!document.hidden);
  useEffect(()=>{const change=()=>setVisible(!document.hidden);document.addEventListener('visibilitychange',change);return()=>document.removeEventListener('visibilitychange',change)},[]);
  return visible;
}

export interface NetworkOverlayProps {
  graph: InformationGraph; width: number; height: number;
  project: (coordinate: {lon:number;lat:number}) => {x:number;y:number};
  active?: boolean; paused?: boolean; reduced?: boolean;
  onNode?: (node:NetworkNode) => void; onEdge?: (edge:NetworkEdge) => void;
}
/** Real map projection of declared anchor locations, never projected causal/transport paths. */
export default function NetworkOverlay({graph,width,height,project,active=true,paused=false,reduced=false,onNode,onEdge}:NetworkOverlayProps) {
  const visible=useNetworkVisibility(),moving=active&&visible&&!paused&&!reduced;
  const selected=graph.nodes.find(node=>node.selected),center=selected&&selected.lon!==null&&selected.lat!==null?project({lon:selected.lon,lat:selected.lat}):{x:width/2,y:height/2};
  const location=(node:NetworkNode)=>node.lon!==null&&node.lat!==null?project({lon:node.lon,lat:node.lat}):{x:center.x+(node.layout.x-400)*.48,y:center.y+(node.layout.y-270)*.48};
  const byId=new Map(graph.nodes.map(node=>[node.id,node]));
  return <svg className={`bv-network-map-overlay ${moving?'':'is-static'}`} width={width} height={height} viewBox={`0 0 ${Math.max(1,width)} ${Math.max(1,height)}`} role="group" aria-label="地图上的模型信息展示拓扑，锚点是真实地名位置，信息路径为示意" data-network-window={graph.horizon} data-network-view={graph.view} data-network-motion={moving?'flow':'still'}>
    {graph.edges.map((edge,index)=>{const source=byId.get(edge.source),target=byId.get(edge.target);return <FlowEdge key={edge.id} edge={edge} path={edgeCurve(source?.type==='variable'?location(source):project(edge.from),target?location(target):project(edge.to))} active={moving&&index<graph.metadata.animationLimit} onSelect={onEdge?()=>onEdge(edge):undefined}/>})}
    {graph.nodes.map(node=>{const point=location(node);return <g className="bv-network-map-node" key={node.id} transform={`translate(${point.x},${point.y})`} role={onNode?'button':undefined} tabIndex={onNode?0:undefined} aria-pressed={onNode?node.selected:undefined} aria-label={`信息节点 ${node.name}`} onClick={()=>onNode?.(node)} onKeyDown={event=>{if(onNode&&(event.key==='Enter'||event.key===' ')){event.preventDefault();onNode(node)}}}><title>{node.name} · {node.type==='region'?'节点均值位置 / 示意区域信息':node.type==='variable'?'屏幕上的信息类别符号，没有地理坐标':'地名锚点 / 信息展示'}</title><circle r={node.selected?12:node.type==='region'?8:node.type==='variable'?15:5} fill={node.selected?'#dae7bc':'#f2f5e9'} stroke="#78906f" strokeWidth={node.selected?1.5:1}/><circle r={node.selected?4:2} fill="#567553"/>{node.type==='variable'&&<text textAnchor="middle" y="29" className="bv-network-map-category">{node.name} · 示意</text>}</g>})}
  </svg>;
}
