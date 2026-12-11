import { useId, useState, type CSSProperties } from 'react';
import { Layers3, RotateCcw, Split } from 'lucide-react';
import { useVisualEngine } from '../core/VisualState';
import { VISUAL_MOTION } from '../core/AnimationController';
import EvidenceBadge from '../core/EvidenceBadge';
import { project } from './GlobalLocalMembrane';
import './global-local.css';

const signed = (value: number | null) => value === null ? '缺失' : `${value > 0 ? '+' : ''}${value.toFixed(1)}`;

export default function GlobalLocalPanel() {
  const {state, frame, store} = useVisualEngine(), [peeled, setPeeled] = useState(false);
  const gradientId = `bv-regional-membrane-${useId().replace(/:/g, '')}`;
  const projection = project(frame, state.globalLocalRatio), selected = projection.samples.find(sample => sample.stationId === state.selectedStation)!;
  const has = projection.available, reduced = state.reducedMotion || state.animationPaused;
  const peel = () => { setPeeled(value => !value); store.patch({globalLocalRatio: 0}); };
  return <section className={`bv-membrane-panel${peeled ? ' bv-membrane-peeled' : ''}${reduced ? ' bv-membrane-static' : ''}`} aria-label="全局局地空气膜" data-visual-time={frame.horizon} data-global-local-ratio={state.globalLocalRatio} data-peel-state={peeled ? 'separated' : 'combined'} style={{'--bv-peel-duration': `${VISUAL_MOTION.world}ms`, '--bv-peel-easing': VISUAL_MOTION.easing} as CSSProperties}>
    <header className="bv-membrane-heading"><span><Layers3 size={14}/> GLOBAL / LOCAL</span><small>ONE FIELD · TWO TERMS</small></header>
    <h3>剥开城市，<br/>看见共同与不同。</h3><p className="bv-membrane-intro">{has ? '共同背景与本站残差，在同一份数据里精确相加。拖动只改变观看方式，不改变空气。' : '当前数据没有完整有效的分解。保留原始浓度，背景与残差通道保持缺失。'}</p>
    <svg viewBox="0 0 280 178" className="bv-membrane-visual" role="img" aria-label={has ? peeled ? '共同背景与有符号残差分层展开，原始浓度等于二者之和' : '共同背景与有符号残差叠合' : '分解资料缺失，显示原始浓度'}><defs><linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#dce8ca"/><stop offset="1" stopColor="#92b184"/></linearGradient></defs><g className="bv-membrane-observed"><path d="M 37 71 C 55 44 104 40 136 49 C 172 28 213 49 238 73 L 199 112 C 168 128 123 118 86 119 Z" fill="#e9efdc" stroke="#aebf96" strokeWidth=".8"/><text x="140" y="89" textAnchor="middle">C · 原始浓度</text></g>{has && <><g className="bv-membrane-global"><path d="M 37 71 C 55 44 104 40 136 49 C 172 28 213 49 238 73 L 199 112 C 168 128 123 118 86 119 Z" fill={`url(#${gradientId})`} fillOpacity=".68" stroke="#a8bd91" strokeWidth=".8"/><text x="140" y="83" textAnchor="middle">G · 共同背景</text></g><g className="bv-membrane-residual"><path d="M 51 83 C 91 61 108 79 137 64 C 176 72 198 53 226 82 L 190 107 C 163 100 139 123 104 104 Z" fill={selected.residual !== null && selected.residual < 0 ? '#9fbcc1' : '#c4af87'} fillOpacity=".46" stroke={selected.residual !== null && selected.residual < 0 ? '#7e9fa5' : '#b19a71'} strokeWidth=".8"/><text x="140" y="94" textAnchor="middle">R · 有符号残差</text></g><path className="bv-membrane-connectors" d="M 70 32 L 70 138 M 205 38 L 205 131" fill="none" stroke="#becbb0" strokeDasharray="2 5" strokeWidth=".7"/></>}</svg>
    <div className="bv-membrane-equation"><span>C <strong>{selected.concentration.toFixed(1)}</strong></span><b>=</b><span>G <strong>{selected.global === null ? '缺失' : selected.global.toFixed(1)}</strong></span><b>+</b><span>R <strong className={selected.residual !== null && selected.residual < 0 ? 'negative' : 'positive'}>{signed(selected.residual)}</strong></span></div><p className="bv-membrane-unit">µg/m³ · 残差可为负，不代表负的空气浓度</p>
    <EvidenceBadge kinds={frame.metadata.sourceType === 'DEMO' ? projection.source === 'ILLUSTRATIVE' ? ['DEMO', 'ILLUSTRATIVE'] : ['DEMO'] : frame.metadata.sourceType === 'MODEL' ? ['MODEL FORECAST'] : ['REAL DATA']} compact/>
    <button className="bv-button bv-peel-button" type="button" aria-pressed={peeled} disabled={!has} onClick={peel}>{peeled ? <RotateCcw size={13}/> : <Split size={13}/>} {peeled ? 'COMBINE THE CITY · 合回城市' : 'PEEL THE CITY · 剥离城市'}</button>
    <label className="bv-membrane-control"><span>{projection.label}</span><input type="range" aria-label="全局局地投影" min="-1" max="1" step=".05" value={state.globalLocalRatio} disabled={!has} onChange={event => store.patch({globalLocalRatio: Number(event.target.value)})}/><small><span>GLOBAL</span><button type="button" onClick={() => store.patch({globalLocalRatio: 0})}>C · CENTER</button><span>LOCAL</span></small></label>
    <div className="bv-membrane-current"><span>当前{projection.isConcentration ? '浓度' : '编码值'}</span><strong>{selected.value === null ? '缺失' : signed(selected.value)}<small>µg/m³</small></strong></div>
    {state.globalLocalRatio > 0 && <div className="bv-residual-key"><span><i className="negative"/> {state.globalLocalRatio === 1 ? '低于背景 / 负残差' : '负的混合编码'}</span><span><i className="positive"/> {state.globalLocalRatio === 1 ? '高于背景 / 正残差' : '正的混合编码'}</span></div>}
    <details className="bv-membrane-method"><summary>查看分解与投影规则</summary><p>{projection.method}</p><p>{projection.boundary}</p><p>滑块左端只展示 G，中点精确保留 C，右端只展示有符号 R。中间状态是两者线性混合编码。</p></details>
  </section>;
}
