import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { ArrowLeft, ArrowUpRight, Clock3, Download, GitBranch, MapPin, Pin, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { ACTIVITY_OPTIONS, type ScenarioInput } from '../../data/types';
import { atHour, clockText, dateText } from '../../data/adapters';
import type { FutureBranch } from '../../domain/futures';
import { reassessFutureTreeStress } from '../../domain/futures';
import { download } from '../../features/export';
import { useVisualEngine } from '../core/VisualState';
import EvidenceBadge from '../core/EvidenceBadge';
import { VISUAL_MOTION } from '../core/AnimationController';
import { forkTheatre, makeTheatreLanes, mergeTheatreFork, scenarioFromBrowse, branchesMatchAnchor, exportTheatreEvidence, scenarioIdentity, currentForkBranchIds, type TheatreConstraints } from './FutureFork';
import { compareFuture, comparisonRows, futureFieldColor, type FutureComparison } from './FutureComparison';
import { worldLineShapes, worldLineTrunk, signedTimeShift } from './WorldLine';
import './future-theatre.css';

const visibilitySubscribers = new Set<() => void>();
const notifyVisibility = () => visibilitySubscribers.forEach(listener => listener());
function subscribeVisibility(listener: () => void) {
  if (typeof document === 'undefined') return () => {};
  if (!visibilitySubscribers.size) document.addEventListener('visibilitychange', notifyVisibility);
  visibilitySubscribers.add(listener);
  return () => { visibilitySubscribers.delete(listener); if (!visibilitySubscribers.size) document.removeEventListener('visibilitychange', notifyVisibility); };
}
const hiddenSnapshot = () => typeof document !== 'undefined' && document.hidden;
const zeroHidden = () => false;

function FutureWorld({ comparison, x, y, letter, selected, dimmed, onSelect }: { comparison: FutureComparison | null; x: number; y: number; letter: string; selected: boolean; dimmed: boolean; onSelect: () => void }) {
  const selectedStation = comparison?.frame.selected;
  const level = selectedStation ? Math.min(1, selectedStation.value / 180) : 0;
  const period = selectedStation ? 8 - Math.min(1, Math.abs(selectedStation.deltaPerHour) / 20) * 5 : 8;
  return <g transform={`translate(${x} ${y})`} className={`bf-mini-world ${selected ? 'selected' : ''} ${dimmed ? 'dimmed' : ''} ${comparison ? '' : 'missing'}`} style={{ '--bf-world-period': `${period}s` } as CSSProperties}
    role={comparison ? 'button' : undefined} tabIndex={comparison ? 0 : undefined} aria-pressed={comparison ? selected : undefined} aria-label={comparison ? `选择未来 ${letter} ${comparison.stationName}` : `未来 ${letter} 未提供可信分支`}
    onClick={() => { if (comparison) onSelect(); }} onKeyDown={event => { if (comparison && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onSelect(); } }}>
    <circle className="bf-world-halo" r="88"/>
    <circle className="bf-world-surface" r="77"/>
    {comparison && <g className="bf-world-cells">{comparison.fieldCells.map((cell, index) => <circle key={index} cx={cell.x} cy={cell.y} r={cell.radius} fill={cell.color} opacity={cell.opacity}/>)}</g>}
    <path className="bf-mini-river" d="M -33 -66 C 19 -41 -16 -17 4 12 C 27 34 -6 51 17 69"/>
    {comparison && <><circle className="bf-world-core" r={15 + level * 22} fill={futureFieldColor(selectedStation!.value)} opacity=".50"/><circle r={28 + level * 27} fill="none" stroke={futureFieldColor(selectedStation!.value)} strokeOpacity=".25"/></>}
    <circle className="bf-world-edge" r="77"/>
    <text y="-98" textAnchor="middle" className="bf-world-letter">FUTURE {letter}</text>
    <text y="104" textAnchor="middle" className="bf-world-clock">{comparison ? `${comparison.frame.selected.state} · +${comparison.startHour.toFixed(comparison.startHour % 1 ? 1 : 0)}h` : 'NO QUALIFIED BRANCH'}</text>
  </g>;
}

export default function FutureForkTheatre({ onOpenWorkbench }: { onOpenWorkbench?: () => void }) {
  const { state, frame, store } = useVisualEngine();
  const hidden = useSyncExternalStore(subscribeVisibility, hiddenSnapshot, zeroHidden);
  const [constraints, setConstraints] = useState<TheatreConstraints>({ maxDistanceKm: 5, maxShiftHours: 3, lock: 'none' });
  const [compare, setCompare] = useState(true), [controls, setControls] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const revision=state.futureForkSerial??0;
  const plan = state.selectedScenario;
  const site = state.data.stations.find(station => station.id === plan.stationId) ?? state.data.stations[0];
  const matches = branchesMatchAnchor(state);
  const branches = matches ? state.futureBranches : [];
  const batchIds = state.futureBatchIds?.length ? state.futureBatchIds : undefined;
  const lanes = useMemo(() => makeTheatreLanes(branches, batchIds), [branches, batchIds]);
  const comparisons = useMemo(() => lanes.map(lane => lane.branch ? compareFuture(state, lane.branch) : null), [state.data, state.demoChannels, state.stressPercent, state.selectedHorizon, state.sensing, lanes]);
  const activeComparisons = comparisons.filter((comparison): comparison is FutureComparison => comparison !== null);
  const selected = branches.find(branch => branch.id === state.selectedFuture?.id) ?? null;
  const pins = state.pinnedFutureIds ?? [];
  const roots = worldLineShapes();
  const paused = state.reducedMotion || state.animationPaused || hidden || state.page !== 'futures';
  const planKey = scenarioIdentity(plan);
  const lastPlanKey = useRef(planKey);
  useEffect(() => { if (lastPlanKey.current !== planKey) { lastPlanKey.current = planKey; setError(''); setNotice('现实锚点已调整。点击分叉，重新计算同一活动的未来。'); } }, [planKey]);
  useEffect(() => {
    const snapshot = store.getSnapshot();
    if (!snapshot.futureBranches.length || !branchesMatchAnchor(snapshot)) return;
    const next = reassessFutureTreeStress(snapshot.data, snapshot.futureBranches, snapshot.stressPercent);
    const chosen = next.find(branch => branch.id === snapshot.selectedFuture?.id) ?? null;
    store.patch({ futureBranches: next, selectedFuture: chosen });
  }, [state.data, state.stressPercent]);
  const updatePlan = (patch: Partial<ScenarioInput>) => {
    const next = { ...plan, ...patch };
    const station = state.data.stations.find(candidate => candidate.id === next.stationId);
    if (!station) { setError('场地不在当前数据中。'); return; }
    if (!station.supported_activities.includes(next.activityId)) {
      next.activityId = station.supported_activities[0];
      next.activityWeight = ACTIVITY_OPTIONS.find(activity => activity.id === next.activityId)!.defaultWeight;
    }
    if (scenarioIdentity(next) === scenarioIdentity(plan)) return;
    store.patch({ selectedScenario: next, futureBranches: [], selectedFuture: null, pinnedFutureIds: [],futureBatchIds:[] });
    setError(''); setNotice('锚点已更新；原分支与保留记录已清空。浏览时刻仍独立。');
  };
  const browseAnchor = () => {
    try {
      const next = scenarioFromBrowse(store.getSnapshot());
      store.patch({ selectedScenario: next, futureBranches: [], selectedFuture: null, pinnedFutureIds: [],futureBatchIds:[] });
      setError(''); setNotice('已把准确浏览时刻设为行动锚点。点击分叉开始比较。');
    } catch (failure) { setError((failure as Error).message); }
  };
  const fork = () => {
    try {
      const serial=store.nextForkId(),snapshot = store.getSnapshot(), result = forkTheatre(snapshot, constraints, serial), next = mergeTheatreFork(snapshot, result);
      store.patch({ futureBranches: next, futureBatchIds:currentForkBranchIds(result,next),selectedFuture: null, pinnedFutureIds: (snapshot.pinnedFutureIds ?? []).filter(id => next.some(branch => branch.id === id)) });
      setCompare(true); setError('');
      setNotice(`${result.counts.eligible} 个可行替代安排。${result.message}`);
    } catch (failure) { setError((failure as Error).message); }
  };
  const choose = (branch: FutureBranch) => { store.patch({ selectedFuture: branch }); setError(''); };
  const pin = (branch: FutureBranch) => {
    const current = store.getSnapshot().pinnedFutureIds ?? [];
    store.patch({ pinnedFutureIds: current.includes(branch.id) ? current.filter(id => id !== branch.id) : [...current, branch.id] });
  };
  const returnWorld = (branch: FutureBranch) => {
    const startHour = (Date.parse(branch.evaluation.input.startTime) - Date.parse(state.data.meta.forecast_start)) / 3_600_000;
    store.patch({ selectedFuture: branch, selectedStation: branch.evaluation.input.stationId, selectedTime: startHour, page: 'world', visualMode: 'breath' });
  };
  const startHour = (Date.parse(plan.startTime) - Date.parse(state.data.meta.forecast_start)) / 3_600_000;
  const availableTimes = Array.from({ length: 49 }, (_, index) => index / 2).filter(hour => hour + plan.durationMinutes / 60 <= 24);
  return <section className={`bf-theatre ${branches.length ? 'opened' : ''} ${paused ? 'motion-still' : ''}`} aria-label="平行未来剧场" data-fork-count={branches.length} data-pinned-futures={pins.join(',')} data-future-selection={selected?.id ?? ''} data-theatre-anchor={plan.startTime}
    style={{ '--bf-fork-duration': `${VISUAL_MOTION.fork}ms`, '--bf-ui-duration': `${VISUAL_MOTION.ui}ms` } as CSSProperties}>
    <header className="bf-theatre-heading"><div><span>ACTION FUTURES / ONE ATMOSPHERE</span><h2>同一空气序列，<em>三种行动安排。</em></h2><p>建立行动锚点，分叉比较地点与时间，再查看每个选择的证据。</p><p className="bf-heading-boundary">改变人的安排不会改变实际大气未来。</p></div><div className="bf-browse-anchor"><small>当前浏览 · 与行动计划独立</small><strong>{frame.selected.name} · {clockText(state.data, frame.timestamp)}</strong><button onClick={browseAnchor}>以浏览时刻建立行动锚点 <ArrowUpRight size={16}/></button><span>完整活动必须落入 +0…24h；不自动挪动时刻。</span></div></header>
    <div className="bf-anchor-bar"><div><span>01 / 行动锚点 · REALITY ANCHOR</span><strong>{site.name}</strong><small>{clockText(state.data, plan.startTime)}–{clockText(state.data, new Date(Date.parse(plan.startTime) + plan.durationMinutes * 60_000).toISOString())} · {plan.durationMinutes} 分钟 · {ACTIVITY_OPTIONS.find(activity => activity.id === plan.activityId)?.label}</small></div><button aria-expanded={controls} aria-controls="bf-plan-controls" onClick={() => setControls(!controls)}><SlidersHorizontal size={16}/>调整锚点与约束</button><button className="bf-fork-button" onClick={fork}><GitBranch size={18}/><span>分叉未来<small>FORK THE FUTURE</small></span></button></div>
    {controls && <section id="bf-plan-controls" className="bf-controls" aria-label="未来分叉锚点与约束"><p>修改行动锚点会清空分支与 PIN；调整搜索约束不会改变已保留的安排。活动权重为自定义比较规则。</p><div className="bf-plan-fields"><label>行动场地<select aria-label="剧场行动场地" value={plan.stationId} onChange={event => updatePlan({ stationId: event.target.value })}>{state.data.stations.map(station => <option key={station.id} value={station.id}>{station.name}</option>)}</select></label><label>准确开始时刻<select aria-label="剧场行动时刻" value={startHour} onChange={event => updatePlan({ startTime: atHour(state.data, Number(event.target.value)) })}>{availableTimes.map(hour => <option key={hour} value={hour}>{dateText(state.data, atHour(state.data, hour)).slice(5)} {clockText(state.data, atHour(state.data, hour))}</option>)}{!availableTimes.includes(startHour) && <option value={startHour}>{clockText(state.data, plan.startTime)} · 当前锚点</option>}</select></label><label>活动<select aria-label="剧场活动类型" value={plan.activityId} onChange={event => { const activity = ACTIVITY_OPTIONS.find(option => option.id === event.target.value)!; updatePlan({ activityId: activity.id, activityWeight: activity.defaultWeight }); }}>{ACTIVITY_OPTIONS.filter(activity => site.supported_activities.includes(activity.id)).map(activity => <option key={activity.id} value={activity.id}>{activity.label}</option>)}</select></label><label>完整时长<select aria-label="剧场活动时长" value={plan.durationMinutes} onChange={event => updatePlan({ durationMinutes: Number(event.target.value) as ScenarioInput['durationMinutes'] })}>{[30, 60, 120].map(duration => <option key={duration} value={duration}>{duration} 分钟</option>)}</select></label></div><div className="bf-search-fields"><label><span>直线搜索半径 <strong>{constraints.maxDistanceKm} km</strong></span><input aria-label="剧场搜索半径" type="range" min="0" max="30" step=".5" value={constraints.maxDistanceKm} disabled={constraints.lock === 'place'} onChange={event => setConstraints({ ...constraints, maxDistanceKm: Number(event.target.value) })}/></label><label><span>允许时间位移 <strong>±{constraints.maxShiftHours} h</strong></span><input aria-label="剧场时间位移" type="range" min="0" max="6" step=".5" value={constraints.maxShiftHours} disabled={constraints.lock === 'time'} onChange={event => setConstraints({ ...constraints, maxShiftHours: Number(event.target.value) })}/></label><label><span>共享压力情境 <strong>±{state.stressPercent}%</strong></span><input aria-label="剧场压力情境" type="range" min="0" max="40" step="5" value={state.stressPercent} onChange={event => store.patch({ stressPercent: Number(event.target.value) })}/></label><label><span>保留维度</span><select aria-label="剧场锁定维度" value={constraints.lock} onChange={event => setConstraints({ ...constraints, lock: event.target.value as TheatreConstraints['lock'] })}><option value="none">时间 / 地点均可比较</option><option value="place">固定地点，只比较时间</option><option value="time">固定时刻，只比较地点</option></select></label></div><small>搜索只接纳完整落入当地 08:00–19:00、支持同类活动、晚于决策时钟的安排；半小时网格与精确原始时刻沿用既有引擎。</small></section>}
    {error && <p className="bf-error" role="alert">{error}</p>}{notice && <p className="bf-notice" role="status">{notice}</p>}
    <div className="bf-world-stage" key={revision}><div className="bf-stage-top"><span>{branches.length ? 'ONE REALITY → THREE ACTION WORLDS' : 'READY TO OPEN A FUTURE'}</span><div><button aria-pressed={compare} className={compare ? 'active' : ''} onClick={() => setCompare(true)}>并列比较</button><button aria-pressed={!compare} className={!compare ? 'active' : ''} onClick={() => setCompare(false)}>聚焦一个未来</button></div></div><svg className="bf-world-lines" viewBox="0 0 1000 405" role="group" aria-label="同一现实锚点向原计划、改变时间、改变地点展开的三条世界线"><path className="bf-trunk" d={worldLineTrunk()} pathLength="1"/><circle className="bf-origin" cx="500" cy="41" r="14"/><circle cx="500" cy="41" r="4" fill="#7d9d65"/><text x="500" y="17" textAnchor="middle" className="bf-origin-label">{clockText(state.data, plan.startTime)} / REALITY</text><circle className="bf-fork-point" cx="500" cy="118" r="4"/>{roots.map((root, index) => <g key={root.key} className={`bf-future-line ${!compare && selected && selected.id !== lanes[index].branch?.id ? 'dimmed' : ''}`} style={{ '--bf-branch-index': index } as CSSProperties}><path className="bf-branch-path" d={root.path} pathLength="1"/><FutureWorld x={root.x} y={root.y} letter={root.key} comparison={comparisons[index]} selected={!!(selected && selected.id === lanes[index].branch?.id)} dimmed={!!(!compare && selected && selected.id !== lanes[index].branch?.id)} onSelect={() => { if (lanes[index].branch) choose(lanes[index].branch!); }}/></g>)}</svg>
      <div className="bf-lanes">{lanes.map((lane, index) => { const branch = lane.branch, comparison = comparisons[index], dimmed = !!(!compare && selected && selected.id !== branch?.id); return <article key={lane.key} className={`bf-lane ${selected?.id === branch?.id && branch ? 'selected' : ''} ${dimmed ? 'dimmed' : ''} ${branch ? '' : 'missing'}`} data-future-lane={lane.key} data-action-start={branch?.evaluation.input.startTime ?? ''} data-action-site={branch?.evaluation.input.stationId ?? ''}>
        <header><span>{lane.key}</span><button disabled={!branch} aria-pressed={branch ? selected?.id === branch.id : undefined} onClick={() => { if (branch) choose(branch); }}><small>{lane.label}</small><strong>{comparison?.stationName ?? '等待可行安排'}</strong></button>{branch && <button className="bf-pin" aria-label={`${pins.includes(branch.id) ? '取消保留' : '保留'}未来 ${lane.key}`} aria-pressed={pins.includes(branch.id)} onClick={() => pin(branch)}><Pin size={17}/></button>}</header>
        {branch && comparison ? <><p className="bf-lane-time"><Clock3 size={12}/>{clockText(state.data, branch.evaluation.input.startTime)}–{clockText(state.data, branch.evaluation.endTime)}<span>{comparison.frame.selected.stateLabel}</span></p><div className="bf-lane-load"><strong>{branch.evaluation.relativeLoad.toFixed(2)}</strong><span>相对活动负荷<small>完整时段积分 × 权重</small></span></div><div className="bf-lane-cost"><span><MapPin size={11}/>{branch.metrics.rootDistanceKm.toFixed(2)} km</span><span><Clock3 size={11}/>{signedTimeShift(branch.metrics.rootShiftHours)}</span><span>{comparison.stress ? `${comparison.stress.passedCount}/9 情境通过` : '对照 · 不推荐改善'}</span></div><p className={`bf-lane-robust ${branch.parentId ? branch.robustStatus : 'reference'}`}>{branch.parentId ? branch.robustStatus === 'passed' ? `±${state.stressPercent}% 下仍至少改善 1%` : `±${state.stressPercent}% 下优势不足` : '原计划不作改善推荐'}</p><div className="bf-lane-actions"><button onClick={() => choose(branch)}>查看依据</button><button onClick={() => returnWorld(branch)}>进入此未来 <ArrowUpRight size={12}/></button></div></> : <p className="bf-empty-lane">{lane.missingReason}</p>}</article>; })}</div>
      <div className="bf-stage-caption"><Sparkles size={13}/><span>抽象空气世界 / 节点投影：浓度来自各分支准确开始时刻的同一 canonical 序列，圆场使用距离加权编码；曲线是示意分隔，非真实地图、水系或独立气象世界。</span></div>
    </div>
    {branches.length > 0 && <section className="bf-comparison-section"><header><div><span>COMPARE ON THE SAME SCALE</span><h3>看清每一次取舍。</h3></div><button className="bf-export" onClick={() => download(new Blob([JSON.stringify(exportTheatreEvidence(store.getSnapshot(), activeComparisons.map(comparison => comparison.branch.id)), null, 2)], { type: 'application/json' }), 'EcoBreath_BreathViz_平行未来证据.json')}><Download size={13}/>导出分叉证据</button></header><div className="bf-table-scroll"><table><caption>相同活动、时长、权重；相对负荷不是医学风险。改变安排不改变环境浓度。</caption><thead><tr><th>同一口径</th>{activeComparisons.map(comparison => <th key={comparison.branch.id}>{comparison.branch.label}<small>{clockText(state.data, comparison.branch.evaluation.input.startTime)} · {comparison.stationName}</small></th>)}</tr></thead><tbody>{comparisonRows(activeComparisons).map(row => <tr key={row.label}><th>{row.label}<small>{row.unit}</small></th>{row.values.map((value, index) => <td key={index}>{value}</td>)}</tr>)}</tbody></table></div></section>}
    {selected && <section className="bf-evidence-detail" aria-label="所选未来的证据"><header><div><span>WHY THIS WORLD IS DIFFERENT</span><h3>{selected.label} · 证据仍与父节点相连。</h3></div><button aria-label="收起所选未来证据" onClick={() => store.patch({ selectedFuture: null })}><X size={16}/></button></header><div><p>{selected.selectionReason}</p><dl><div><dt>父节点</dt><dd>{selected.parentId ? selected.parentId : '现实锚点 / 对照'}</dd></div><div><dt>改变的安排</dt><dd>{selected.assumptionDelta.station ? '地点已调整' : '地点保留'} · {selected.assumptionDelta.startTime ? signedTimeShift(selected.assumptionDelta.startTime.shiftHours) : '开始时刻保留'}</dd></div><div><dt>生成 / 当前压力</dt><dd>±{selected.generationStressPercent}% / ±{selected.stressPercent}%</dd></div><div><dt>来源 / 数据状态</dt><dd>{selected.sourceKind} / {selected.dataStatus}</dd></div></dl></div><details><summary>查看完整方法与边界</summary>{selected.methods.map((method, index) => <p key={index}>{method}</p>)}</details><div className="bf-evidence-actions"><button onClick={() => pin(selected)}><Pin size={13}/>{pins.includes(selected.id) ? '取消 PIN' : 'PIN 这个未来'}</button><button onClick={() => returnWorld(selected)}>回到此未来的城市 <ArrowUpRight size={13}/></button>{onOpenWorkbench && <button onClick={onOpenWorkbench}>调整活动计划 <ArrowUpRight size={13}/></button>}</div></section>}
    {pins.length > 0 && <section className="bf-pinned" aria-label="保留的行动未来"><header><Pin size={13}/><h3>保留的未来，随浏览一起留下。</h3><small>{pins.length} PIN</small></header><div>{state.futureBranches.filter(branch => pins.includes(branch.id)).map(branch => <button key={branch.id} className={selected?.id === branch.id ? 'active' : ''} onClick={() => choose(branch)}><span>{state.data.stations.find(station => station.id === branch.evaluation.input.stationId)?.name}<small>{branch.label} · {clockText(state.data, branch.evaluation.input.startTime)}</small></span><strong>{branch.evaluation.relativeLoad.toFixed(2)}</strong></button>)}</div></section>}
    <footer className="bf-theatre-boundary"><EvidenceBadge kinds={[state.data.meta.source_kind === 'DEMO' ? 'DEMO' : state.data.meta.source_kind === 'MODEL' ? 'MODEL FORECAST' : 'REAL DATA', 'INTERPOLATED', 'STRESS TEST', 'VISUAL METAPHOR']}/><p>Action Futures 比较人的时间 / 地点安排，不是改变大气的情景预测。距离为直线；九种扰动是有限情境计数，不是概率。PIN 不改预测，浏览时轴不清空分支。</p><button onClick={() => store.patch({ page: 'world' })}><ArrowLeft size={13}/>返回正在浏览的城市</button></footer>
  </section>;
}
