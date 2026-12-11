import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Check, Download, MapPin, Pin } from 'lucide-react';
import { atHour, clockText, dateText } from '../../data/adapters';
import { ACTIVITY_OPTIONS, type ScenarioInput } from '../../data/types';
import type { FutureBranch } from '../../domain/futures';
import { download } from '../../features/export';
import { useVisualEngine } from '../core/VisualState';
import EvidenceBadge from '../core/EvidenceBadge';
import { branchesMatchAnchor, makeTheatreLanes, scenarioFromBrowse, scenarioIdentity, type TheatreConstraints } from '../futures/FutureFork';
import { plannerCsv, plannerDraftAtSite, plannerStartHours, plannerSummary, preparePlannerComparison } from './PlannerModel';
import './practical-planner.css';

const laneTitles = { A: '原方案', B: '调整时间', C: '调整地点' } as const;
const signed = (value: number, suffix = '') => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}${suffix}`;

export default function PracticalPlanner() {
  const { state, frame, store } = useVisualEngine();
  const [draft, setDraft] = useState<ScenarioInput>(() => ({ ...state.selectedScenario }));
  const [constraints, setConstraints] = useState<TheatreConstraints>({ maxDistanceKm: 5, maxShiftHours: 3, lock: 'none' });
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const planKey = scenarioIdentity(state.selectedScenario);
  useEffect(() => { setDraft({ ...state.selectedScenario }); setError(''); }, [planKey, state.data]);
  const dirty = scenarioIdentity(draft) !== planKey;
  const station = state.data.stations.find(site => site.id === draft.stationId) ?? state.data.stations[0];
  const startHour = (Date.parse(draft.startTime) - Date.parse(state.data.meta.forecast_start)) / 3_600_000;
  const hours = useMemo(() => plannerStartHours(state.data, draft.durationMinutes, draft.startTime), [state.data, draft.durationMinutes, draft.startTime]);
  const validCoverage = Number.isFinite(startHour) && startHour >= 0 && Date.parse(draft.startTime) + draft.durationMinutes * 60_000 <= Date.parse(state.data.meta.forecast_end);
  const hasPlan = branchesMatchAnchor(state);
  const lanes = hasPlan ? makeTheatreLanes(state.futureBranches, state.futureBatchIds) : [];
  const baseline = lanes.find(lane => lane.key === 'A')?.branch;
  const selected = hasPlan ? state.futureBranches.find(branch => branch.id === state.selectedFuture?.id) : null;
  const pins = state.pinnedFutureIds ?? [];
  const retained = hasPlan ? state.futureBranches.filter(branch => pins.includes(branch.id)) : [];
  const source = state.data.meta.source_kind === 'DEMO' ? 'DEMO' : state.data.meta.source_kind === 'MODEL' ? 'MODEL FORECAST' : 'REAL DATA';

  const establishPlan = () => {
    try {
      const prepared = preparePlannerComparison(store.getSnapshot(), draft, constraints);
      store.patch(prepared.patch);
      setError(''); setNotice(`已建立计划；在 ${prepared.result.counts.eligible} 个可行替代安排中比较。${prepared.result.recommendation === 'available' ? '下表显示原方案、只调时间和只调地点的结果。' : prepared.result.message}`);
    } catch (failure) { setError((failure as Error).message); setNotice(''); }
  };
  const useBrowse = () => {
    try { setDraft(scenarioFromBrowse(store.getSnapshot())); setError(''); setNotice('已填入当前浏览地点与时刻；点击“建立计划并比较”才会应用。'); }
    catch (failure) { setError((failure as Error).message); }
  };
  const pin = (branch: FutureBranch) => {
    const current = store.getSnapshot().pinnedFutureIds ?? [];
    store.patch({ pinnedFutureIds: current.includes(branch.id) ? current.filter(id => id !== branch.id) : [...current, branch.id] });
  };
  const viewOnMap = (branch: FutureBranch) => store.patch({ page: 'world', visualMode: 'breath', selectedFuture: branch,
    selectedStation: branch.evaluation.input.stationId,
    selectedTime: (Date.parse(branch.evaluation.input.startTime) - Date.parse(state.data.meta.forecast_start)) / 3_600_000 });
  const save = (format: 'json' | 'csv') => {
    try {
      const snapshot = store.getSnapshot();
      if (!branchesMatchAnchor(snapshot)) throw new Error('请先建立计划，再保存本次比较。');
      download(new Blob([format === 'json' ? JSON.stringify(plannerSummary(snapshot), null, 2) : plannerCsv(snapshot)], { type: format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8' }), `EcoBreath_活动安排摘要.${format}`);
      setNotice(`已保存 ${format.toUpperCase()} 活动摘要，包含数据来源、方案和计算边界。`); setError('');
    } catch (failure) { setError((failure as Error).message); }
  };
  const timeLabel = (start: string, end?: string) => `${dateText(state.data, start).slice(5)} ${clockText(state.data, start)}${end ? `–${clockText(state.data, end)}` : ''}`;

  return <section className="pp-planner" aria-label="户外活动规划" data-plan-dirty={dirty} data-established-plan={hasPlan}>
    <header className="pp-heading"><div><h2>设置一次户外活动</h2><p>选择地点、开始时间和活动类型，比较原安排与可行替代方案的完整时段负荷。</p></div><EvidenceBadge kinds={[source, 'INTERPOLATED']}/></header>
    <div className="pp-layout">
      <form className="pp-form" aria-label="活动计划设置" onSubmit={event => { event.preventDefault(); establishPlan(); }}>
        <h3>安排一场活动</h3>
        <label>活动地点<select aria-label="活动计划地点" value={draft.stationId} onChange={event => { try { const next = plannerDraftAtSite(state.data, draft, event.target.value); setDraft(next); setError(''); if (next.activityId !== draft.activityId) setNotice('新地点支持的活动不同，已切换为该地点声明支持的活动。'); } catch (failure) { setError((failure as Error).message); } }}>{state.data.stations.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label>
        <div className="pp-field-pair"><label>活动类型<select aria-label="活动计划类型" value={draft.activityId} onChange={event => { const activity = ACTIVITY_OPTIONS.find(option => option.id === event.target.value)!; setDraft({ ...draft, activityId: activity.id, activityWeight: activity.defaultWeight }); }}>{ACTIVITY_OPTIONS.filter(activity => station.supported_activities.includes(activity.id)).map(activity => <option key={activity.id} value={activity.id}>{activity.label}</option>)}</select></label><label>活动时长<select aria-label="活动计划时长" value={draft.durationMinutes} onChange={event => setDraft({ ...draft, durationMinutes: Number(event.target.value) as ScenarioInput['durationMinutes'] })}>{[30, 60, 120].map(duration => <option key={duration} value={duration}>{duration} 分钟</option>)}</select></label></div>
        <label>开始时间<select aria-label="活动计划开始时间" value={startHour} onChange={event => setDraft({ ...draft, startTime: atHour(state.data, Number(event.target.value)) })}>{hours.map(hour => <option key={hour} value={hour}>{timeLabel(atHour(state.data, hour))}</option>)}{!hours.includes(startHour) && <option value={startHour}>{timeLabel(draft.startTime)} · 时长超出覆盖</option>}</select></label>
        <p className="pp-coverage">可用预测：{timeLabel(state.data.meta.forecast_start)} 至 {timeLabel(state.data.meta.forecast_end)}。时间采用数据声明的时区。</p>
        {!validCoverage && <p className="pp-error" role="alert">活动结束超出数据覆盖，请提前开始时间或缩短时长。</p>}
        <details className="pp-constraints"><summary>调整比较范围</summary><label><span>地点直线半径 <strong>{constraints.maxDistanceKm} km</strong></span><input type="range" aria-label="活动比较直线半径" min="0" max="30" step=".5" value={constraints.maxDistanceKm} onChange={event => setConstraints({ ...constraints, maxDistanceKm: Number(event.target.value) })}/></label><label><span>时间前后调整 <strong>±{constraints.maxShiftHours} h</strong></span><input type="range" aria-label="活动比较时间调整" min="0" max="6" step=".5" value={constraints.maxShiftHours} onChange={event => setConstraints({ ...constraints, maxShiftHours: Number(event.target.value) })}/></label><p>替代时段限于当地 08:00–19:00。距离是直线估算，不含路线和途中负荷。</p></details>
        <button className="bv-button primary pp-submit" type="submit" disabled={!validCoverage}>{dirty && hasPlan ? '更新计划并重新比较' : '建立计划并比较'}</button>
        {dirty && pins.length > 0 && <p className="pp-coverage">更新计划会替换当前比较及已保留方案，需要留存时请先导出。</p>}
        <button className="pp-use-browse" type="button" onClick={useBrowse}>填入当前浏览地点与时间</button>
        <p className="pp-independent">正在浏览：{frame.selected.name} · {clockText(state.data, frame.timestamp)}。浏览与活动计划独立，填写后需主动建立。</p>
      </form>
      <div className="pp-results">
        {error && <p className="pp-error" role="alert">{error}</p>}
        {notice && <p className="pp-notice" role="status">{notice}</p>}
        {hasPlan && baseline ? <>
          <div className="pp-results-heading"><div><h3>三种安排，同一口径</h3><p>{ACTIVITY_OPTIONS.find(activity => activity.id === state.selectedScenario.activityId)?.label} · {state.selectedScenario.durationMinutes} 分钟 · 活动权重 {state.selectedScenario.activityWeight}</p></div><div className="pp-export"><button type="button" onClick={() => save('json')}><Download size={15}/>保存 JSON</button><button type="button" onClick={() => save('csv')}>CSV</button></div></div>
          {dirty && <p className="pp-draft-note">表格仍是已建立计划的结果。左侧改动尚未应用，请重新比较。</p>}
          <div className="pp-table-scroll" tabIndex={0} aria-label="活动安排对比表，可横向滚动"><table className="pp-comparison"><caption>相对活动负荷 = 完整时段 PM2.5 积分 × 活动权重，单位 µg·h/m³ × 权重。仅用于同类安排比较。</caption><thead><tr><th scope="col">安排</th><th scope="col">地点与时段</th><th scope="col">相对活动负荷</th><th scope="col">较原方案</th><th scope="col">操作</th></tr></thead><tbody>{lanes.map(lane => { const branch = lane.branch; return branch ? <tr key={lane.key} className={selected?.id === branch.id ? 'is-selected' : ''} data-plan-option={lane.key}><th scope="row">{laneTitles[lane.key]}<small>{branch.parentId ? branch.robustStatus === 'passed' ? `±${state.stressPercent}% 压力下优势仍在` : `±${state.stressPercent}% 压力下优势不足` : '对照安排'}</small></th><td><strong>{state.data.stations.find(site => site.id === branch.evaluation.input.stationId)?.name}</strong><span>{timeLabel(branch.evaluation.input.startTime, branch.evaluation.endTime)}</span><small>{branch.kind === 'place' ? `直线 ${branch.metrics.rootDistanceKm.toFixed(2)} km` : branch.kind === 'time' ? `开始时间 ${signed(branch.metrics.rootShiftHours, ' h')}` : '保持原地点与时间'}</small></td><td><strong className="pp-load">{branch.evaluation.relativeLoad.toFixed(2)}</strong><small>均值 {branch.evaluation.meanPm25.toFixed(1)} µg/m³</small></td><td><strong>{branch.parentId ? signed(branch.evaluation.relativeLoad - baseline.evaluation.relativeLoad) : '—'}</strong><small>{branch.parentId && branch.metrics.rootReductionPercent !== null ? `降低 ${branch.metrics.rootReductionPercent.toFixed(1)}%` : '比较基准'}</small></td><td><div className="pp-row-actions"><button type="button" className="pp-choice" aria-pressed={selected?.id === branch.id} onClick={() => store.patch({ selectedFuture: branch })}>{selected?.id === branch.id ? <><Check size={14}/>已选择</> : '选择此方案'}</button><button type="button" className="pp-pin" aria-label={`${pins.includes(branch.id) ? '取消保留' : '保留'}${laneTitles[lane.key]}`} aria-pressed={pins.includes(branch.id)} onClick={() => pin(branch)}><Pin size={15}/></button></div></td></tr> : <tr key={lane.key} className="pp-unavailable"><th scope="row">{laneTitles[lane.key]}</th><td colSpan={4}>{lane.key === 'B' ? '当前时间范围内没有至少降低 1% 的可行方案。' : '当前地点范围内没有至少降低 1% 的可行方案。'}可调整比较范围后再试，不补造结果。</td></tr>; })}</tbody></table></div>
          {selected && <section className="pp-selected" aria-label="所选活动方案"><div><h4>已选：{state.data.stations.find(site => site.id === selected.evaluation.input.stationId)?.name}</h4><p>{timeLabel(selected.evaluation.input.startTime, selected.evaluation.endTime)} · {selected.evaluation.input.durationMinutes} 分钟</p><p>{selected.parentId ? selected.robustStatus === 'passed' ? '当前偏差压力下仍保留至少 1% 的比较优势，执行前请核对真实预报和场地条件。' : '当前压力情境下优势不足，建议保留多个安排并核对正式数据。' : '你选择了原方案。它是比较基准，不构成改善建议。'}</p></div><button className="bv-button" type="button" onClick={() => viewOnMap(selected)}><MapPin size={15}/>在呼吸世界查看<ArrowUpRight size={14}/></button></section>}
          <details className="pp-method"><summary>计算方式与压力检查</summary><p>每个方案使用相同活动、时长和权重，对完整时段做梯形积分。活动权重 {state.selectedScenario.activityWeight} 是示例比较参数，不是个人呼吸量。均值来自同一时段的积分除以时长。</p><label>人为偏差压力：±{state.stressPercent}%<input type="range" aria-label="活动比较偏差压力" min="0" max="40" step="5" value={state.stressPercent} onChange={event => store.patch({ stressPercent: Number(event.target.value) })}/></label><p>压力检查改变“优势是否保留”的判断，不改变预测浓度或活动负荷，不表示统计置信度或概率。</p></details>
          {retained.length > 0 && <section className="pp-retained" aria-label="已保留的活动方案"><h4><Pin size={14}/>已保留 {retained.length} 个安排</h4><div>{retained.map(branch => <button type="button" key={branch.id} onClick={() => store.patch({ selectedFuture: branch })} aria-pressed={selected?.id === branch.id}><strong>{state.data.stations.find(site => site.id === branch.evaluation.input.stationId)?.name}</strong><span>{timeLabel(branch.evaluation.input.startTime, branch.evaluation.endTime)} · {branch.evaluation.relativeLoad.toFixed(2)}</span></button>)}</div></section>}
        </> : <div className="pp-empty"><h3>从一场具体活动开始</h3><p>例如：在所选地点跑步 60 分钟。点击建立计划后，会计算完整时段负荷，并查找可行的时间与地点替代安排。</p><ul><li>原方案：保留活动地点与开始时间。</li><li>调整时间：保留地点，比较前后时段。</li><li>调整地点：保留开始时间，比较附近地点。</li></ul><p>未达到至少 1% 的降低，或没有符合约束的安排时，会直接显示缺少替代方案。</p></div>}
      </div>
    </div>
    <footer className="pp-boundary"><p>本页按 PM2.5 比较完整活动时段的相对负荷；活动权重为比较参数，不代表个人实际吸入量。地点开放情况、出行路线与现场条件需另行核对。数据来源与模拟方式可在顶栏查看。</p></footer>
  </section>;
}
