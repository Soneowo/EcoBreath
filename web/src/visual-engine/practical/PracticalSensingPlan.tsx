import { useEffect, useMemo, useState } from 'react';
import { Download, LocateFixed, Plus, Trash2 } from 'lucide-react';
import { resetSensingExperiment, type SensorBudget } from '../../domain/sensing';
import { download } from '../../features/export';
import { useVisualEngine } from '../core/VisualState';
import { applyBatch, deploy, rank, replayAt, scoutRecord, summarize, withBudget, type ScoutCandidate } from '../sensing/AirScoutEngine';
import { SCOUT_CONFIG, type ScoutConfig } from '../sensing/SCOUT_CONFIG';
import './practical-sensing.css';
import ModelMonitoringReview from './ModelMonitoringReview';

const checkItems = [
  {id: 'power', label: '供电条件'},
  {id: 'communication', label: '通信条件'},
  {id: 'installation', label: '安装与场地条件'},
] as const;
type CheckId = typeof checkItems[number]['id'];
type SiteNotes = Partial<Record<CheckId, boolean>>;
type PlanRow = ScoutCandidate & {step: number};
interface PlanningNotes {name: string; notes: string; checks: Record<string, SiteNotes>}
const sessionNotes = new WeakMap<object, PlanningNotes>();
const initialNotes = (): PlanningNotes => ({name: '长沙空气补充布点草案', notes: '', checks: {}});

function csvCell(value: string | number | null) {
  const text = String(value ?? '');
  const safe = /^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}
const scoreText = (score: number | null) => score === null ? '缺少依据' : score.toFixed(1);

/** A practical planning sheet sharing the original AirScout experiment, never a device register. */
export default function PracticalSensingPlan() {
  const {state}=useVisualEngine();
  return state.data.meta.source_kind==='MODEL'?<ModelMonitoringReview/>:<CandidateSensingPlan/>;
}

