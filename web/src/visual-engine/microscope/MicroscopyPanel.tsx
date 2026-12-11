import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CircleDot, Expand, Map as MapIcon, Microscope, Pause, Play, X } from 'lucide-react';
import { stationZone, REGIONS } from '../../data/regions';
import { getPollutant } from '../../data/pollutants';
import EvidenceBadge from '../core/EvidenceBadge';
import { useVisualEngine } from '../core/VisualState';
import { useVisualScene, useVisualTelemetry } from '../core/VisualRuntime';
import { PerformanceGovernor } from '../core/PerformanceGovernor';
import { encodeMicroscope, microscopeStation, type MicroscopeDepth } from './MicroscopeEncoder';
import BreathParticleMicroscope from './BreathParticleMicroscope';
import './microscope.css';

const depths: {id: MicroscopeDepth; title: string; en: string}[] = [
  {id: 'city', title: '城市', en: 'CITY'}, {id: 'district', title: '展示片区', en: 'DISTRICT'},
  {id: 'station', title: '空气节点', en: 'STATION'}, {id: 'particle', title: '抽象显微场', en: 'PARTICLE'},
];
const valueText = (value: number | null, unit = '') => value === null ? '未提供' : `${value.toFixed(1)}${unit}`;

export default function MicroscopyPanel({onReturnToCity, initialDepth = 'city'}: {onReturnToCity?: () => void; initialDepth?: MicroscopeDepth}) {
  const {state, frame, store} = useVisualEngine();
  const pollutant = getPollutant(frame.pollutant);
  const [depth, setDepth] = useState<MicroscopeDepth>(initialDepth), [error, setError] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null), viewport = useRef<HTMLDivElement>(null), scene = useRef<BreathParticleMicroscope | null>(null), depthRef = useRef(depth);
  const explanation = useRef<HTMLDialogElement>(null), fallbackBudget = useMemo(() => new PerformanceGovernor().getBudget(), []);
  depthRef.current = depth;
  const factory = useCallback(() => {
    if (!canvas.current) return null;
    try {const current = new BreathParticleMicroscope(canvas.current); current.setDepth(depthRef.current); scene.current = current; setError(''); return current;}
    catch (caught) {setError((caught as Error).message); return null;}
  }, []);
  const runtime = useVisualScene('microscope', factory, state.page === 'explore');
  const telemetry = useVisualTelemetry();
  useEffect(() => {
    if (!viewport.current || !runtime) return;
    const resize = () => {const element = viewport.current;if (!element || !scene.current) return;scene.current.resize(element.clientWidth, element.clientHeight, runtime.animation.getBudget().pixelRatio);runtime.animation.invalidate();};
    const observer = new ResizeObserver(resize); observer.observe(viewport.current); resize();
    return () => {observer.disconnect();};
  }, [runtime]);
  useEffect(() => {scene.current?.setDepth(depth); runtime?.animation.invalidate();}, [depth, runtime]);
  const scoped = microscopeStation(frame, depth, state.data.stations), encoding = encodeMicroscope(scoped.station, telemetry?.budget ?? runtime?.animation.getBudget() ?? fallbackBudget, frame.pollutant);
  const index = depths.findIndex(item => item.id === depth);
  const selectedSource = state.data.stations.find(station => station.id === state.selectedStation)!;
  const zone = stationZone(selectedSource), zoneLabel = REGIONS.find(region => region.id === zone)?.label ?? zone;
  const currentZoneSites = state.data.stations.filter(station => stationZone(station) === zone);
  const go = (next: MicroscopeDepth) => {setDepth(next);};
  const returnCity = () => {if (onReturnToCity) onReturnToCity(); else store.patch({page: 'world'});};
  const selected = frame.selected;
  const badgeKinds = [...new Set([...frame.metadata.evidence.filter(kind => kind === 'DEMO' || kind === 'MODEL FORECAST' || kind === 'REAL DATA' || kind === 'ILLUSTRATIVE'), 'VISUAL METAPHOR' as const])];
  return <section className="bv-microscopy-panel" aria-label="空气微观视觉显微镜" data-microscope-depth={depth} data-visual-time={frame.horizon} data-selected-station={state.selectedStation}>
    <header className="bv-microscopy-heading"><div><span><Microscope size={16}/> BREATH PARTICLE MICROSCOPE</span><h2>从城市到节点，逐层读懂空气。</h2><p>同一份 {pollutant.label} 与已提供的气象资料，逐层转译为抽象视觉。这里不测量真实微粒，也不模拟微观物理。</p></div><EvidenceBadge kinds={badgeKinds} compact/></header>
    <nav className="bv-microscopy-depths" aria-label="空气显微下钻层级">{depths.map((item, position) => <button type="button" key={item.id} aria-current={depth === item.id ? 'step' : undefined} onClick={() => go(item.id)}><small>{String(position + 1).padStart(2, '0')}</small><span>{item.en}<strong>{item.title}</strong></span>{position < depths.length - 1 && <ArrowRight size={12}/>}</button>)}</nav>
    <div className="bv-microscopy-layout"><div className="bv-microscopy-world"><div className="bv-microscopy-instrument-head"><div className="bv-microscopy-caption"><span>{depths[index].en} / {scoped.count} DATA NODES</span><strong>{depth === 'city' ? '全域参考节点' : depth === 'district' ? zoneLabel : selected.name}</strong><p>{scoped.scope} · {state.selectedTime >= 0 ? '+' : ''}{state.selectedTime}h</p></div><div className="bv-microscopy-control"><button aria-label={state.animationPaused ? '恢复显微呼吸' : '暂停显微呼吸'} aria-pressed={state.animationPaused} onClick={() => store.patch({animationPaused: !state.animationPaused})}>{state.animationPaused ? <Play size={17}/> : <Pause size={17}/>}</button><button aria-label="解释显微编码" onClick={() => explanation.current?.showModal()}><CircleDot size={17}/></button></div></div><div className="bv-microscopy-viewport" ref={viewport}><canvas ref={canvas} className="bv-microscopy-canvas" role="img" aria-label={`${scoped.scope}，${pollutant.label} ${scoped.station.value.toFixed(1)} ${pollutant.unit} 的抽象符号粒子场，非CFD`} data-visual-time={frame.horizon} data-encoded-particles={encoding.particleCount} data-wind-available={encoding.windAvailable}/></div>{error && <div className="bv-microscopy-error"><strong>视觉场未启动</strong><p>{error}</p><span>浓度、来源与编码图例仍可使用。</span></div>}<div className="bv-microscopy-frame-note">科学数据的视觉隐喻 · 非真实微粒成像<small>SYMBOLS, NOT PHYSICAL PARTICLES</small></div></div>
      <aside className="bv-microscopy-details"><span className="bv-microscopy-kicker">ONE CANONICAL FRAME</span><h3>{depth === 'city' || depth === 'district' ? '多个节点，一个聚合视角。' : '一个节点，多个可解释通道。'}</h3><label className="bv-microscopy-select">当前空气节点<select aria-label="显微镜空气节点" value={state.selectedStation} onChange={event => store.setStation(event.target.value)}>{state.data.stations.map(station => <option value={station.id} key={station.id}>{station.name}</option>)}</select></label><label className="bv-microscopy-select">展示片区<select aria-label="显微镜展示片区" value={zone} onChange={event => {const station = state.data.stations.find(item => stationZone(item) === event.target.value);if (station) store.setStation(station.id);}}>{REGIONS.filter(region => region.id !== 'all').map(region => <option value={region.id} key={region.id} disabled={!state.data.stations.some(station => stationZone(station) === region.id)}>{region.label}</option>)}</select></label><p className="bv-microscopy-scope">{depth === 'city' ? `${frame.stations.length} 个全域节点简单均值，不按面积或人口加权。` : depth === 'district' ? `${currentZoneSites.length} 个展示片区节点简单均值；展示片区不是行政统计边界。` : '仅使用当前所选节点；时间与主城市世界共用。'}</p>
        <dl className="bv-microscopy-readout"><div><dt>{pollutant.label}</dt><dd>{scoped.station.value.toFixed(1)}<small>µg/m³</small></dd></div><div><dt>变化率</dt><dd>{scoped.station.deltaPerHour >= 0 ? '+' : ''}{scoped.station.deltaPerHour.toFixed(1)}<small>µg/m³/h</small></dd></div><div><dt>符号数</dt><dd>{encoding.particleCount}<small>性能预算内</small></dd></div><div><dt>呼吸周期</dt><dd>{encoding.pulsePeriod.toFixed(1)}<small>秒</small></dd></div></dl>
        <details className="bv-microscopy-channels" open={depth === 'particle'}><summary>气象与双层资料</summary><dl><div><dt>风速</dt><dd>{valueText(scoped.station.windSpeed, ' m/s')}</dd></div><div><dt>风向 · 来向</dt><dd>{valueText(scoped.station.windDirection, '°')}</dd></div><div><dt>湿度</dt><dd>{valueText(scoped.station.humidity, '%')}</dd></div><div><dt>温度</dt><dd>{valueText(scoped.station.temperature, '°C')}</dd></div><div><dt>共同背景 G</dt><dd>{valueText(scoped.station.globalComponent)}</dd></div><div><dt>有符号残差 R</dt><dd>{scoped.station.localComponent === null ? '未提供' : `${scoped.station.localComponent > 0 ? '+' : ''}${scoped.station.localComponent.toFixed(1)}`}</dd></div></dl><p>{frame.metadata.weatherMethod}</p><p>{frame.metadata.decompositionMethod}</p></details>
        <div className="bv-microscopy-actions">{index > 0 && <button className="bv-button" onClick={() => go(depths[index - 1].id)}><ArrowLeft size={13}/>返回上层</button>}{index < depths.length - 1 && <button className="bv-button primary" onClick={() => go(depths[index + 1].id)}><Expand size={13}/>进入{depths[index + 1].title}</button>}{index === depths.length - 1 && <button className="bv-button primary" onClick={returnCity}><MapIcon size={13}/>回到城市世界</button>}</div>
      </aside></div>
    <div className="bv-microscopy-legend"><span>{pollutant.label} → 符号密度</span><span>|变化率| → 呼吸节律</span><span>有效风 → 定向漂移</span><span>湿度 → 纹理幅度</span><span>G / R → 外膜与偏移</span></div>
    <dialog ref={explanation} className="bv-dialog" aria-label="显微视觉编码解释"><div className="bv-dialog-head"><span>WHY THESE SYMBOLS</span><button aria-label="关闭显微编码解释" onClick={() => explanation.current?.close()}><X size={18}/></button></div><h2>这些粒子，<br/>是一种可读的语言。</h2><ol className="bv-microscopy-explanation">{encoding.notes.map(note => <li key={note}>{note}</li>)}</ol><p>五项浓度共用 0–180 µg/m³ 的视觉尺度映射符号数量，非 AQI；HIGH/MEDIUM/LOW 上限为 540/320/120。降档减少表示数量，不改变文字数值、预测或行动计算。</p><button className="bv-button primary" onClick={() => explanation.current?.close()}>回到当前视角</button></dialog>
  </section>;
}
