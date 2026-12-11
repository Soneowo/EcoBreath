import { useId, useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { deriveUnknownGrid, SENSING_CONFIG } from '../../domain/sensing';
import { rank, deploy, summarize } from '../sensing/AirScoutEngine';
import { useVisualEngine } from '../core/VisualState';
import EvidenceBadge from '../core/EvidenceBadge';
import { SCOUT_CONFIG } from '../sensing/SCOUT_CONFIG';

/** Same experiment as Sense; map rendering is only a projection of its distance grid. */
export function WorldSensingOverlay({width,height,project}:{width:number;height:number;project:(p:{lon:number;lat:number})=>{x:number;y:number}}){
 const {state,frame,store}=useVisualEngine(),experiment=state.sensing;
 const id=useId().replace(/:/g,'');
 const cells=useMemo(()=>experiment?deriveUnknownGrid(experiment):[],[experiment]);
 const next=useMemo(()=>experiment?rank(frame,experiment,{weights:state.sensingWeights??SCOUT_CONFIG.weights})[0]:null,[frame,experiment,state.sensingWeights]);
 if(!experiment)return null;
 const known=new Set([...experiment.seedIds,...experiment.deployedIds]);
 const [[west,south],[east,north]]=SENSING_CONFIG.mapBounds;
 const dx=(east-west)/SENSING_CONFIG.gridColumns/2,dy=(north-south)/SENSING_CONFIG.gridRows/2;
 const border=[{lon:west,lat:north},{lon:east,lat:north},{lon:east,lat:south},{lon:west,lat:south}].map(project);
 const projected=cells.map(cell=>({cell,corners:[{lon:cell.lon-dx,lat:cell.lat+dy},{lon:cell.lon+dx,lat:cell.lat+dy},{lon:cell.lon+dx,lat:cell.lat-dy},{lon:cell.lon-dx,lat:cell.lat-dy}].map(project)}));
 const cornerDistance=(a:{x:number;y:number},b:{x:number;y:number})=>Math.hypot(a.x-b.x,a.y-b.y);
 const edgeSize=projected.length?projected.reduce((sum,{corners})=>sum+Math.min(cornerDistance(corners[0],corners[1]),cornerDistance(corners[0],corners[3])),0)/projected.length:12;
 const smoothing=Math.min(48,Math.max(3,edgeSize*.42));
 return <svg className="bv-world-sensing-overlay" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={experiment.source==='DEMO'?'真实地理锚点上的模拟感知网络与距离未知雾':'原模型参考站点与距离格网，非模型方差'} data-world-sensing-count={experiment.deployedIds.length}>
  <defs><clipPath id={`bv-world-fog-clip-${id}`}><polygon points={border.map(p=>`${p.x},${p.y}`).join(' ')}/></clipPath><filter id={`bv-world-fog-smooth-${id}`} x={-smoothing*4} y={-smoothing*4} width={width+smoothing*8} height={height+smoothing*8} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation={smoothing}/></filter></defs>
  <g clipPath={`url(#bv-world-fog-clip-${id})`}><g className="bv-world-knowledge-fog" filter={`url(#bv-world-fog-smooth-${id})`} data-cell-count={cells.length} data-fog-rendering="visual-smoothing">{projected.map(({cell,corners})=><polygon key={cell.id} data-cell-id={cell.id} data-unknown={cell.unknown} data-nearest-km={cell.nearestKm} points={corners.map(p=>`${p.x},${p.y}`).join(' ')} fill="#557b66" opacity={cell.unknown*.30}><title>{`${cell.id} · 最近${experiment.source==='DEMO'?'模拟节点':'参考站点'} ${cell.nearestKm.toFixed(3)} km · 距离未知代理 ${cell.unknown.toFixed(4)}`}</title></polygon>)}</g></g>
  {experiment.sites.map(s=>{const p=project(s),isNext=next?.id===s.id;return <g key={s.id} transform={`translate(${p.x},${p.y})`} role="button" tabIndex={0} aria-label={`感知节点 ${s.name}`} onClick={()=>store.setStation(s.id)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();store.setStation(s.id)}}} style={{pointerEvents:'auto',cursor:'pointer'}}><circle r={isNext?16:known.has(s.id)?7:4} fill={isNext?'#edf5d8':known.has(s.id)?'#6f945c':'#fbfdf3'} stroke="#6b8b60" strokeWidth="1.2"/>{isNext&&<><path d="M0 -8L2 -2L8 0L2 2L0 8L-2 2L-8 0L-2 -2Z" fill="#557b42"/><text x="22" y="4" fontSize="12" fill="#355432">NEXT SENSOR · {s.name}</text></>}<title>{`${s.name} · ${known.has(s.id)?experiment.source==='DEMO'?'模拟已选':'原模型参考站':'候选位置'} · 非安装设备`}</title></g>})}
 </svg>;
}

