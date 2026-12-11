import { useId, useState } from 'react';
import { SENSING_CONFIG, type SensingExperiment, type UnknownCell } from '../../domain/sensing';
import { useVisualState } from '../core/VisualState';
import { SCOUT_MAP } from './SCOUT_CONFIG';
import type { ScoutCandidate } from './AirScoutEngine';
import './sensing.css';
export { createConstellation } from './SensorConstellationModel';

const [[west, south], [east, north]] = SENSING_CONFIG.mapBounds;
export function projectSite(site: {lon: number; lat: number}) {
  return {x: SCOUT_MAP.padding + (site.lon - west) / (east - west) * (SCOUT_MAP.width - SCOUT_MAP.padding * 2),
    y: SCOUT_MAP.padding + (north - site.lat) / (north - south) * (SCOUT_MAP.height - SCOUT_MAP.padding * 2)};
}
export default function SensorConstellation({experiment, ranked, inspectedId, nextId, fog, showCoverage, onInspect, label}: {
  experiment: SensingExperiment; ranked: ScoutCandidate[]; inspectedId: string | null; nextId: string | null;
  fog: UnknownCell[] | null; showCoverage: boolean; onInspect: (id: string) => void; label: string;
}) {
  const state = useVisualState(), id = useId().replace(/:/g, ''), seeds = new Set(experiment.seedIds), deployed = new Set(experiment.deployedIds);
  const [rawGrid,setRawGrid] = useState(false);
  const cellWidth = (SCOUT_MAP.width - 2 * SCOUT_MAP.padding) / SENSING_CONFIG.gridColumns, cellHeight = (SCOUT_MAP.height - 2 * SCOUT_MAP.padding) / SENSING_CONFIG.gridRows;
  const rx = SENSING_CONFIG.coverageRadiusKm / (111.195 * .882) / (east - west) * (SCOUT_MAP.width - 2 * SCOUT_MAP.padding);
  const ry = SENSING_CONFIG.coverageRadiusKm / 111.195 / (north - south) * (SCOUT_MAP.height - 2 * SCOUT_MAP.padding);
  return <div className="bv-scout-graph-frame" tabIndex={0} role="region" aria-label="感知网络图；窄屏可横向浏览">
    <div className="bv-scout-fog-key"><span>距离未知代理 · 深色表示更远<small>原始 13 × 18 格网的视觉平滑；非污染、非校准置信度</small></span>{fog&&<button className="bv-scout-fog-toggle" type="button" aria-pressed={rawGrid} onClick={()=>setRawGrid(!rawGrid)}>{rawGrid?'返回平滑视图':'查看原始格网'}</button>}</div>
    <svg viewBox={`0 0 ${SCOUT_MAP.width} ${SCOUT_MAP.height}`} className="bv-sensor-constellation" aria-label={label} role="group" data-simulated-deployments={experiment.deployedIds.length} data-fog-rendering={rawGrid?'raw-grid':'visual-smoothing'}>
    <defs>
      <pattern id={`bv-scout-grid-${id}`} width="46" height="46" patternUnits="userSpaceOnUse"><path d="M 46 0 H 0 V 46" fill="none" stroke="#cad9ba" strokeWidth=".65" opacity=".25"/></pattern>
      <filter id={`bv-scout-fog-${id}`} x={SCOUT_MAP.padding-cellWidth} y={SCOUT_MAP.padding-cellHeight} width={SCOUT_MAP.width-2*SCOUT_MAP.padding+2*cellWidth} height={SCOUT_MAP.height-2*SCOUT_MAP.padding+2*cellHeight} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation={Math.min(cellWidth,cellHeight)*.42}/></filter>
      <clipPath id={`bv-scout-clip-${id}`}><rect x={SCOUT_MAP.padding} y={SCOUT_MAP.padding} width={SCOUT_MAP.width-2*SCOUT_MAP.padding} height={SCOUT_MAP.height-2*SCOUT_MAP.padding}/></clipPath>
    </defs>
    <rect x="12" y="12" width={SCOUT_MAP.width - 24} height={SCOUT_MAP.height - 24} rx="25" fill="#edf4e3"/>
    <rect x={SCOUT_MAP.padding} y={SCOUT_MAP.padding} width={SCOUT_MAP.width - 2 * SCOUT_MAP.padding} height={SCOUT_MAP.height - 2 * SCOUT_MAP.padding} fill={`url(#bv-scout-grid-${id})`}/>
    <text x="42" y="28" className="bv-scout-axis">{west.toFixed(3)}° E</text><text x={SCOUT_MAP.width - 43} y="28" textAnchor="end" className="bv-scout-axis">{east.toFixed(3)}° E</text><text x="42" y={SCOUT_MAP.height - 16} className="bv-scout-axis">{south.toFixed(3)}° N</text><text x={SCOUT_MAP.width - 43} y={SCOUT_MAP.height - 16} textAnchor="end" className="bv-scout-axis">{north.toFixed(3)}° N · ↑ 北</text>
    {fog && <g clipPath={`url(#bv-scout-clip-${id})`}><g className="bv-knowledge-fog" filter={rawGrid?undefined:`url(#bv-scout-fog-${id})`} data-cell-count={fog.length}>{fog.map(cell => {const point = projectSite(cell);return <rect key={cell.id} data-cell-id={cell.id} data-unknown={cell.unknown} data-nearest-km={cell.nearestKm} x={point.x - cellWidth / 2} y={point.y - cellHeight / 2} width={cellWidth+.35} height={cellHeight+.35} fill="#557b66" opacity={cell.unknown * .40} stroke={rawGrid?'#758f81':undefined} strokeWidth={rawGrid ? .6 : undefined}><title>{`${cell.id} · 最近模拟节点 ${cell.nearestKm.toFixed(3)} km · 距离未知代理 ${cell.unknown.toFixed(4)}；非污染浓度`}</title></rect>;})}</g></g>}
    {showCoverage && <g className="bv-scout-coverage">{experiment.sites.filter(site => seeds.has(site.id) || deployed.has(site.id)).map(site => {const point = projectSite(site);return <ellipse key={site.id} cx={point.x} cy={point.y} rx={rx} ry={ry} fill={deployed.has(site.id) ? '#b7d591' : '#c6d8b5'} fillOpacity=".18" stroke={deployed.has(site.id) ? '#95b574' : '#afc294'} strokeWidth=".8" strokeDasharray="3 6"/>;})}</g>}
    {experiment.sites.map(site => {const point = projectSite(site), active = seeds.has(site.id) || deployed.has(site.id), next = site.id === nextId, inspected = inspectedId === site.id, candidate = ranked.find(item => item.id === site.id);return <g key={site.id} transform={`translate(${point.x} ${point.y})`} className={`bv-scout-node${next ? ' next' : ''}${inspected ? ' inspected' : ''}${active ? ' known' : ''}`} data-site-id={site.id} role="button" tabIndex={0} aria-pressed={inspected} aria-label={`${site.name}，${deployed.has(site.id) ? '本轮模拟新增' : seeds.has(site.id) ? '模拟初始节点' : candidate ? '可选候选节点' : '参考锚点'}`} onClick={() => onInspect(site.id)} onKeyDown={event => {if (event.key === 'Enter' || event.key === ' ') {event.preventDefault(); onInspect(site.id);}}}>
      {(next || inspected) && <circle r={next ? '18' : '13'} fill="#eff6e5" fillOpacity=".80" stroke={next ? '#8db572' : '#aac293'} strokeWidth=".9"/>}
      <circle r={active ? '4.7' : '3.4'} fill={deployed.has(site.id) ? '#789e5e' : seeds.has(site.id) ? '#8aa578' : '#f5f8ee'} stroke={active ? '#6b8e58' : '#9dae8b'} strokeWidth="1"/>
      {next && <path d="M 0 -8 L 1.8 -2 L 8 0 L 1.8 2 L 0 8 L -1.8 2 L -8 0 L -1.8 -2 Z" fill="#6e9259"/>}
      {(next || inspected) && <text x="21" y="4" className="bv-scout-node-label">{site.name}</text>}
    </g>;})}
  </svg><p className="bv-scout-map-notice">SIMULATED · 地理坐标布设实验 · {state.selectedTime >= 0 ? '+' : ''}{state.selectedTime}h 数据帧。平滑仅改变格网呈现，不改变原始距离、覆盖与候选评分。</p></div>;
}
