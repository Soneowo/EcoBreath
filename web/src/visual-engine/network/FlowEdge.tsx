import { type CSSProperties } from 'react';
import type { NetworkEdge } from './InformationNervousSystem';
export function edgeCurve(from:{x:number;y:number},to:{x:number;y:number}) {
  const dx=to.x-from.x,dy=to.y-from.y;
  return `M${from.x},${from.y} Q${(from.x+to.x)/2-dy*.13},${(from.y+to.y)/2+dx*.13} ${to.x},${to.y}`;
}
export default function FlowEdge({ edge,path,active=true,onSelect }: {edge:NetworkEdge;path:string;active?:boolean;onSelect?:()=>void}) {
  const animated=active&&edge.direction!==null&&edge.animationSeconds!==null;
  return <g className={`bv-flow-edge ${animated?'is-flowing':''}`} style={{'--network-period':`${edge.animationSeconds??8}s`,'--network-color':edge.color} as CSSProperties} data-edge={edge.id} data-direction={edge.direction??'missing'} onClick={onSelect}>
    <path d={path} fill="none" stroke={edge.color} strokeWidth={edge.width} opacity={edge.opacity}/>
    {animated&&<path className="bv-flow-dash" d={path} fill="none" stroke={edge.color} strokeWidth={Math.max(1,edge.width*.55)} strokeDasharray="3 24" opacity=".78"/>}
    {onSelect&&<path d={path} fill="none" stroke="transparent" strokeWidth="16" role="button" tabIndex={0} aria-label={`查看${edge.id}信息边`} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect()}}}/>}
  </g>;
}
