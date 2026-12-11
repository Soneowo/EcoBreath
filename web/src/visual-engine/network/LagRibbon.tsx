import type { NetworkEdge } from './InformationNervousSystem';
export default function LagRibbon({ edge }: { edge: NetworkEdge }) {
  return <div className="bv-lag-ribbon"><span><small>重要度</small><strong>{(edge.importance*100).toFixed(2)}%</strong></span><span><small>时滞 {edge.lagHours===null?'未提供':'· 示意'}</small><strong>{edge.lagHours===null?'—':`${edge.lagHours}h`}</strong></span><span><small>稳定度 {edge.stability===null?'未提供':'· 示意'}</small><strong>{edge.stability===null?'—':`${Math.round(edge.stability*100)}%`}</strong></span></div>;
}
