import { useRef, useState } from 'react';
import { Fingerprint, HelpCircle, Pause, Play, X } from 'lucide-react';
import EvidenceBadge from '../core/EvidenceBadge';
import { useVisualEngine } from '../core/VisualState';
import { VISUAL_MOTION } from '../core/AnimationController';
import { getPollutant } from '../../data/pollutants';
import GlyphEncoder from './GlyphEncoder';
import BreathGlyph from './BreathGlyph';
import './dna.css';

export default function AirDNA() {
  const {state, frame, store} = useVisualEngine(), encoding = GlyphEncoder.encode(frame.selected, frame);
  const [pulse, setPulse] = useState(true), [halo, setHalo] = useState(true), [membrane, setMembrane] = useState(true);
  const explanation = useRef<HTMLDialogElement>(null);
  const station = frame.selected, pollutant = getPollutant(frame.pollutant);
  return <section className="bv-dna-panel" aria-label="空气生命指纹" data-signature-id={encoding.id} data-visual-time={frame.horizon} style={{'--bv-dna-ui-duration': `${VISUAL_MOTION.ui}ms`} as React.CSSProperties}>
    <header className="bv-dna-heading"><span><Fingerprint size={14}/> AIR DNA</span><small>DATA → FORM</small></header>
    <h3>{station.name}</h3><p className="bv-dna-state">{station.stateLabel}<span>{station.deltaPerHour >= 0 ? '+' : ''}{station.deltaPerHour.toFixed(1)} µg/m³/h</span></p>
    <BreathGlyph station={station} frame={frame} showPulse={pulse} showHalo={halo} showMembrane={membrane}/>
    <div className="bv-dna-identity"><span>BREATH SIGNATURE ID</span><code>{encoding.id}</code></div>
    <EvidenceBadge kinds={[frame.metadata.sourceType === 'DEMO' ? 'DEMO' : frame.metadata.sourceType === 'MODEL' ? 'MODEL FORECAST' : 'REAL DATA', ...(frame.metadata.evidence.includes('ILLUSTRATIVE') ? ['ILLUSTRATIVE' as const] : [])]} compact/>
    <dl className="bv-dna-legend"><div><dt>核心尺寸</dt><dd>{pollutant.label} · {station.value.toFixed(1)} {pollutant.unit}</dd></div><div><dt>呼吸节律</dt><dd>|逐时变化| · {encoding.period.toFixed(1)} 秒 / 周期</dd></div><div><dt>压力外环</dt><dd>±{state.stressPercent}% 设定 · 非统计区间</dd></div></dl>
    <p className="bv-dna-scale-note">五项共用 0–180 µg/m³ 的视觉尺度，用于读数比较，不表示 AQI 或健康等级。</p>
    <details className="bv-dna-controls"><summary>查看通道与编码</summary><label><span>呼吸节律</span><input type="checkbox" aria-label="指纹呼吸节律" checked={pulse} onChange={event => setPulse(event.target.checked)}/></label><label><span>压力外环</span><input type="checkbox" aria-label="指纹压力外环" checked={halo} onChange={event => setHalo(event.target.checked)}/></label><label><span>背景 / 残差幅度环{encoding.globalRatio === null && <small>缺少分解资料</small>}</span><input type="checkbox" aria-label="指纹双层幅度环" checked={membrane && encoding.globalRatio !== null} disabled={encoding.globalRatio === null} onChange={event => setMembrane(event.target.checked)}/></label><p>{station.windSpeed !== null && station.windDirection !== null ? `方向角 ${station.windDirection.toFixed(0)}° · 风速 ${station.windSpeed.toFixed(1)} m/s。${frame.metadata.evidence.includes('ILLUSTRATIVE') ? '当前来自明确示例气象。' : '按导入字段声明展示。'}` : '风向 / 风速缺失，方向指示已隐藏。'}</p><p>外围轮廓表示同帧节点浓度分布；双层幅度不是污染成因占比。</p></details>
    <div className="bv-dna-actions"><button type="button" onClick={() => explanation.current?.showModal()}><HelpCircle size={13}/> 为什么是这个指纹？</button><button type="button" aria-pressed={state.animationPaused} aria-label={state.animationPaused ? '恢复全局动画' : '暂停全局动画'} onClick={() => store.patch({animationPaused: !state.animationPaused})}>{state.animationPaused ? <Play size={13}/> : <Pause size={13}/>}</button></div>
    <dialog ref={explanation} className="bv-dialog bv-dna-explanation" aria-label="空气指纹编码解释"><div className="bv-dialog-head"><span>WHY THIS SIGNATURE</span><button aria-label="关闭指纹解释" onClick={() => explanation.current?.close()}><X size={18}/></button></div><h2>每一道轮廓，<br/>都有数据的来处。</h2><p>{encoding.id} · {station.name}</p><ol>{encoding.notes.map(note => <li key={note}>{note}</li>)}</ol><p>{frame.metadata.decompositionMethod}</p><p>{frame.metadata.weatherMethod}</p><button className="bv-button primary" onClick={() => explanation.current?.close()}>回到空气指纹</button></dialog>
  </section>;
}