export default function WorldSensingPanel(){
 const {state,frame,store}=useVisualEngine(),experiment=state.sensing;
 const next=useMemo(()=>experiment?rank(frame,experiment,{weights:state.sensingWeights??SCOUT_CONFIG.weights})[0]:null,[frame,experiment,state.sensingWeights]);
 if(!experiment)return <p>当前没有可用的布设候选位置。</p>;
 const result=summarize(experiment);
 if(experiment.source!=='DEMO')return <section className="bv-world-sensing-panel"><h3>同一批预测，<br/>同一组参考站点。</h3><p>当前显示 {experiment.seedIds.length} 个地图范围内的原模型参考站点。浓度、污染物和时刻与呼吸世界同步，参考位置不代表已核实的设备安装状态。</p><EvidenceBadge kinds={[experiment.source==='MODEL'?'MODEL FORECAST':'REAL DATA','VISUAL METAPHOR']} compact/><p>距离格网只表达与这些参考位置的远近，不是模型误差、预测方差或新增监测的收益。当前没有独立候选点，不推荐新增设备。</p><div className="bv-scout-quick-summary"><strong>{experiment.seedIds.length}</strong><span>原生参考站点<br/>新增设备 0</span></div><button className="bv-button" onClick={()=>store.patch({page:'sense'})}>查看模型监测核查 →</button><details className="bv-scout-grid-details"><summary>查看原始距离格网</summary><div className="bv-scout-grid-table"><table><thead><tr><th>格点</th><th>最近参考站 / km</th><th>距离比例</th></tr></thead><tbody>{deriveUnknownGrid(experiment).map(cell=><tr key={cell.id}><th scope="row">{cell.id}</th><td>{cell.nearestKm.toFixed(3)}</td><td>{cell.unknown.toFixed(4)}</td></tr>)}</tbody></table></div></details><p className="bv-world-method">原站表经纬度按声明显示，坐标基准未独立核验；没有新增观测或重新训练。</p></section>;
 return <section className="bv-world-sensing-panel"><span className="bv-kicker">SENSOR CONSTELLATION</span><h3>让未知，<br/>成为下一次观测。</h3><p>距离未知代理：深色表示距模拟节点更远。13 × 18 原始格网仅作视觉平滑，不代表污染浓度或校准置信度。星标表示共享公开权重下的下一候选。</p><EvidenceBadge kinds={['SIMULATED','ILLUSTRATIVE']} compact/><div className="bv-scout-quick-summary"><strong>{experiment.deployedIds.length}/{experiment.budget}</strong><span>本轮模拟新增<br/>参考锚点覆盖 {result.after.coveragePercent.toFixed(1)}%</span></div><p>推荐：{next?.name??'没有剩余可选位置'}<br/>Prototype active-sensing score · {next?.score?.toFixed(1)??'—'}</p><button className="bv-button primary" disabled={!next||experiment.deployedIds.length>=experiment.budget} onClick={()=>{if(next)store.patch({sensing:deploy(experiment,next.id)})}}><Sparkles size={14}/> FIND NEXT SENSOR</button><button className="bv-button" onClick={()=>store.patch({page:'sense'})}>进入布设实验室 →</button><details className="bv-scout-grid-details"><summary>查看原始距离格网</summary><p>以下是未平滑的原始代理值；视图平滑不参与评分。</p><div className="bv-scout-grid-table"><table><thead><tr><th>格点</th><th>最近节点 / km</th><th>距离未知代理</th></tr></thead><tbody>{deriveUnknownGrid(experiment).map(cell=><tr key={cell.id}><th scope="row">{cell.id}</th><td>{cell.nearestKm.toFixed(3)}</td><td>{cell.unknown.toFixed(4)}</td></tr>)}</tbody></table></div></details><p className="bv-world-method">四项评分权重与布设实验室同步。未安装传感器、未取得新观测、未更新预测。</p></section>;
}
