import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, Eye, Layers3, Radar, RotateCcw, Sparkles, Undo2 } from 'lucide-react';
import { activeSensingSites, resetSensingExperiment, undoSensor, type SensorBudget } from '../../domain/sensing';
import { download } from '../../features/export';
import { useVisualEngine } from '../core/VisualState';
import EvidenceBadge from '../core/EvidenceBadge';
import { rank, deploy, applyBatch, replayAt, scoutRecord, summarize, withBudget } from './AirScoutEngine';
import { knowledgeComparison } from './KnowledgeFog';
import { SCOUT_CONFIG, SCOUT_METRICS, type ScoutConfig, type ScoutMetric } from './SCOUT_CONFIG';
import SensorConstellation from './SensorConstellation';
import './sensing.css';

const metricIds = Object.keys(SCOUT_METRICS) as ScoutMetric[];
const format = (value: number | null, digits = 1) => value === null ? '缺资料' : value.toFixed(digits);

export default function SenseLab({compact = false}: {compact?: boolean}) {
  const {state, frame, store} = useVisualEngine(), experiment = state.sensing;
  const config = useMemo<ScoutConfig>(() => ({weights: state.sensingWeights ?? SCOUT_CONFIG.weights}), [state.sensingWeights]);
  const [inspectedId, setInspectedId] = useState<string | null>(null), [showFog, setShowFog] = useState(true), [showCoverage, setShowCoverage] = useState(true);
  const [comparisonMode, setComparisonMode] = useState<'before' | 'after'>('after'), [notice, setNotice] = useState('');
  const [replayHistory, setReplayHistory] = useState<string[] | null>(null);
  const savedReplay = useRef<{data: typeof state.data; ids: string[]} | null>(null);
  useEffect(() => {setInspectedId(null); setReplayHistory(null); savedReplay.current = null; setNotice('');}, [state.data]);
  useEffect(() => () => {
    const saved = savedReplay.current, current = store.getSnapshot();
    if (saved && current.data === saved.data && current.sensing) {
      const ids = saved.ids.slice(0, current.sensing.budget);
      store.patch({sensing: replayAt(current.sensing, ids, ids.length)});
    }
    savedReplay.current = null;
  }, [store]);
  const ranked = useMemo(() => experiment ? rank(frame, experiment, config) : [], [frame, experiment, config]);
  const knowledge = useMemo(() => experiment ? knowledgeComparison(experiment) : null, [experiment]);
  const metrics = useMemo(() => experiment ? summarize(experiment) : null, [experiment]);
  const next = ranked.find(candidate => candidate.score !== null), inspected = ranked.find(candidate => candidate.id === inspectedId) ?? next;
  if (!experiment || !metrics || !knowledge) return <section className="bv-sense-empty"><Radar size={26}/><h3>当前没有候选网络。</h3><p>需要明确的节点角色与可部署位置；不会根据图像生成虚假感知节点。</p></section>;
  const replaying = replayHistory !== null, completed = experiment.deployedIds.length >= experiment.budget;
  const initial = resetSensingExperiment(experiment), shown = comparisonMode === 'before' ? initial : experiment;
  const active = activeSensingSites(experiment), initialId = new Set(experiment.seedIds);
  const updateWeights = (metric: ScoutMetric, value: number) => {
    const weights = {...config.weights, [metric]: value};
    if (metricIds.every(key => weights[key] === 0)) {setNotice('至少保留一个大于零的权重；没有评分依据时不自动推荐。'); return;}
    store.patch({sensingWeights: weights}); setNotice('权重已更新，候选排序按同一帧重新计算。');
  };
  const selectNext = () => {if (!next) return; setInspectedId(next.id); store.setStation(next.id); setComparisonMode('after'); setNotice(`下一候选：${next.name}。查看公开评分后，可以模拟选择这个位置。`);};
  const choose = (id: string) => {try {store.patch({sensing: deploy(experiment, id)}); setInspectedId(null); setComparisonMode('after'); setNotice('已加入模拟网络。预测、设备 installed 状态和真实观测均未改变。');} catch (error) {setNotice((error as Error).message);}};
  const batch = () => {store.patch({sensing: applyBatch(frame, experiment, config)}); setInspectedId(null); setComparisonMode('after'); setNotice(`已按当前公开评分逐步选择，预算 ${experiment.budget} 个；每一步都重新计算距离与新增网格覆盖。`);};
  const startReplay = () => {if (!experiment.deployedIds.length) return; savedReplay.current = {data: state.data, ids: [...experiment.deployedIds]}; setReplayHistory([...experiment.deployedIds]); store.patch({sensing: replayAt(experiment, experiment.deployedIds, 0)}); setComparisonMode('after'); setNotice('逐步回看模拟选择。前后雾量只表达空间距离代理。');};
  const finishReplay = () => {if (!replayHistory) return; store.patch({sensing: replayAt(experiment, replayHistory, replayHistory.length)}); savedReplay.current = null; setReplayHistory(null); setNotice('已返回本轮完整模拟网络。');};
  const reset = () => {store.patch({sensing: resetSensingExperiment(experiment)}); savedReplay.current = null; setReplayHistory(null); setInspectedId(null); setComparisonMode('after'); setNotice('已恢复模拟起始网络。');};
  const exportRecord = () => download(new Blob([JSON.stringify(scoutRecord(frame, experiment, config), null, 2)], {type: 'application/json'}), 'EcoBreath_BreathViz_AirScout_模拟依据.json');
  return <section className={`bv-sense-lab${compact ? ' compact' : ''}`} aria-label="Sensor Placement Lab" data-visual-time={frame.horizon} data-budget={experiment.budget} data-deployed-count={experiment.deployedIds.length} data-source="SIMULATED">
    <header className="bv-sense-heading"><div><span><Radar size={14}/> AIRSCOUT / SENSOR CONSTELLATION</span><h2>下一次感知，<br/>让未知少一点。</h2><p>从距离空缺、逐时变化、压力未知代理与网格覆盖增益中，公开讨论下一个候选位置。</p></div><EvidenceBadge kinds={['SIMULATED', ...(frame.metadata.isMock ? ['DEMO' as const] : []), 'STRESS TEST']} compact/></header>
    <div className="bv-sense-toolbar"><div className="bv-sense-budget"><span>模拟新增预算</span>{([1, 3, 5] as SensorBudget[]).map(budget => <button type="button" key={budget} aria-pressed={experiment.budget === budget} disabled={replaying} onClick={() => {store.patch({sensing: withBudget(experiment, budget)}); setInspectedId(null); setNotice('预算已调整；超出预算的末尾模拟选择已撤回。');}}>+{budget}</button>)}</div><div className="bv-sense-view"><button type="button" aria-pressed={comparisonMode === 'before'} onClick={() => setComparisonMode('before')}>BEFORE</button><button type="button" aria-pressed={comparisonMode === 'after'} onClick={() => setComparisonMode('after')}>AFTER</button></div></div>
    <div className="bv-sense-layout"><div className="bv-sense-world"><div className="bv-sense-map-caption"><span>{comparisonMode === 'before' ? '起始模拟网络' : replaying ? `模拟回放 · 第 ${experiment.deployedIds.length}/${replayHistory.length} 步` : '当前模拟网络'}</span><div><button type="button" aria-pressed={showFog} aria-label="显示知识距离雾" onClick={() => setShowFog(!showFog)}><Eye size={12}/>未知雾</button><button type="button" aria-pressed={showCoverage} aria-label="显示模拟覆盖层" onClick={() => setShowCoverage(!showCoverage)}><Layers3 size={12}/>覆盖</button></div></div><SensorConstellation experiment={shown} ranked={ranked} inspectedId={inspectedId} nextId={comparisonMode === 'after' ? next?.id ?? null : null} fog={showFog ? comparisonMode === 'before' ? knowledge.before : knowledge.after : null} showCoverage={showCoverage} onInspect={id => {setInspectedId(id); store.setStation(id);}} label="真实地理坐标上的模拟候选网络与知识距离雾"/><div className="bv-scout-legend"><span><i/> 起始模拟节点 {experiment.seedIds.length}</span><span><i className="new"/> 本轮新增 {experiment.deployedIds.length}</span><span><i className="candidate"/> 可选候选 {ranked.length}</span></div><div className="bv-sense-outcomes"><div><span>参考锚点覆盖</span><strong>{metrics.before.coveragePercent.toFixed(1)}<b>→</b>{metrics.after.coveragePercent.toFixed(1)}<small>%</small></strong><p>距离模拟节点 ≤2 km 的锚点比例</p></div><div><span>锚点距离未知代理</span><strong>{metrics.before.meanUnknown.toFixed(1)}<b>→</b>{metrics.after.meanUnknown.toFixed(1)}</strong><p>平均距离 / 8 km × 100，非误差</p></div></div><p className="bv-sense-map-boundary">本轮实际安装：0 · 新观测：0 · 空气预测未更新。当前显示 {shown.seedIds.length + shown.deployedIds.length} 个模拟已选节点；未知雾与覆盖层最多两个辅助层。</p></div>
      <aside className="bv-sense-candidate"><span className="bv-sense-eyebrow">NEXT BEST SENSOR / PROTOTYPE</span><h3>{inspected?.name ?? (completed ? '预算已用完' : '没有可评分候选')}</h3>{inspected ? <><div className="bv-sense-score"><strong>{format(inspected.score)}</strong><span>公开代理评分<small>非信息收益 / 非可靠概率</small></span></div><p className="bv-sense-distance">最近模拟节点 {inspected.nearestKm.toFixed(2)} km · 新增覆盖 {inspected.addedCoverage} 个锚点</p><dl className="bv-sense-breakdown">{metricIds.map(metric => <div key={metric}><dt>{SCOUT_METRICS[metric].label}<small>{inspected.values[metric] === null ? '未提供 · 该项不参与评分' : `代理值 ${inspected.values[metric]!.toFixed(3)} · 权重 ${config.weights[metric]}`}</small></dt><dd>{inspected.contributions[metric] === null ? '—' : `+${inspected.contributions[metric]!.toFixed(1)}`}</dd></div>)}</dl><button className="bv-button primary" type="button" disabled={completed || replaying} onClick={() => choose(inspected.id)}><Sparkles size={13}/>模拟选择此候选</button></> : <p className="bv-sense-empty-note">{completed ? '本轮模拟选择完成。可以回放、撤回或改变预算。' : '没有有效依据或可部署候选时，系统保留空结果。不会制造推荐。'}</p>}<button className="bv-button" type="button" disabled={!next || completed || replaying} onClick={selectNext}><Radar size={13}/>FIND NEXT SENSOR</button><label className="bv-sense-picker">选择候选位置<select aria-label="感知候选位置" value={inspected?.id ?? ''} disabled={!ranked.length || replaying} onChange={event => {setInspectedId(event.target.value); store.setStation(event.target.value);}}>{ranked.length ? ranked.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name} · {format(candidate.score)}</option>) : <option value="">没有可选候选</option>}</select></label>{inspectedId && !ranked.some(candidate => candidate.id === inspectedId) && <p className="bv-sense-known">{experiment.sites.find(site => site.id === inspectedId)?.name} · {active.some(site => site.id === inspectedId) ? initialId.has(inspectedId) ? '起始模拟已选' : '本轮模拟已选' : '参考位置，不能部署'}。候选详情继续显示当前下一推荐。</p>}</aside></div>
    {notice && <p className="bv-sense-notice" role="status">{notice}</p>}
    <div className="bv-sense-actions">{replaying ? <><button className="bv-button" disabled={!experiment.deployedIds.length} onClick={() => store.patch({sensing: replayAt(experiment, replayHistory, experiment.deployedIds.length - 1)})}><ArrowLeft size={13}/>前一步</button><span>回放 {experiment.deployedIds.length} / {replayHistory.length}</span><button className="bv-button" disabled={experiment.deployedIds.length >= replayHistory.length} onClick={() => store.patch({sensing: replayAt(experiment, replayHistory, experiment.deployedIds.length + 1)})}>下一步<ArrowRight size={13}/></button><button className="bv-button" onClick={finishReplay}>结束回放</button></> : <><button className="bv-button primary" disabled={!next || completed} onClick={batch}>按当前评分完成预算<ArrowRight size={13}/></button><button className="bv-button" disabled={!experiment.deployedIds.length} onClick={() => {store.patch({sensing: undoSensor(experiment)}); setNotice('已撤回最后一个模拟节点。');}}><Undo2 size={13}/>撤回一步</button><button className="bv-button" disabled={!experiment.deployedIds.length} onClick={startReplay}>逐步回放</button><button className="bv-button" onClick={reset}><RotateCcw size={13}/>重置模拟</button><button className="bv-button" onClick={exportRecord}><Download size={13}/>保存评分依据</button></>}</div>
    <details className="bv-sense-weights"><summary>调整四项公开权重与查看方法</summary><p>Prototype active-sensing score。只在可用项上按权重计算 0–100 加权均值；缺失项不补造。每一步贪心选择，不证明全局最优布局。起始网络与成本均为设计假设，未取得部署许可。</p><div>{metricIds.map(metric => <label key={metric}><span>{SCOUT_METRICS[metric].label}<strong>{config.weights[metric]}</strong></span><input type="range" aria-label={`感知权重 ${SCOUT_METRICS[metric].label}`} min="0" max="100" step="5" value={config.weights[metric]} disabled={replaying} onChange={event => updateWeights(metric, Number(event.target.value))}/><small>{SCOUT_METRICS[metric].detail}</small></label>)}</div><p>{knowledge.method}</p><p>解释资料不参与四项评分；最大占比可作为辅助说明，模拟场景中为人工值。没有时滞、因果、实测预测误差或实际信息增益。未提供真实硬件 / 场地成本，不能据此声称性价比最优。</p></details>
  </section>;
}
