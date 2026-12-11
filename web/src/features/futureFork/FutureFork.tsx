import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowRight, Clock3, Download, GitBranch, Info, LockKeyhole, MapPin, RotateCcw, ShieldCheck, SlidersHorizontal, X,Pin } from 'lucide-react';
import { atHour, clockText, dateText } from '../../data/adapters';
import { ACTIVITY_OPTIONS, type ForecastDataset, type ScenarioInput } from '../../data/types';
import { download } from '../export';
import { createRealityAnchor, exportFutureEvidence, futureDataProvenance, FUTURE_TREE_LIMITS, generateFutureFork, reassessFutureTreeStress, type FutureBranch, type FutureLock, type FutureForkResult } from '../../domain/futures';
import './futureFork.css';

export interface FutureForkProps {
  data: ForecastDataset;
  plan: ScenarioInput;
  onPlanChange: (partial: Partial<ScenarioInput>) => void;
  stressPercent: number;
  onStressChange: (value: number) => void;
  onChoose: (branch: FutureBranch) => void;
  nodes?:FutureBranch[];
  onNodesChange?:(nodes:FutureBranch[])=>void;
  nextForkId?:()=>string|number;
  onForkCommit?:(result:FutureForkResult,nodes:FutureBranch[])=>void;
  onResetTree?:()=>void;
  pinnedIds?:string[];
  onPin?:(branch:FutureBranch)=>void;
}
const percent = (value: number | null) => value === null ? '无定义' : `${value.toFixed(1)}%`;
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)} h`;
const verdicts: Record<FutureBranch['robustStatus'], string> = { reference: '对照锚点', passed: '压力检查通过', failed: '压力下优势不足', 'not-improved': '未达到改善阈值', 'not-comparable': '无法比较改善比例' };

export default function FutureFork({ data, plan, onPlanChange, stressPercent, onStressChange, onChoose,nodes:controlledNodes,onNodesChange,nextForkId,onForkCommit,onResetTree,pinnedIds=[],onPin }: FutureForkProps) {
  const rootCalculation = useMemo(() => {
    try { return { root: createRealityAnchor(data, plan, stressPercent), error: '' }; }
    catch (error) { return { root: null, error: (error as Error).message }; }
  // Stress is an independent inspection setting; it must not erase a future tree.
  }, [data, plan.stationId, plan.startTime, plan.activityId, plan.durationMinutes, plan.activityWeight]);
  const [localNodes, setLocalNodes] = useState<FutureBranch[]>(rootCalculation.root ? [rootCalculation.root] : []);
  const nodes=controlledNodes??localNodes;
  const setNodes=(update:FutureBranch[]|((current:FutureBranch[])=>FutureBranch[]))=>{const next=typeof update==='function'?update(nodes):update;if(onNodesChange)onNodesChange(next);else setLocalNodes(next);};
  const [parentId, setParentId] = useState('reality-anchor');
  const [comparisonIds, setComparisonIds] = useState<string[]>(['reality-anchor']);
  const [detailId, setDetailId] = useState('reality-anchor');
  const [distance, setDistance] = useState(5), [shift, setShift] = useState(3), [lock, setLock] = useState<FutureLock>('none');
  const [lastFork, setLastFork] = useState<FutureForkResult | null>(null);
  const [notice, setNotice] = useState(''), [saved, setSaved] = useState(false);
  const serial = useRef(0);
  useEffect(() => {
    if(controlledNodes===undefined)setLocalNodes(rootCalculation.root ? [rootCalculation.root] : []);
    else if(!controlledNodes.length&&rootCalculation.root)onNodesChange?.([rootCalculation.root]);
    setParentId('reality-anchor'); setComparisonIds(['reality-anchor']); setDetailId('reality-anchor'); setLastFork(null); setNotice(''); setSaved(false); serial.current = 0;
  }, [rootCalculation]);
  useEffect(() => {
    if(controlledNodes===undefined)setLocalNodes(current => reassessFutureTreeStress(data, current, stressPercent)); setSaved(false);
  }, [data, stressPercent]);
  const root = nodes.find(n => n.parentId === null), parent = nodes.find(n => n.id === parentId) ?? root;
  const detail = nodes.find(n => n.id === detailId) ?? parent;
  const comparisons = comparisonIds.map(id => nodes.find(n => n.id === id)).filter((n): n is FutureBranch => Boolean(n));
  const visibleIds = lastFork?.parent.id === parentId ? lastFork.branches.map(n => n.id) : parent ? [parent.id, ...nodes.filter(n => n.parentId === parent.id).slice(-4).map(n => n.id)] : [];
  const visibleNodes = visibleIds.map(id => nodes.find(n => n.id === id)).filter((n): n is FutureBranch => Boolean(n));
  const stationName = (id: string) => data.stations.find(s => s.id === id)?.name ?? id;
  const sourceKind = root?.sourceKind ?? (() => { try { return futureDataProvenance(data).sourceKind; } catch { return 'UNKNOWN'; } })();
  const sourceName = (kind: string) => kind === 'DEMO' ? '模拟数据' : kind === 'OBSERVED' ? '观测输入' : kind === 'MODEL' ? '导入预测' : '来源待核验';
  const sourceLabel = sourceName(sourceKind);
  const activityLabel = (branch: FutureBranch) => ACTIVITY_OPTIONS.find(a => a.id === branch.evaluation.input.activityId)?.label;
  const timeText = (branch: FutureBranch) => `${dateText(data, branch.evaluation.input.startTime)} ${clockText(data, branch.evaluation.input.startTime)}–${clockText(data, branch.evaluation.endTime)}`;
  const chooseParent = (branch: FutureBranch) => {
    setParentId(branch.id); setDetailId(branch.id); setComparisonIds([branch.id]); setLastFork(null); setSaved(false);
    setNotice(`已回到「${branch.label}」。新分支的距离、时间位移和改善以此节点为基线；最初现实锚点仍保留。`);
  };
  const openFork = () => {
    if (!parent) return;
    try {
      const result = generateFutureFork(data, parent, { decisionTime: root!.constraints.decisionTime, maxDistanceKm: distance, maxShiftHours: shift, lock, stressPercent }, nextForkId?.()??++serial.current);
      const children = result.branches.slice(1);
      if (nodes.length + children.length > FUTURE_TREE_LIMITS.nodes) { setNotice('未来树已接近 31 节点边界。请清空树并保留现实锚点，避免分支无限增长。'); return; }
      const next=[...nodes.map(n => n.id === result.parent.id ? result.parent : n),...children];
      if(onForkCommit)onForkCommit(result,next);else setNodes(next);
      setComparisonIds([parent.id, ...children.slice(0, 2).map(n => n.id)]); setDetailId(children[0]?.id ?? parent.id); setLastFork(result); setNotice(''); setSaved(false);
    } catch (error) { setNotice((error as Error).message); }
  };
  const toggleCompare = (branch: FutureBranch) => {
    if (comparisonIds.includes(branch.id)) setComparisonIds(current => current.filter(id => id !== branch.id));
    else if (comparisonIds.length >= FUTURE_TREE_LIMITS.comparisons) setNotice('同屏最多比较 3 个未来，请先移除一个对照。其余节点仍保留在未来树中。');
    else { setComparisonIds(current => [...current, branch.id]); setNotice(''); }
  };
  const exportEvidence = () => {
    download(new Blob([JSON.stringify(exportFutureEvidence(data, nodes, comparisonIds, detailId), null, 2)], { type: 'application/json' }), 'EcoBreath_未来树证据.json'); setSaved(true);
  };
  const resetTree = () => {
    if (!root) return;
    if(onResetTree)onResetTree();else setNodes([root]); setParentId(root.id); setComparisonIds([root.id]); setDetailId(root.id); setLastFork(null); setNotice('已保留现实锚点，按明确操作清空后续分支与 PIN。'); setSaved(false);
  };
  const currentRecommendation = lastFork && visibleNodes.length > 1 ? !visibleNodes.slice(1).some(n => n.robustStatus === 'passed') ? `暂不推荐：这些行动未来在 ±${stressPercent}% 压力情境下均未保留至少 1% 的优势。` : `打开 ${visibleNodes.length - 1} 个去重行动未来；每项都能回溯到当前父节点与现实锚点。` : lastFork?.message;

  return <div className="ff-layout">
    <section className="ff-anchor" aria-label="持续显示的现实锚点">
      <div className="ff-anchor-symbol"><GitBranch size={24}/></div><div className="ff-anchor-copy"><span className="ff-eyebrow">REALITY ANCHOR · 同一现实，多个行动未来</span><h2>{root ? stationName(root.evaluation.input.stationId) : '现实锚点需要有效数据'}</h2><p>{root ? `${timeText(root)} · ${activityLabel(root)} · ${root.evaluation.input.durationMinutes} 分钟 · 权重 ${root.evaluation.input.activityWeight}` : rootCalculation.error}</p></div>
      <div className="ff-anchor-meta"><span className="ff-source">{sourceLabel}</span><small>数据时间 {dateText(data, data.meta.generated_at)} {clockText(data, data.meta.generated_at)}<br/>{data.meta.model_version ?? '离线场景 · 固定模拟序列'}</small></div>
    </section>
    {rootCalculation.error ? <div role="alert" className="ff-empty"><h3>无法建立可信现实锚点</h3><p>{rootCalculation.error}</p><p>请调整完整活动区间或导入具有完整覆盖的数据。</p></div> : parent && root && <>
    <div className="ff-main-grid">
      <aside className="ff-controls">
        <div className="ff-panel-heading"><div><span className="ff-eyebrow">OPEN A POSSIBILITY</span><h3>下一次，改变什么</h3></div><SlidersHorizontal size={20}/></div>
        <div className="ff-parent-summary"><span>本次分叉父节点 · 第 {parent.depth} 层</span><strong>{parent.label} / {stationName(parent.evaluation.input.stationId)}</strong><small>{timeText(parent)}<br/>相对负荷 {parent.evaluation.relativeLoad.toFixed(2)}</small>{parent.parentId && <button onClick={() => { const ancestor = nodes.find(n => n.id === parent.parentId); if (ancestor) chooseParent(ancestor); }}><ArrowDownLeft size={13}/>回到上一父节点</button>}</div>
        <label className="ff-control-label">锁定一个维度<select aria-label="未来分叉锁定维度" value={lock} onChange={e => setLock(e.target.value as FutureLock)}><option value="none">地点与时间均可调整</option><option value="place">固定地点 · 只改时间</option><option value="time">固定时间 · 只改地点</option></select></label>
        <label className="ff-range"><span>父节点移动半径<strong>{lock === 'place' ? '锁定地点' : `${distance} km`}</strong></span><input aria-label="未来分叉移动半径" type="range" min="0" max="20" step="1" disabled={lock === 'place'} value={distance} onChange={e => setDistance(+e.target.value)}/></label>
        <label className="ff-range"><span>父节点时间位移<strong>{lock === 'time' ? '锁定时间' : `±${shift} h`}</strong></span><input aria-label="未来分叉时间位移" type="range" min="0" max="8" step=".5" disabled={lock === 'time'} value={shift} onChange={e => setShift(+e.target.value)}/></label>
        <label className="ff-range ff-stress-control"><span>保守压力情境<strong>±{stressPercent}%</strong></span><input aria-label="未来分叉压力情境" type="range" min="0" max="40" step="5" value={stressPercent} onChange={e => onStressChange(+e.target.value)}/><small>改变检查设定；不改空气预测或行动安排。</small></label>
        <p className="ff-constraint-note"><LockKeyhole size={13}/>{lock === 'place' ? `地点固定在 ${stationName(parent.evaluation.input.stationId)}。` : lock === 'time' ? `开始时刻固定在 ${clockText(data, parent.evaluation.input.startTime)}。` : '距离和位移均以当前父节点为原点。'} 活动类型、权重与时长始终保留。</p>
        <button className="ff-primary ff-open" onClick={openFork} disabled={parent.depth >= FUTURE_TREE_LIMITS.depth || nodes.length >= FUTURE_TREE_LIMITS.nodes}><GitBranch size={17}/>{parent.depth === 0 ? '打开未来' : '从此再次分叉'}<ArrowRight size={16}/></button>
        {parent.depth >= FUTURE_TREE_LIMITS.depth && <p className="ff-limit">已到 4 层边界，请回到较早父节点。</p>}
        <details className="ff-edit-anchor"><summary>重设现实锚点 · 会清空未来树</summary><label className="ff-control-label">原计划场地<select aria-label="现实锚点场地" value={plan.stationId} onChange={e => onPlanChange({ stationId: e.target.value })}>{data.stations.filter(s => s.supported_activities.includes(plan.activityId)).map(s => <option value={s.id} key={s.id}>{s.name}</option>)}</select></label><label className="ff-control-label">活动<select aria-label="现实锚点活动" value={plan.activityId} onChange={e => { const activity = ACTIVITY_OPTIONS.find(a => a.id === e.target.value)!; const site = data.stations.find(s => s.id === plan.stationId && s.supported_activities.includes(activity.id)) ?? data.stations.find(s => s.supported_activities.includes(activity.id)); if (site) onPlanChange({ stationId: site.id, activityId: activity.id, activityWeight: activity.defaultWeight }); }}>{ACTIVITY_OPTIONS.map(a => <option value={a.id} key={a.id} disabled={!data.stations.some(s => s.supported_activities.includes(a.id))}>{a.label}</option>)}</select></label><label className="ff-control-label">开始时间<select aria-label="现实锚点开始时间" value={(Date.parse(plan.startTime) - Date.parse(data.meta.forecast_start)) / 3600000} onChange={e => onPlanChange({ startTime: atHour(data, +e.target.value) })}>{Array.from({ length: 49 }, (_, i) => i / 2).filter(h => h + plan.durationMinutes / 60 <= 24).map(h => <option key={h} value={h}>{clockText(data, atHour(data, h))} · +{h}h</option>)}</select></label><label className="ff-control-label">完整活动时长<select aria-label="现实锚点时长" value={plan.durationMinutes} onChange={e => onPlanChange({durationMinutes:+e.target.value as ScenarioInput['durationMinutes']})}>{[30, 60, 120].map(m => <option key={m} value={m}>{m} 分钟</option>)}</select></label></details>
      </aside>
      <section className="ff-workspace">
        <header className="ff-workspace-heading"><div><span className="ff-eyebrow">ACTION FUTURES / 01</span><h2>不是只有一种下一步</h2><p>同一空气预测下，打开不同的地点和活动时间。每个差异都有可复核的来处。</p></div><span className="ff-node-counter">{nodes.length}<small> / 31 节点</small></span></header>
        {notice && <p className="ff-notice" role="status">{notice}</p>}
        {lastFork && <div className={`ff-fork-result ${currentRecommendation?.startsWith('暂不推荐') || lastFork.recommendation === 'no-feasible' ? 'ff-result-uncertain' : ''}`}><ShieldCheck size={19}/><div><strong>{currentRecommendation}</strong><small>{lastFork.counts.eligible} 个可行候选 · {lastFork.counts.improved} 个达到名义改善阈值 · {visibleNodes.filter(n => n.id !== parent.id && n.robustStatus === 'passed').length} 个展示分支通过当前压力检查</small></div></div>}
        {!lastFork && <div className="ff-first-open"><div className="ff-mini-orbit" aria-hidden="true"><i/><i/><i/><span><GitBranch size={24}/></span></div><div><h3>从当前父节点打开未来</h3><p>只调时间、只调地点、联合折中、稳健优先。只展示有数据覆盖且至少改善 1% 的去重代表；不凑满数量。</p></div></div>}
        {lastFork && visibleNodes.length === 1 && <div className="ff-empty"><h3>{lastFork.recommendation === 'no-feasible' ? '没有可信分支' : '当前没有值得推荐的改变'}</h3><p>可以回退到父节点、放宽约束，或等待新的预测。系统不会在覆盖之外生成未来。</p></div>}
        <div className="ff-branch-cards">{visibleNodes.map(branch => <article key={branch.id} className={`ff-branch-card ${branch.robustStatus === 'passed' ? 'ff-card-pass' : branch.parentId ? 'ff-card-fog' : 'ff-card-reference'} ${detail?.id === branch.id ? 'ff-card-selected' : ''}`}><div className="ff-card-top"><span>{branch.id === parent.id ? '本次对照' : branch.label}</span><span className="ff-small-source" data-source-kind={branch.sourceKind}>{sourceName(branch.sourceKind)}</span></div><h3>{stationName(branch.evaluation.input.stationId)}</h3><p className="ff-card-time"><Clock3 size={13}/>{clockText(data, branch.evaluation.input.startTime)}–{clockText(data, branch.evaluation.endTime)}</p><div className="ff-card-load"><strong>{branch.evaluation.relativeLoad.toFixed(2)}</strong><small>相对活动负荷</small></div><p className="ff-card-change">{branch.id === parent.id ? '本次分叉的比较基线' : `相对父节点低 ${percent(branch.metrics.reductionPercent)}`}</p><div className="ff-card-cost"><span><MapPin size={12}/>{branch.id === parent.id ? '0.00' : branch.metrics.distanceKm.toFixed(2)} km</span><span><Clock3 size={12}/>{branch.id === parent.id ? '0.0 h' : signed(branch.metrics.shiftHours)}</span></div><p className={`ff-verdict ff-verdict-${branch.robustStatus}`}><ShieldCheck size={13}/>{branch.id === parent.id ? '本次对照 · 不作改善推荐' : verdicts[branch.robustStatus]}</p><div className="ff-card-actions"><button onClick={() => setDetailId(branch.id)}>为什么不同</button><button aria-pressed={comparisonIds.includes(branch.id)} onClick={() => toggleCompare(branch)}>{comparisonIds.includes(branch.id) ? '移出比较' : '加入比较'}</button></div></article>)}</div>
        <section className="ff-comparison" aria-label="最多三个未来同屏比较"><div className="ff-panel-heading"><div><span className="ff-eyebrow">COMPARE ON THE SAME REALITY</span><h3>同时看见，才看清取舍</h3></div><span>{comparisons.length} / 3 同屏</span></div>{comparisons.length ? <div className="ff-comparison-scroll"><table><caption>各节点负荷可直接比较；差异与压力检查各自相对该节点父节点，根锚点改善另列。</caption><thead><tr><th>同一口径</th>{comparisons.map(branch => <th key={branch.id}>{branch.label}<button aria-label={`移除${branch.label}对照`} onClick={() => toggleCompare(branch)}><X size={12}/></button><small>{stationName(branch.evaluation.input.stationId)}</small></th>)}</tr></thead><tbody><tr><th>活动时段</th>{comparisons.map(b => <td key={b.id}>{clockText(data, b.evaluation.input.startTime)}–{clockText(data, b.evaluation.endTime)}</td>)}</tr><tr><th>相对活动负荷</th>{comparisons.map(b => <td className="ff-table-load" key={b.id}>{b.evaluation.relativeLoad.toFixed(2)}</td>)}</tr><tr><th>相对最初现实锚点</th>{comparisons.map(b => <td key={b.id}>{b.parentId ? `低 ${percent(b.metrics.rootReductionPercent)}` : '对照基线'}</td>)}</tr><tr><th>距最初锚点 / 时间位移</th>{comparisons.map(b => <td key={b.id}>{b.metrics.rootDistanceKm.toFixed(2)} km / {signed(b.metrics.rootShiftHours)}</td>)}</tr><tr><th>相对自身父节点的改善</th>{comparisons.map(b => <td key={b.id}>{b.parentId ? percent(b.metrics.reductionPercent) : '—'}</td>)}</tr><tr><th>±{stressPercent}% 压力检查</th>{comparisons.map(b => <td key={b.id}>{verdicts[b.robustStatus]}</td>)}</tr></tbody></table></div> : <p className="ff-empty-inline">从上方分支或未来树中加入 1–3 个对照。</p>}</section>
      </section>
    </div>
    <div className="ff-bottom-grid">
      <section className="ff-tree"><div className="ff-panel-heading"><div><span className="ff-eyebrow">TRACEABLE FUTURE TREE</span><h3>回到任何一次选择</h3></div><button className="ff-text-button" onClick={resetTree}><RotateCcw size={14}/>清空分支与 PIN</button></div><p className="ff-tree-guide">每次最多 5 个代表（含父节点对照），最多 4 层。点击“作为父节点”可回退后再次分叉。</p><div className="ff-tree-list">{nodes.map(branch => <div key={branch.id} className={`ff-tree-node ${parent.id === branch.id ? 'ff-tree-active' : ''}`} style={{ '--ff-depth': branch.depth } as React.CSSProperties}><span className="ff-tree-path" aria-hidden="true"/><button className="ff-tree-node-info" onClick={() => setDetailId(branch.id)}><span>{branch.depth === 0 ? '现实锚点' : `第 ${branch.depth} 层 · ${branch.label}`}</span><strong>{stationName(branch.evaluation.input.stationId)} · {clockText(data, branch.evaluation.input.startTime)}</strong><small>{branch.parentId ? `父节点：${nodes.find(n => n.id === branch.parentId)?.label ?? branch.parentId} · ` : ''}{verdicts[branch.robustStatus]}</small></button><div className="ff-tree-node-actions">{onPin&&<button aria-label={`${pinnedIds.includes(branch.id)?'取消保留':'保留'}树节点 ${branch.label}`} aria-pressed={pinnedIds.includes(branch.id)} onClick={()=>onPin(branch)}><Pin size={11}/>{pinnedIds.includes(branch.id)?'PIN':'保留'}</button>}<button aria-pressed={comparisonIds.includes(branch.id)} onClick={() => toggleCompare(branch)}>{comparisonIds.includes(branch.id) ? '已比较' : '比较'}</button><button onClick={() => chooseParent(branch)} disabled={parent.id === branch.id}>{parent.id === branch.id ? '当前父节点' : '作为父节点'}</button></div></div>)}</div></section>
      {detail && <section className="ff-detail" aria-label="未来分支解释"><div className="ff-panel-heading"><div><span className="ff-eyebrow">WHY THIS FUTURE IS DIFFERENT</span><h3>{detail.label}的证据</h3></div><span className="ff-source" data-source-kind={detail.sourceKind}>{sourceName(detail.sourceKind)} / {detail.status === 'demonstration' ? '示例计算' : '已计算'}</span></div><p className="ff-detail-place">{stationName(detail.evaluation.input.stationId)}<small>{timeText(detail)}</small></p><div className="ff-delta"><span>假设差异 · 相对其父节点</span><p>{detail.assumptionDelta.station ? <>{stationName(detail.assumptionDelta.station.from)} <ArrowRight size={13}/> {stationName(detail.assumptionDelta.station.to)}</> : '地点保留'}</p><p>{detail.assumptionDelta.startTime ? `${clockText(data, detail.assumptionDelta.startTime.from)} → ${clockText(data, detail.assumptionDelta.startTime.to)}（${signed(detail.assumptionDelta.startTime.shiftHours)}）` : '时间保留'}</p><small>{activityLabel(detail)} / {detail.evaluation.input.durationMinutes} 分钟 / 权重 {detail.evaluation.input.activityWeight} 均保留。</small></div><p className="ff-selection-reason">{detail.selectionReason}</p><div className="ff-evidence-pairs"><span>生成时约束<strong>{detail.constraints.maxDistanceKm} km · ±{detail.constraints.maxShiftHours} h · {detail.constraints.lock === 'none' ? '两维可变' : detail.constraints.lock === 'place' ? '地点锁定' : '时间锁定'}</strong></span><span>压力检查口径<strong>当前 ±{detail.stressPercent}% · 相对自身父节点</strong></span><span>压力下保守改善<strong>{detail.parentId ? percent(detail.metrics.worstCaseReductionPercent) : '对照，不作改善检查'}</strong></span><span>最初现实锚点<strong>{stationName(detail.rootAnchor.input.stationId)} · {clockText(data, detail.rootAnchor.input.startTime)}</strong></span></div><div className="ff-detail-actions"><button className="ff-primary" onClick={() => onChoose(detail)}><ArrowRight size={15}/>{detail.parentId ? detail.robustStatus === 'passed' ? '记录这个行动未来' : '记录此未来 · 未通过压力' : '保留原计划'}</button><button className="ff-secondary" onClick={exportEvidence}><Download size={15}/>{saved ? '证据已下载' : '导出未来树证据'}</button></div><details className="ff-methods"><summary>查看完整计算和筛选方法</summary>{detail.methods.map((method, index) => <p key={index}>{method}</p>)}</details></section>}
    </div>
    <p className="ff-boundary"><Info size={15}/><span>这是 Action Futures：改变人的时空安排，不改变空气本身。相对负荷只用于同类活动比较；压力百分比由你设定，不是可靠概率。距离是球面直线距离，未包含道路、到达时间与途中负荷。</span></p>
    </>}
  </div>;
}