function CandidateSensingPlan() {
  const {state, frame, store} = useVisualEngine();
  const experiment = state.sensing;
  const [form, setForm] = useState(() => ({data: state.data, values: sessionNotes.get(state.data) ?? initialNotes()}));
  const plan = form.data === state.data ? form.values : sessionNotes.get(state.data) ?? initialNotes();
  const {name, notes, checks} = plan;
  const updatePlan = (patch: Partial<PlanningNotes>) => {
    const next = {...plan, ...patch};
    sessionNotes.set(state.data, next);
    setForm({data: state.data, values: next});
  };
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const config = useMemo<ScoutConfig>(() => ({weights: state.sensingWeights ?? SCOUT_CONFIG.weights}), [state.sensingWeights]);
  useEffect(() => {setQuery(''); setNotice('');}, [state.data]);
  const ranked = useMemo(() => experiment ? rank(frame, experiment, config) : [], [frame, experiment, config]);
  const selected = useMemo<PlanRow[]>(() => {
    if (!experiment) return [];
    return experiment.deployedIds.flatMap((id, index) => {
      const previous = replayAt(experiment, experiment.deployedIds, index);
      const candidate = rank(frame, previous, config).find(row => row.id === id);
      return candidate ? [{...candidate, step: index + 1}] : [];
    });
  }, [frame, experiment, config]);
  const metrics = useMemo(() => experiment ? summarize(experiment) : null, [experiment]);
  const filtered = useMemo(() => ranked.filter(row => `${row.id} ${row.name}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())), [ranked, query]);
  if (!experiment || !metrics) return <section className="practical-sensing-plan"><h2>布点方案清单</h2><p>当前数据没有可用的候选网络。请先加载包含合法地理坐标的数据。</p></section>;
  const full = experiment.deployedIds.length >= experiment.budget;
  const run = (action: () => void) => {
    try {action();} catch (error) {setNotice(error instanceof Error ? error.message : '操作未完成，请检查候选网络。');}
  };
  const choose = (id: string) => run(() => {
    store.patch({sensing: deploy(experiment, id)});
    setNotice('已加入布点草案；下方模拟地图与候选排序同步更新。');
  });
  const remove = (id: string) => {
    store.patch({sensing: {...experiment, deployedIds: experiment.deployedIds.filter(siteId => siteId !== id)}});
    setNotice('已从草案移除，覆盖代理与剩余候选已重新计算。');
  };
  const toggleCheck = (id: string, item: CheckId) => updatePlan({checks: {...checks, [id]: {...checks[id], [item]: !checks[id]?.[item]}}});
  const record = () => ({
    schema: 'EcoBreath-Placement-Draft-1.0',
    name: name.trim() || '未命名布点草案', notes: notes.trim(), exportedAt: new Date().toISOString(),
    status: 'DRAFT_NOT_FIELD_VERIFIED', coordinateSystem: 'WGS84',
    input: {source: frame.metadata.sourceType, timestamp: frame.timestamp, horizon: frame.horizon},
    selectedSites: selected.map(row => ({...row, planningChecksRecordedByUser: checks[row.id] ?? {}, fieldVerified: false})),
    candidateSites: ranked,
    scoringBasis: '所列已选点分数按当前浏览时刻、当前权重与加入顺序重算；不是选点时的历史快照。',
    experiment: scoutRecord(frame, experiment, config),
    actualNewDevices: 0, newObservations: 0,
    boundary: '仅为代理评分支持的候选布点草案。勾选表示用户记录了条件，不代表现场核验、许可、实际安装或预测误差下降。',
  });
  const exportJson = () => {
    download(new Blob([JSON.stringify(record(), null, 2)], {type: 'application/json;charset=utf-8'}), 'EcoBreath_布点方案草案.json');
    setNotice('已导出 JSON，包含候选、评分依据、逐步记录和手工待办状态。');
  };
  const exportCsv = () => {
    const rows = [
      ['方案名称', '分类', '加入顺序', '点位ID', '点位名称', '经度_WGS84', '纬度_WGS84', '代理评分_非准确率', '最近模拟节点_km', '新增参考锚点', '供电条件已记录', '通信条件已记录', '安装条件已记录', '已现场核验', '实际安装设备', '新增观测', '备注'],
      ...[...selected.map(row => ({...row, category: '本轮草案已选'})), ...ranked.map(row => ({...row, step: null, category: '剩余候选'}))].map(row => [
        name.trim() || '未命名布点草案', row.category, row.step, row.id, row.name, row.lon, row.lat,
        row.score === null ? null : Number(row.score.toFixed(4)), Number(row.nearestKm.toFixed(4)), row.addedCoverage,
        checks[row.id]?.power ? '已记录待复核' : '待记录', checks[row.id]?.communication ? '已记录待复核' : '待记录',
        checks[row.id]?.installation ? '已记录待复核' : '待记录', '否', 0, 0, notes.trim(),
      ]),
    ];
    download(new Blob(['\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n')], {type: 'text/csv;charset=utf-8'}), 'EcoBreath_布点方案清单.csv');
    setNotice('已导出 CSV，可在表格软件继续安排核查；所有点位均标明未现场核验。');
  };
  return <section className="practical-sensing-plan" aria-labelledby="practical-sensing-title" data-plan-count={selected.length} data-actual-devices="0">
    <header className="practical-sensing-heading"><div><h2 id="practical-sensing-title">补充监测点位草案</h2><p>先确定点位数量，再比较候选、记录场地条件，导出供下一步现场踏勘。与下方模拟地图共享同一份方案。</p></div><span className="practical-sensing-status">规划草案 · 尚未现场核验</span></header>
    <div className="practical-sensing-setup"><label>方案名称<input value={name} onChange={event => updatePlan({name: event.target.value})} maxLength={80} placeholder="填写本轮布点方案名称"/></label><fieldset><legend>本轮新增点位预算</legend><div>{([1, 3, 5] as SensorBudget[]).map(budget => <button type="button" key={budget} aria-pressed={experiment.budget === budget} onClick={() => {store.patch({sensing: withBudget(experiment, budget)}); setNotice('预算已更新；超出新预算的末尾点位已撤回。');}}>{budget} 个</button>)}</div></fieldset><button type="button" className="practical-sensing-primary" disabled={full || !ranked.some(row => row.score !== null)} onClick={() => run(() => {store.patch({sensing: applyBatch(frame, experiment, config)}); setNotice('已按当前代理评分逐步补齐草案；每一步重新计算距离和覆盖。');})}>{selected.length ? '按评分补齐草案' : '按评分生成草案'}</button></div>
    <p className="practical-sensing-summary">本轮已选 <strong>{selected.length} / {experiment.budget}</strong> 个 · 参考锚点覆盖 <strong>{metrics.before.coveragePercent.toFixed(1)}% → {metrics.after.coveragePercent.toFixed(1)}%</strong><span>本方案实际新增设备 0 · 新增观测 0</span></p>
    <div className="practical-sensing-section-title"><h3>本轮已选点位</h3><span>下列条件由你手工记录，勾选不代表现场核验</span></div>
    {selected.length ? <div className="practical-sensing-selected">{selected.map(row => <article key={row.id} className="practical-sensing-site"><div className="practical-sensing-site-title"><div><h4>{row.name}</h4><p>{row.id} · {row.lon.toFixed(5)}, {row.lat.toFixed(5)} · WGS84</p></div><div><button type="button" aria-label={`定位 ${row.name}`} onClick={() => {store.setStation(row.id); setNotice(`已将共享选中节点切换为 ${row.name}。`);}}><LocateFixed size={16}/><span>定位</span></button><button type="button" aria-label={`移除 ${row.name}`} onClick={() => remove(row.id)}><Trash2 size={15}/><span>移除</span></button></div></div><p className="practical-sensing-site-data">第 {row.step} 次加入 · 代理评分 {scoreText(row.score)} · 加入前最近模拟节点 {row.nearestKm.toFixed(2)} km · 新增参考锚点 {row.addedCoverage} 个</p><div className="practical-sensing-checks">{checkItems.map(item => <label key={item.id}><input type="checkbox" checked={checks[row.id]?.[item.id] ?? false} onChange={() => toggleCheck(row.id, item.id)}/>{item.label}已记录</label>)}</div></article>)}</div> : <div className="practical-sensing-empty"><h4>草案还没有新增点位</h4><p>按评分生成，或从下面的候选清单逐个加入。起始模拟节点保留在下方地图中。</p></div>}
    <p className="practical-sensing-method">已选点的评分与“加入前”指标按当前时刻、当前权重和加入顺序重算。覆盖仅指距模拟节点 2 km 内的参考锚点比例，不是覆盖面积、居民比例或实测精度。</p>
    <div className="practical-sensing-section-title"><h3>候选清单 <small>{filtered.length} 个</small></h3><label className="practical-sensing-search"><span className="practical-sensing-sr-only">搜索候选名称或编号</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索候选名称或编号"/></label></div>
    <div className="practical-sensing-table-wrap" tabIndex={0} role="region" aria-label="布点候选清单，可横向滚动"><table><thead><tr><th scope="col">候选位置</th><th scope="col">经纬度 · WGS84</th><th scope="col">最近模拟节点</th><th scope="col">新增参考锚点</th><th scope="col">代理评分</th><th scope="col">操作</th></tr></thead><tbody>{filtered.map(row => <tr key={row.id}><th scope="row">{row.name}<small>{row.id}</small></th><td>{row.lon.toFixed(5)}<br/>{row.lat.toFixed(5)}</td><td>{row.nearestKm.toFixed(2)} km</td><td>{row.addedCoverage} 个</td><td>{scoreText(row.score)}</td><td><button type="button" disabled={full || row.score === null} onClick={() => choose(row.id)} aria-label={`加入草案 ${row.name}`}><Plus size={14}/>{full ? '预算已满' : '加入草案'}</button></td></tr>)}{!filtered.length && <tr><td colSpan={6} className="practical-sensing-no-results">{query.trim() ? '没有匹配的候选，请更换名称或编号。' : '当前没有剩余候选。'}</td></tr>}</tbody></table></div>
    <p className="practical-sensing-method">按原 AirScout 四项代理评分排序；权重可在下方“调整四项公开权重与查看方法”中修改。逐步选择不证明全局最优；供电、通信、安装许可与真实成本尚未参与算法。</p>
    <div className="practical-sensing-finish"><label>踏勘备注<textarea value={notes} onChange={event => updatePlan({notes: event.target.value})} maxLength={2000} rows={3} placeholder="例如：计划踏勘时间、待联系场地方、需要确认的遮挡或供电条件。请勿填写敏感个人信息。"/></label><div className="practical-sensing-export"><button type="button" onClick={exportJson}><Download size={15}/>导出方案 JSON</button><button type="button" onClick={exportCsv}><Download size={15}/>导出点位 CSV</button><button type="button" disabled={!selected.length} onClick={() => {store.patch({sensing: resetSensingExperiment(experiment)}); setNotice('已清空本轮草案，起始模拟网络保持不变。');}}>清空本轮草案</button></div></div>
    {notice && <p role="status" className="practical-sensing-notice">{notice}</p>}
    <p className="practical-sensing-boundary">本页生成待踏勘的点位草案，不代表设备安装或新增观测。起始网络与数据来源可在顶栏查看。名称、备注和条件记录只保留在当前页面会话，刷新前请导出。</p>
  </section>;
}
