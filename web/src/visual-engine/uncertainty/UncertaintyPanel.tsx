import type { CSSProperties } from 'react';
import { Cloud, ShieldCheck } from 'lucide-react';
import { evaluateStressProfile } from '../../domain/robustness';
import EvidenceBadge from '../core/EvidenceBadge';
import { useVisualEngine } from '../core/VisualState';
import { buildStressEnvelope, fogStrength } from './UncertaintyFog';
import './uncertainty.css';

export default function UncertaintyPanel() {
  const {state, frame, store} = useVisualEngine();
  const envelope = buildStressEnvelope(frame.selected, state.stressPercent), strength = fogStrength(frame, state);
  const future = state.selectedFuture;
  const profile = future?.parentId ? evaluateStressProfile(future.evaluation.relativeLoad, future.parentEvaluation.relativeLoad, state.data.meta.source) : null;
  const enabled = state.uncertaintyMode === 'stress';
  return <section className="bv-uncertainty-panel" aria-label="未来压力雾" data-visual-time={frame.horizon} data-fog-strength={strength}>
    <header className="bv-uncertainty-heading"><span><Cloud size={15}/> FUTURE ENVELOPE</span><small>STRESS / NOT PROBABILITY</small></header>
    <h3>把没有把握，<br/>放在光线之中。</h3><p className="bv-uncertainty-intro">没有校准误差分布。这里表达你设定的压力幅度，让同一个未来接受更苛刻的比较。</p>
    <div className="bv-stress-specimen" style={{'--bv-fog-strength': strength} as CSSProperties}><div/><span>{enabled ? `±${state.stressPercent}%` : '已隐藏'}<small>用户压力情境</small></span></div>
    <EvidenceBadge kinds={['STRESS TEST']} compact/>
    <label className="bv-stress-control"><span>压力设定<strong>±{state.stressPercent}%</strong></span><input type="range" min="0" max="40" step="5" value={state.stressPercent} aria-label="视觉引擎压力设定" onChange={event => store.patch({stressPercent: Number(event.target.value)})}/><small><span>0%</span><span>40%</span></small></label>
    <label className="bv-fog-switch"><span>显示压力叠层<small>雾的幅度映射 C × e；不表示模型更不可靠</small></span><input type="checkbox" aria-label="显示引擎压力雾" checked={enabled} onChange={event => store.patch({uncertaintyMode: event.target.checked ? 'stress' : 'hidden'})}/></label>
    <dl className="bv-stress-envelope"><div><dt>下行情境</dt><dd>{envelope.lower.toFixed(1)}</dd></div><div><dt>原始数值</dt><dd>{envelope.value.toFixed(1)}</dd></div><div><dt>上行情境</dt><dd>{envelope.upper.toFixed(1)}</dd></div></dl><p className="bv-stress-unit">µg/m³ · 数值 × (1 ± e)，非预测区间</p>
    <details className="bv-robustness"><summary><ShieldCheck size={13}/> 行动未来的九种压力检查</summary>{profile ? <><h4>{profile.status === 'not_comparable' ? '无法比较相对改善' : `通过 ${profile.passedCount}/${profile.totalCount} 个情境`}</h4><div className="bv-stress-cases">{profile.checks.map(check => <div key={check.stressPercent} className={check.passed === true ? 'passed' : check.passed === null ? 'undefined' : 'failed'} aria-label={`正负${check.stressPercent}%：${check.passed === true ? '通过' : check.passed === null ? '无定义' : '未通过'}`}><i/><span>±{check.stressPercent}%</span></div>)}</div><p>同一候选负荷按 (1+e)、父节点负荷按 (1−e) 作对向扰动，至少保留 1% 改善。情境计数不表示机会或可靠概率。</p><p>{future?.label} · 相对自身父节点；拖时间不会重写已经保留的活动安排。</p></> : <p>{future ? '当前选择为对照锚点，不作为改善推荐。选择一个行动分支后，可以查看九种压力下的结果。' : '先打开一个行动未来，再比较它是否在九种压力情境下仍占优。站点浓度自身不等于方案稳健性。'}</p>}</details>
  </section>;
}
