import { Layers3, Map, Mountain, MoveUpRight } from 'lucide-react';
import { availablePollutants, getPollutant, POLLUTANTS } from '../../data/pollutants';
import { useVisualEngine } from '../core/VisualState';
import { useVisualTelemetry } from '../core/VisualRuntime';
import EvidenceBadge from '../core/EvidenceBadge';
import type { AirTerrain } from './AirTerrain';
import { terrainViewStore, useTerrainMode } from './TerrainViewState';
import { concentrationHeight, TERRAIN_ENCODING } from './TerrainSurface';
import type { EvidenceKind } from '../types/visual.types';
import './terrain.css';

export default function TerrainPanel({ terrain = null, compact = false }: { terrain?: AirTerrain | null; compact?: boolean; active?: boolean }) {
  const { frame, state, store } = useVisualEngine();
  const metrics = useVisualTelemetry();
  const mode = useTerrainMode();
  const diagnostic = terrain?.getDiagnostics();
  const pollutant = getPollutant(frame.pollutant), available = availablePollutants(state.data);
  const kinds: EvidenceKind[] = [frame.metadata.sourceType==='DEMO'?'DEMO':frame.metadata.sourceType==='MODEL'?'MODEL FORECAST':'REAL DATA','INTERPOLATED','VISUAL METAPHOR'];
  const maxHeight = concentrationHeight(frame.field.max), selectedHeight = concentrationHeight(frame.selected.value);
  return <section className={`bv-terrain-panel${compact ? ' compact' : ''}`} aria-label="空气浓度地形" data-terrain-mode={mode} data-terrain-source={frame.metadata.sourceType}>
    <header className="bv-terrain-heading"><span><Mountain size={14}/> CONCENTRATION TERRAIN</span><small>ONE FIELD / TWO FORMS</small></header>
    <h3>让空气的起伏，<br/>成为可读的地形。</h3>
    <p className="bv-terrain-intro">同一片 {pollutant.label} 浓度场，从平面升起。表面的高低帮助比较空间差异，站点数值仍是阅读依据。</p>
    <EvidenceBadge kinds={kinds} compact/>
    <div className="bv-terrain-modes" role="group" aria-label="空气地形形态">
      <button type="button" aria-pressed={mode === '2d'} className={mode === '2d' ? 'active' : ''} onClick={() => terrainViewStore.setMode('2d')}><Map size={16}/><span><strong>平面场</strong><small>2D FIELD</small></span></button>
      <button type="button" aria-pressed={mode === '3d'} className={mode === '3d' ? 'active' : ''} onClick={() => terrainViewStore.setMode('3d')}><Layers3 size={16}/><span><strong>浓度地形</strong><small>3D TERRAIN</small></span></button>
    </div>
    <div className="bv-terrain-pollutants" role="group" aria-label="地形污染物">{POLLUTANTS.map(item => <button type="button" key={item.id} className={item.id === frame.pollutant ? 'active' : ''} aria-pressed={item.id === frame.pollutant} disabled={!available.includes(item.id)} title={available.includes(item.id) ? `${item.label} · ${item.unit}，同步全局污染物` : '当前资料未提供完整逐时序列'} onClick={() => store.setPollutant(item.id)}>{item.label}{!available.includes(item.id) && <small>未提供</small>}</button>)}</div>
    <div className="bv-terrain-scale"><div><span>固定浓度标尺</span><strong>0 — 180 <small>µg/m³</small></strong></div><div className="bv-terrain-gradient"/><div className="bv-terrain-scale-ticks"><span>0</span><span>60</span><span>120</span><span>180</span></div></div>
    <div className="bv-terrain-selection"><span className="bv-terrain-kicker"><MoveUpRight size={11}/> 当前站点</span><label><select aria-label="浓度地形站点" value={state.selectedStation} onChange={event => store.setStation(event.target.value)}>{frame.stations.map(station => <option key={station.stationId} value={station.stationId}>{station.name}</option>)}</select></label><div className="bv-terrain-values"><div><strong>{frame.selected.value.toFixed(1)}</strong><span>{pollutant.label} · {pollutant.unit}</span></div><div><strong>{selectedHeight.toFixed(0)}</strong><span>视觉高度 · m</span></div></div></div>
    <dl className="bv-terrain-summary"><div><dt>场内浓度范围</dt><dd>{frame.field.min.toFixed(1)} — {frame.field.max.toFixed(1)} µg/m³</dd></div><div><dt>最高站点视觉高度</dt><dd>{maxHeight.toFixed(0)} m</dd></div><div><dt>当前网格预算</dt><dd>{diagnostic?.mesh ?? `${metrics?.budget.terrainMesh ?? 56} 级`}</dd></div><div><dt>呈现路径</dt><dd>{diagnostic ? diagnostic.fallback ? 'Canvas · 2.5D' : 'WebGL · 地图共用投影' : '按性能自动选择'}</dd></div></dl>
    <div className="bv-terrain-method"><strong>高度 = min(C ÷ 180, 1) × {TERRAIN_ENCODING.maximumHeightMetres} m</strong><p>高度只用于编码浓度，地形并非实测大气层或污染云。五项共用固定视觉标尺，切换时间或污染物不会自动拉伸起伏；超过 180 的浓度保留原始数值，高度在顶端截断。该标尺不是 AQI 或健康等级。</p><p>{frame.field.method.replace(/[。.]$/,"")}。网格采用与呼吸场一致的 IDW 权重和地理边界；低性能或窄屏自动切为与地图对齐的 2.5D。</p><small>{state.animationPaused || state.reducedMotion ? '静态模式 · 形态与时间变化直接呈现目标' : '850ms 共享时钟形变 · 时间改变从当前表面继续'}</small></div>
  </section>;
}
