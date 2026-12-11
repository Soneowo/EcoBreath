import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Download, Layers, Radar, RotateCcw, Undo2 } from 'lucide-react';
import type { ForecastDataset } from '../../data/types';
import boundary from '../../data/tianxin-boundary.json';
import { download } from '../export';
import { activeSensingSites, createSensingExperiment, deployNextSensor, deriveUnknownGrid, distanceKm, exportSensingRecord, rankSensingCandidates, resetSensingExperiment, sensingMetrics, SENSING_CONFIG, undoSensor } from '../../domain/sensing';
import type { SensorBudget, SensingCandidate, SensingExperiment } from '../../domain/sensing';
import './airScout.css';

interface AirScoutProps { data: ForecastDataset; reduced?: boolean; onView?: (stationId: string) => void; experiment?:SensingExperiment; onExperimentChange?:(experiment:SensingExperiment)=>void }
const [[west, south], [east, north]] = SENSING_CONFIG.mapBounds;
const mapHeight = 704, mapScale = mapHeight / (north - south), lonScale = Math.cos((north + south) / 2 * Math.PI / 180);
const mapWidth = (east - west) * lonScale * mapScale, mapLeft = (900 - mapWidth) / 2;
const project = (lon: number, lat: number): [number, number] => [mapLeft + (lon - west) * lonScale * mapScale, 48 + (north - lat) * mapScale];
const polygons = (boundary as unknown as { features: { geometry: { coordinates: number[][][][] } }[] }).features.flatMap(f => f.geometry.coordinates);
const districtPath = polygons.map(polygon => polygon.map(ring => ring.map((coordinate, i) => {
  const [x, y] = project(coordinate[0], coordinate[1]);
  return `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
}).join(' ') + ' Z').join(' ')).join(' ');
const labels = [
  { text: '洋湖', lon: 112.922, lat: 28.143, anchor: 'end' },
  { text: '天心北部', lon: 112.973, lat: 28.207, anchor: 'middle' },
  { text: '天心中部', lon: 112.982, lat: 28.095, anchor: 'middle' },
  { text: '暮云 · 南托', lon: 112.986, lat: 27.968, anchor: 'middle' },
  { text: '东侧周边', lon: 113.082, lat: 28.127, anchor: 'middle' },
];
const format = (n: number) => n.toFixed(1);

function ScoreDetails({ candidate }: { candidate: SensingCandidate }) {
  const rows = [
    { label: 'U · 距离未知代理', value: candidate.components.uncertainty, detail: `最近模拟节点 ${format(candidate.nearestKm)} km / 8 km，上限 1`, max: 45 },
    { label: 'D · 新增覆盖互补', value: candidate.components.novelty, detail: `新增覆盖 ${candidate.addedCoverage} 个锚点 / 当前未覆盖锚点数`, max: 35 },
    { label: 'R · 活动任务代理', value: candidate.components.relevance, detail: `活动支持种类占比 ${Math.round(candidate.relevance * 100)}%；非人口权重`, max: 20 },
    { label: 'C · 等成本假设', value: -candidate.components.cost, detail: '每个候选点成本均为 1；尚无真实部署成本', max: 5 },
  ];
  return <details className="scout-score-details"><summary>展开代理评分构成 <span>45U + 35D + 20R − 5C</span></summary>
    <div className="scout-score-rows">{rows.map(row => <div className="scout-score-row" key={row.label}>
      <div><strong>{row.label}</strong><b>{row.value > 0 ? '+' : ''}{format(row.value)}</b></div>
      <div className="scout-score-track"><span style={{ width: `${Math.min(100, Math.abs(row.value) / row.max * 100)}%` }} /></div>
      <small>{row.detail}</small>
    </div>)}</div>
  </details>;
}

export default function AirScout({ data, reduced = false, onView,experiment:controlledExperiment,onExperimentChange }: AirScoutProps) {
  const initial = useMemo(() => createSensingExperiment(data, 3), [data]);
  const [localExperiment,setLocalExperiment]=useState(initial);
  const experiment=controlledExperiment??localExperiment;
  const setExperiment=(update:SensingExperiment|((current:SensingExperiment)=>SensingExperiment))=>{const next=typeof update==='function'?update(experiment):update;if(onExperimentChange)onExperimentChange(next);else setLocalExperiment(next)};
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [showFog, setShowFog] = useState(true);
  const [showCoverage, setShowCoverage] = useState(true);
  useEffect(() => { if(controlledExperiment===undefined)setLocalExperiment(initial); setInspectedId(null); }, [initial]);
  const ranked = useMemo(() => rankSensingCandidates(experiment), [experiment]);
  const next = ranked[0];
  const metrics = useMemo(() => sensingMetrics(experiment), [experiment]);
  const baseline = useMemo(() => sensingMetrics(resetSensingExperiment(experiment)), [experiment]);
  const active = useMemo(() => activeSensingSites(experiment), [experiment]);
  const grid = useMemo(() => deriveUnknownGrid(experiment), [experiment]);
  const seedSet = new Set(experiment.seedIds), deployedSet = new Set(experiment.deployedIds);
  const completed = experiment.deployedIds.length >= experiment.budget;
  const inspected = ranked.find(s => s.id === inspectedId);
  const nextNearest = next && active.length ? [...active].sort((a, b) => distanceKm(next, a) - distanceKm(next, b))[0] : undefined;
  const cellWidth = mapWidth / SENSING_CONFIG.gridColumns, cellHeight = mapHeight / SENSING_CONFIG.gridRows;
  const coverageRadius = SENSING_CONFIG.coverageRadiusKm / 111.195 * mapScale;
  const doExport = () => download(new Blob([JSON.stringify(exportSensingRecord(experiment), null, 2)], { type: 'application/json' }), 'EcoBreath_V5_AirScout_候选网络实验.json');

  return <section className={`scout-workspace${reduced ? ' scout-reduced' : ''}`} aria-label="AirScout 候选网络设计实验" data-source="DEMO" data-status="proxy_experiment">
    <header className="scout-heading"><div><div className="scout-eyebrow"><Radar size={15} /> AIRSCOUT / SENSOR CONSTELLATION <span>DEMO</span></div>
      <h2>城市还不知道哪里？</h2><p>让下一次感知，去往更值得了解的地方。</p></div>
      <div className="scout-experiment-label">候选网络设计实验<small>代理评分 · 全部为模拟选择</small></div>
    </header>

    <div className="scout-topbar"><div className="scout-budget"><span>新增模拟节点预算</span><div role="group" aria-label="新增传感器预算">{([1, 3, 5] as SensorBudget[]).map(budget => <button key={budget} className={experiment.budget === budget ? 'scout-active' : ''} aria-pressed={experiment.budget === budget} onClick={() => { setExperiment(e => resetSensingExperiment(e, budget)); setInspectedId(null); }}>{budget} <small>个</small></button>)}</div><small>切换预算将重启本轮实验</small></div>
      <div className="scout-stepper" aria-label={`已模拟部署 ${experiment.deployedIds.length} / ${experiment.budget} 个`}>{Array.from({ length: experiment.budget }, (_, index) => <span key={index} className={index < experiment.deployedIds.length ? 'scout-done' : ''}>{index < experiment.deployedIds.length ? <Check size={13} /> : index + 1}</span>)}<b>{experiment.deployedIds.length} / {experiment.budget}</b></div>
      <div className="scout-tools"><button aria-label="撤回上一模拟节点" onClick={() => setExperiment(undoSensor)} disabled={!experiment.deployedIds.length}><Undo2 size={15} /> 撤回</button><button onClick={() => { setExperiment(e => resetSensingExperiment(e)); setInspectedId(null); }}><RotateCcw size={15} /> 重置</button><button onClick={doExport}><Download size={15} /> 导出实验</button></div>
    </div>

    <div className="scout-body"><div className="scout-field-column"><div className="scout-field">
      <div className="scout-map-caption"><div><span>UNKNOWN FIELD</span><strong>未知场 · 感知星群</strong><small>洋湖 + 完整天心区 + 东侧周边</small></div><div className="scout-layer-toggles"><button aria-pressed={showFog} className={showFog ? 'scout-on' : ''} onClick={() => setShowFog(s => !s)}><Layers size={13} /> 距离未知</button><button aria-pressed={showCoverage} className={showCoverage ? 'scout-on' : ''} onClick={() => setShowCoverage(s => !s)}>2 km 覆盖</button></div></div>
      <svg className="scout-constellation" viewBox="0 0 900 800" role="img" aria-label={`${experiment.sites.length} 个地理锚点的模拟感知星群；${experiment.deployedIds.length} 个新增模拟节点。雾表达距离未知代理，不表达污染风险。`}>
        <defs><pattern id="scout-map-grid" width="36" height="36" patternUnits="userSpaceOnUse"><path d="M36 0H0V36" fill="none" stroke="#a9c7c4" strokeWidth=".6" opacity=".4" /></pattern></defs>
        <rect x={mapLeft} y="48" width={mapWidth} height={mapHeight} rx="14" fill="#f5f9f8" />
        <rect x={mapLeft} y="48" width={mapWidth} height={mapHeight} rx="14" fill="url(#scout-map-grid)" />
        <path d={districtPath} fill="#e7f1ed" stroke="none" fillRule="evenodd" />
        {showFog && <g className="scout-fog" data-layer="distance-unknown">{grid.map(cell => { const [x, y] = project(cell.lon, cell.lat); return <rect key={cell.id} x={x - cellWidth / 2 + .8} y={y - cellHeight / 2 + .8} width={cellWidth - 1.6} height={cellHeight - 1.6} rx="5" fill="#8fa9ae" opacity={.035 + cell.unknown * .55}><title>{`距离未知代理 ${(cell.unknown * 100).toFixed(0)} / 100 · 最近模拟节点 ${format(cell.nearestKm)} km`}</title></rect>; })}</g>}
        {showCoverage && <g>{active.map(s => { const [x, y] = project(s.lon, s.lat); return <circle key={s.id} cx={x} cy={y} r={coverageRadius} fill={deployedSet.has(s.id) ? '#96ce98' : '#65b5ab'} fillOpacity=".085" stroke="#389d91" strokeOpacity=".23" strokeDasharray="3 5" />; })}</g>}
        <path d={districtPath} fill="none" stroke="#457c74" strokeWidth="1.6" strokeDasharray="5 4" />
        {next && nextNearest && !completed && <line x1={project(next.lon, next.lat)[0]} y1={project(next.lon, next.lat)[1]} x2={project(nextNearest.lon, nextNearest.lat)[0]} y2={project(nextNearest.lon, nextNearest.lat)[1]} stroke="#6ba79a" strokeWidth="1.3" strokeDasharray="4 6" />}
        {experiment.sites.map(site => { const [x, y] = project(site.lon, site.lat), isSeed = seedSet.has(site.id), deployed = deployedSet.has(site.id), best = next?.id === site.id && !completed;
          return <g key={site.id} className={`scout-map-node${best ? ' scout-map-next' : ''}${deployed ? ' scout-map-deployed' : ''}`} transform={`translate(${x},${y})`} data-site-id={site.id} data-site-role={site.role} data-simulated={isSeed || deployed ? 'true' : 'false'} role="button" tabIndex={0} aria-label={`${site.name}，${deployed ? '本轮模拟新增' : isSeed ? '初始模拟节点' : site.role === 'candidate_site' ? '候选节点' : '示例锚点'}`} onClick={() => setInspectedId(site.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setInspectedId(site.id); } }}>
            {best && <circle className="scout-next-ring" r="16" fill="none" stroke="#078c7d" strokeWidth="1.5" />}
            {deployed && <circle r="13" fill="#c7ecae" stroke="#078c7d" strokeWidth="1.1" />}
            <circle r={isSeed || deployed ? 5.4 : best ? 6.2 : 4.3} fill={deployed ? '#078c7d' : isSeed ? '#91aaa5' : '#ffffff'} stroke={isSeed ? '#557970' : '#078c7d'} strokeWidth={best ? 2.5 : 1.3} />
            <circle r="11" fill="transparent" /><title>{site.name} · {site.id} · {site.role} · 未安装设备</title>
            {(best || deployed) && <text x="16" y="5" className="scout-node-label">{site.name}</text>}
          </g>;
        })}
        {labels.map(label => { const [x, y] = project(label.lon, label.lat); return <text key={label.text} x={x} y={y} textAnchor={label.anchor as 'middle' | 'end'} className="scout-geolabel">{label.text}</text>; })}
        <g transform="translate(828,62)"><path d="M0 29V0M-5 8L0 0L5 8" stroke="#45645f" fill="none" strokeWidth="1.5" /><text y="45" textAnchor="middle" className="scout-axis-label">N</text></g>
        <g transform={`translate(${mapLeft + 16},776)`}><path d={`M0-7V0H${2 / 111.195 * mapScale}V-7`} fill="none" stroke="#647f78" /><text x={1 / 111.195 * mapScale} y="17" textAnchor="middle" className="scout-axis-label">2 km</text></g>
        <text x="28" y="770" className="scout-axis-label">WGS84 · 北向朝上</text>
      </svg>
      <div className="scout-map-legend"><span><i className="scout-legend-seed" /> 初始模拟节点 {experiment.seedIds.length}</span><span><i className="scout-legend-candidate" /> 候选锚点</span><span><i className="scout-legend-new" /> 本轮模拟新增</span><span><i className="scout-legend-fog" /> 距离未知代理</span></div>
      <p className="scout-map-note">虚线为 OSM 天心区边界，范围同时保留洋湖与东侧周边。雾浓表示离模拟节点更远，与污染危险无关。</p>
    </div>

    <div className="scout-metrics" aria-live="polite"><div><small>候选锚点覆盖</small><strong><span data-metric="coverage">{format(metrics.coveragePercent)}</span><em>%</em></strong><p>{metrics.coveredAnchors} / {metrics.totalAnchors} 个锚点 · 2 km 阈值</p><b>初始 {format(baseline.coveragePercent)}% <ArrowRight size={11} /> 当前 {format(metrics.coveragePercent)}%</b></div><div><small>平均距离未知代理</small><strong><span data-metric="unknown">{format(metrics.meanUnknown)}</span><em>/ 100</em></strong><p>锚点最近距离 / 8 km 的平均值</p><b>比初始减少 {format(Math.max(0, baseline.meanUnknown - metrics.meanUnknown))} 点</b></div></div>
    </div>

    <aside className="scout-recommendations"><div className="scout-next-card"><div className="scout-card-kicker"><Radar size={16} /> {completed ? 'EXPERIMENT COMPLETE' : 'NEXT BEST SENSOR'}<span>DEMO</span></div>
      {next && !completed ? <><span className="scout-node-number">{next.id} · 候选节点</span><h3>{next.name}</h3><p className="scout-coordinate">{next.lat.toFixed(5)}° N / {next.lon.toFixed(5)}° E</p>
        <div className="scout-gain"><div><small>代理评分</small><strong>{format(next.score)}</strong></div><div><small>预计新增覆盖锚点</small><strong>+{next.addedCoverage}</strong></div></div>
        <p className="scout-next-reason">距最近模拟节点 <b>{format(next.nearestKm)} km</b>；新增节点可让 <b>{next.addedCoverage} 个</b>当前未覆盖锚点进入 2 km 距离阈值。</p>
        <ScoreDetails candidate={next} />
        <button className="scout-deploy" onClick={() => { setExperiment(deployNextSensor); setInspectedId(null); }}>模拟部署下一节点 <ArrowRight size={17} /></button>
        {onView && <button className="scout-view" onClick={() => onView(next.id)}>在真实底图查看此候选位置</button>}
      </> : <div className="scout-complete"><div><Check size={26} /></div><h3>{completed ? '本轮模拟选择完成' : '没有可部署候选'}</h3><p>{completed ? `已按 ${experiment.budget} 个预算完成模拟部署。你可以撤回、重置或导出依据。` : '请提供可部署的 candidate_site；当前没有可信的下一节点。'}</p><strong>实际设备安装：0</strong><button onClick={doExport}><Download size={15} /> 保存本轮实验</button></div>}
    </div>

    <div className="scout-ranking"><div><h4>候选排序</h4><span>每一步重新计算</span></div>{ranked.slice(0, 5).map((site, index) => <button key={site.id} className={site.id === inspectedId ? 'scout-selected' : ''} onClick={() => setInspectedId(site.id)}><i>{String(index + 1).padStart(2, '0')}</i><span><strong>{site.name}</strong><small>{site.id} · 新增覆盖 +{site.addedCoverage}</small></span><b>{format(site.score)}</b></button>)}{!ranked.length && <p>全部可部署候选已被选择。</p>}</div>
    {inspected && <div className="scout-inspector"><h4>{inspected.name} <span>{inspected.id}</span></h4><p>候选节点 · 实际安装：否</p><ScoreDetails candidate={inspected} />{onView && <button onClick={() => onView(inspected.id)}>查看地理位置 <ArrowRight size={13} /></button>}</div>}
    {experiment.deployedIds.length > 0 && <div className="scout-history"><h4>本轮模拟轨迹</h4><ol>{experiment.deployedIds.map(id => <li key={id}><Check size={12} /><span>{experiment.sites.find(s => s.id === id)?.name}</span><small>{id}</small></li>)}</ol></div>}
    </aside></div>

    <footer className="scout-boundary-note"><strong>我们正在设计感知网络，而非证明最优网络。</strong><p>初始 {experiment.seedIds.length} 个节点仅作为模拟起点；新增选择没有安装设备或采集新观测。覆盖是候选锚点的距离覆盖，未知度是距离代理。活动支持比例仅作任务代理；成本采用等成本假设。本实验不会修改空气预测。</p></footer>
  </section>;
}
