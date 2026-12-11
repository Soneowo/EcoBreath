import { useMemo,useState } from 'react';
import { ArrowUpRight,Download,Search } from 'lucide-react';
import { atHour,clockText,dateText } from '../../data/adapters';
import { siteRoleLabel } from '../../data/schema-v2';
import { POLLUTANTS,availablePollutants,getPollutant,pollutantAt,type PollutantKey } from '../../data/pollutants';
import { useVisualEngine } from '../core/VisualState';
import { stationSeries,stationSeriesCsv } from './StationAnalysisModel';
import './station-analysis.css';

const colors=['#205847','#9c6028','#436eab'];
export default function StationAnalysis(_props:{initialPollutant?:PollutantKey}){
  const {state,store}=useVisualEngine();
  const [end,setEnd]=useState(24),[compare,setCompare]=useState(['','']),[query,setQuery]=useState(''),[order,setOrder]=useState<'name'|'mean'|'peak'>('name');
  const chosenPollutant=state.selectedPollutant,setPollutant=store.setPollutant;
  const [notice,setNotice]=useState('');
  const available=useMemo(()=>availablePollutants(state.data),[state.data]);
  const pollutant=available.includes(chosenPollutant)?chosenPollutant:'pm25';
  const spec=getPollutant(pollutant),number=(value:number|null)=>value===null?'—':value.toFixed(spec.decimals);
  const browseHour=state.selectedTime<0&&state.data.meta.source_kind==='DEMO'?state.selectedTime+24:state.selectedTime;
  const ids=[...new Set([state.selectedStation,...compare])].filter(id=>state.data.stations.some(site=>site.id===id));
  const all=useMemo(()=>state.data.stations.map(site=>stationSeries(state.data,site.id,end,pollutant)),[state.data,end,pollutant]);
  const series=ids.map(id=>all.find(row=>row.id===id)!);
  const rows=all.filter(row=>row.name.includes(query.trim())||row.id.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>order==='name'?a.id.localeCompare(b.id):order==='mean'?(a.mean??Infinity)-(b.mean??Infinity):(a.maximum??Infinity)-(b.maximum??Infinity));
  const values=series.flatMap(row=>row.points.map(point=>point.value)),peak=values.length?Math.max(...values):0;
  const step=10,yMax=Math.max(step,Math.ceil(peak/step)*step);
  const x=(hour:number)=>64+hour/end*836,y=(value:number)=>260-value/yMax*224;
  const source=state.data.meta.source_kind==='DEMO'?'模拟数据':state.data.meta.source_kind==='MODEL'?'模型预测':'导入观测';
  const exportCsv=()=>{const blob=new Blob([stationSeriesCsv(state.data,series)],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`EcoBreath_${spec.label}_站点对比.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice(`已导出 ${series.length} 个点位的 ${spec.label} 逐时序列，单位 ${spec.unit}，包含来源与数据时刻。`)};
  return <div className="pr-analysis">
    <div className="pr-analysis-source"><div><strong>{source} · {state.data.meta.dataset_label}</strong><p>{dateText(state.data,state.data.meta.forecast_start)} {clockText(state.data,state.data.meta.forecast_start)} 起，覆盖 +0…24h；按原始逐时端点统计。</p></div><span className="pr-analysis-source-tag">{source}</span></div>
    <section className="pr-analysis-chart" aria-label="站点浓度对比">
      <header><div><h2>同一时段，比较不同点位</h2><p>查看浓度变化、峰值出现时间和端点均值，再决定需要进一步核查的地点。</p></div><button className="bv-button" onClick={exportCsv}><Download size={16}/>导出对比序列</button></header>
      <div className="pr-analysis-pollutants" role="group" aria-label="分析污染物">{POLLUTANTS.map(item=><button key={item.key} aria-pressed={pollutant===item.key} disabled={!available.includes(item.key)} title={available.includes(item.key)?`${item.label} · ${item.unit}`:'当前数据集未提供完整序列及单位'} onClick={()=>setPollutant(item.key)}>{item.label}<small>{item.unit}</small></button>)}</div>
      <div className="pr-analysis-controls"><label>主要点位<select aria-label="分析主要点位" value={state.selectedStation} onChange={e=>store.setStation(e.target.value)}>{state.data.stations.map(site=><option key={site.id} value={site.id}>{site.name}</option>)}</select></label>{compare.map((id,index)=><label key={index}>对比点位 {index+1}<select aria-label={`分析对比点位 ${index+1}`} value={state.data.stations.some(site=>site.id===id)?id:''} onChange={e=>setCompare(previous=>previous.map((v,i)=>i===index?e.target.value:v))}><option value="">不添加对比</option>{state.data.stations.filter(site=>site.id!==state.selectedStation).map(site=><option key={site.id} value={site.id}>{site.name}</option>)}</select></label>)}<div className="pr-analysis-window"><span>统计窗口</span><div role="group" aria-label="站点统计窗口">{[6,12,24].map(h=><button key={h} aria-pressed={end===h} onClick={()=>setEnd(h)}>+0…{h}h</button>)}</div></div></div>
      <div className="pr-analysis-legend">{series.map((row,index)=><span key={row.id}><i style={{background:colors[index]}}/>{row.name}{index===0?'（主要点位）':''}</span>)}<span>当前选择 {spec.label} · {spec.unit}</span></div>
      <div className="pr-analysis-plot"><svg viewBox="0 0 940 308" role="img" aria-label={`从发布起点到${end}小时的${spec.label}逐时序列，单位${spec.unit}，${series.map(row=>row.name).join('、')}`}>
        {[0,.25,.5,.75,1].map(t=><g key={t}><line x1="64" x2="900" y1={y(yMax*t)} y2={y(yMax*t)} stroke="#dce3da"/><text x="50" y={y(yMax*t)+5} textAnchor="end">{(yMax*t).toFixed(0)}</text></g>)}
        {[0,end/4,end/2,end*.75,end].map(h=><g key={h}><text x={x(h)} y="288" textAnchor="middle">{clockText(state.data,atHour(state.data,h))}</text></g>)}
        {series.map((row,index)=><g key={row.id}><polyline points={row.points.map(point=>`${x(point.hour)},${y(point.value)}`).join(' ')} fill="none" stroke={colors[index]} strokeWidth="2.5" strokeLinejoin="round"/>{row.points.map(point=><circle key={point.hour} cx={x(point.hour)} cy={y(point.value)} r="3" fill={colors[index]}><title>{`${row.name} · ${clockText(state.data,point.timestamp)} · ${number(point.value)} ${spec.unit}`}</title></circle>)}</g>)}
      </svg></div>
      <div className="pr-analysis-table-scroll"><table><caption className="pr-analysis-caption">对比摘要 · 均值为 +0…{end}h 的逐时端点算术平均，不是活动负荷积分</caption><thead><tr><th>点位</th><th>端点均值</th><th>最低值</th><th>峰值</th><th>峰值时刻</th></tr></thead><tbody>{series.map(row=><tr key={row.id}><th>{row.name}</th><td>{number(row.mean)}</td><td>{number(row.minimum)}</td><td>{number(row.maximum)}</td><td>{row.peakHour===null?'—':`${clockText(state.data,atHour(state.data,row.peakHour))}（+${row.peakHour}h）`}</td></tr>)}</tbody></table></div>
      {state.selectedTime<0&&state.data.meta.source_kind==='DEMO'&&<p className="pr-analysis-note">当前为模拟回放：列表读取原始 +{browseHour.toFixed(1)}h 截面；本图仍统计 +0…{end}h 序列。</p>}
    </section>
    <section className="pr-analysis-directory" aria-label="点位数据清单"><header><div><h2>{spec.label} · 点位数据清单</h2><p>当前值对应全局浏览时刻；均值和峰值对应上方统计窗口。单位 {spec.unit}。</p></div><div className="pr-analysis-filter"><label><Search size={16}/><input aria-label="搜索分析点位" type="search" placeholder="搜索名称或编号" value={query} onChange={e=>setQuery(e.target.value)}/></label><select aria-label="点位排序" value={order} onChange={e=>setOrder(e.target.value as typeof order)}><option value="name">按编号</option><option value="mean">端点均值从低到高</option><option value="peak">峰值从低到高</option></select></div></header>
      <div className="pr-analysis-table-scroll"><table><thead><tr><th>点位</th><th>布设状态</th><th>当前值</th><th>端点均值</th><th>峰值</th><th>操作</th></tr></thead><tbody>{rows.map(row=>{const site=state.data.stations.find(s=>s.id===row.id)!;return <tr key={row.id} data-selected={row.id===state.selectedStation}><th>{row.name}<small>{row.id}</small></th><td>{site.installed?'导入声明已布设':siteRoleLabel[site.site_role]}</td><td>{number(pollutantAt(state.data,row.id,browseHour,pollutant))}</td><td>{number(row.mean)}</td><td>{number(row.maximum)}</td><td><button className="pr-analysis-row-action" aria-label={`分析 ${row.name}`} onClick={()=>store.setStation(row.id)}>查看分析</button><button className="pr-analysis-row-action" aria-label={`地图查看 ${row.name}`} onClick={()=>store.patch({selectedStation:row.id,page:'world'})}>地图查看<ArrowUpRight size={13}/></button></td></tr>})}</tbody></table>{!rows.length&&<p className="pr-analysis-empty">没有匹配的点位，请换一个名称或编号。</p>}</div>
    </section>
    {notice&&<p role="status" className="pr-analysis-notice">{notice}</p>}
    <p className="pr-analysis-note">浓度对比不计算 AQI。{state.data.meta.source_kind==='DEMO'?'模拟数据用于展示。':''}未提供完整序列或单位的污染物不可选；小数时刻按相邻端点线性插值。</p>
  </div>;
}
