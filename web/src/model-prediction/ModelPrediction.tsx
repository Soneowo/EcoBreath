import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowRight, ArrowUpRight, Check, Cpu, CircleStop, FileUp, LoaderCircle, Play, RefreshCw } from 'lucide-react';
import { MODEL_POLLUTANTS, type ModelPollutant, type PredictionRequest, type PredictionResult, type PredictionStatus } from './types';
import { parsePredictionResult, parsePredictionStatus } from './validation';
import './model-prediction.css';
import { useVisualEngine } from '../visual-engine/core/VisualState';
import GlobalTimeController from '../visual-engine/ui/GlobalTimeController';
import bundledReplay from './bundled-replay.json';
import { HistoryDropzone, SlidingSelection } from '../components/InteractionPrimitives';

const HOUR = 3_600_000;
const MAX_FILE = 32 * 1024 * 1024;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const formatClock = (value: string) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
const localInput = (value: string) => new Date(Date.parse(value) + 8 * HOUR).toISOString().slice(0, 16);
const toOrigin = (value: string) => `${value}:00+08:00`;
function saveJson(data: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ForecastPlot({ result, stationId, pollutant, hour, onHour }: { result: PredictionResult; stationId: string; pollutant: ModelPollutant;hour:number;onHour:(hour:number)=>void }) {
  const points = useMemo(() => result.forecast.filter(p => p.station_id === stationId).sort((a, b) => a.horizon_h - b.horizon_h), [result, stationId]);
  const values = points.map(p => p.raw_pollutants[pollutant]);
  const minimum = Math.min(0, ...values), maximum = Math.max(1, ...values), span = maximum - minimum;
  const low = minimum < 0 ? minimum - span * .1 : 0, high = maximum + span * .12;
  const x = (h: number) => 68 + h / 24 * 850, y = (v: number) => 270 - (v - low) / (high - low) * 228;
  const line = points.map(p => `${x(p.horizon_h).toFixed(2)},${y(p.raw_pollutants[pollutant]).toFixed(2)}`).join(' ');
  const definition = MODEL_POLLUTANTS.find(p => p.id === pollutant)!;
  const station = result.stations.find(s => s.id === stationId)!;
  return <div className="mp-plot-scroll"><svg className="mp-plot" viewBox="0 0 960 320" role="img" aria-label={`${station.name} ${definition.label} 原始输出曲线，h0 历史值，h1 至 h24 模型预测，单位 ${definition.unit}`}>
    <title>{`${station.name} · ${definition.label} 原始输出`}</title>
    {Array.from({ length: 5 }, (_, i) => { const value = low + (high - low) * i / 4; return <g key={i}><line x1="68" x2="918" y1={y(value)} y2={y(value)} stroke="var(--bv-line)" /><text x="54" y={y(value) + 4} textAnchor="end">{value.toFixed(0)}</text></g>; })}
    <line x1="68" x2="918" y1={y(0)} y2={y(0)} stroke="var(--bv-muted)" strokeDasharray="3 5" />
    {[0, 6, 12, 18, 24].map(h => <text key={h} x={x(h)} y="300" textAnchor="middle">{h === 0 ? 'h0 · 历史' : `+${h}h`}</text>)}
    <text x="68" y="20">{definition.unit} · 原始输出</text>
    <polyline points={line} fill="none" stroke="var(--bv-green)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
    <line x1={x(Math.max(0,hour))} x2={x(Math.max(0,hour))} y1="32" y2="270" stroke="var(--bv-green)" strokeDasharray="4 5" opacity=".5" />
    {points.map(p => <circle key={p.horizon_h} cx={x(p.horizon_h)} cy={y(p.raw_pollutants[pollutant])} r={p.horizon_h === Math.round(hour) ? 5 : p.horizon_h === 0 ? 4 : 3} fill={p.horizon_h === 0 ? 'var(--bv-surface)' : 'var(--bv-green)'} stroke="var(--bv-green)" strokeWidth="1.5" role="button" tabIndex={0} aria-label={`联动全局时间 +${p.horizon_h} 小时，${definition.label} ${p.raw_pollutants[pollutant].toFixed(2)}`} onClick={()=>onHour(p.horizon_h)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onHour(p.horizon_h);}}}><title>{`h${p.horizon_h} · ${formatClock(p.timestamp)} · ${p.raw_pollutants[pollutant].toFixed(3)} ${definition.unit}`}</title></circle>)}
  </svg></div>;
}

export default function ModelPrediction({ onApply, active=true }: { onApply: (dataset: unknown) => void; active?:boolean }) {
  const {state,store}=useVisualEngine();
  const bridge = typeof window !== 'undefined' ? window.ecoPrediction : undefined;
  const [status, setStatus] = useState<PredictionStatus | null>(null), [statusBusy, setStatusBusy] = useState(false);
  const [mode, setMode] = useState<PredictionRequest['mode']>('historical_replay');
  const [origin, setOrigin] = useState(''), [historyCsv, setHistoryCsv] = useState(''), [historyName, setHistoryName] = useState('');
  const [historySize, setHistorySize] = useState(0), [runCompleted, setRunCompleted] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'running' | 'cancelling'>('idle');
  const result=state.prediction??null,stationId=state.predictionStationId??state.selectedStation,pollutant=state.selectedPollutant;
  const setStationId=(id:string)=>store.setPredictionStation(id),setPollutant=(id:ModelPollutant)=>store.setPollutant(id);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const alive = useRef(false), statusTicket = useRef(0), runTicket = useRef(0), busy = useRef(false);
  const importInput = useRef<HTMLInputElement>(null), restoreTicket=useRef(0);
  const refreshStatus = async () => {
    if (!bridge) return;
    const ticket = ++statusTicket.current; setStatusBusy(true); setError('');
    try {
      const next = parsePredictionStatus(await bridge.status());
      if (alive.current && ticket === statusTicket.current) { setStatus(next); setOrigin(localInput(next.default_origin)); }
    } catch (cause) { if (alive.current && ticket === statusTicket.current) setError(`无法读取本地模型：${errorMessage(cause)} 可继续查看历史结果。`); }
    finally { if (alive.current && ticket === statusTicket.current) setStatusBusy(false); }
  };
  useEffect(() => {
    alive.current = true; void refreshStatus();
    if(!bridge&&!store.getSnapshot().prediction){store.acceptPrediction(bundledReplay);setNotice('已载入随包的真实历史模型结果，所有页面已联动；重新计算请使用本地程序。');}
    if(bridge?.latest&&!store.getSnapshot().prediction){
      const ticket=++restoreTicket.current; store.patch({predictionRestoreState:'loading'});
      void bridge.latest().then(saved=>{if(!alive.current||ticket!==restoreTicket.current||busy.current||store.getSnapshot().prediction)return;if(saved.result){store.acceptPrediction(saved.result);setNotice(saved.source==='saved'?'已恢复最近一次模型结果，所有页面已联动。':'已载入随包历史模型结果，所有页面已联动。');}else{store.acceptPrediction(bundledReplay);setNotice('已载入随包历史模型结果，所有页面已联动。');}}).catch(()=>{if(alive.current&&ticket===restoreTicket.current&&!store.getSnapshot().prediction&&!busy.current){store.acceptPrediction(bundledReplay);setNotice('最近保存结果未能恢复，现显示随包历史模型结果。');}});
    }
    return () => { alive.current = false; restoreTicket.current++; statusTicket.current++; runTicket.current++; if (busy.current) { busy.current = false; void bridge?.cancel().catch(() => {}); } };
  }, [bridge]);
  const accept = (next: PredictionResult) => { store.acceptPrediction(next); setNotice(`已载入 ${next.stations.length} 个模型站点，并自动联动呼吸世界、站点分析、活动规划与现场记录。`); setError(''); };
  const run = async () => {
    if (!bridge || !status?.available || busy.current) return;
    if (mode === 'historical_replay') {
      const at = Date.parse(toOrigin(origin));
      if (!Number.isFinite(at) || at < Date.parse(status.origin_min) || at > Date.parse(status.origin_max) || at % HOUR !== 0) { setError('请选择回放范围内的完整小时，时间使用北京时间。'); return; }
    } else if (!historyCsv.trim()) { setError('请先选择连续 168 小时的历史 CSV。'); return; }
    const ticket = ++runTicket.current; busy.current = true; setRunCompleted(false); setPhase('running'); setError(''); setNotice('正在本机读取权重并计算 24 小时预测…');
    try {
      const response = await bridge.predict(mode === 'historical_replay' ? { mode, origin: toOrigin(origin) } : { mode, history_csv: historyCsv });
      if (alive.current && ticket === runTicket.current) { accept(parsePredictionResult(response)); setRunCompleted(true); }
    } catch (cause) { if (alive.current && ticket === runTicket.current) { setError(`预测未完成：${errorMessage(cause)}。请修正输入后重新运行。`); setNotice(''); } }
    finally { if (alive.current && ticket === runTicket.current) { busy.current = false; setPhase('idle'); } }
  };
  const cancel = async () => {
    if (!bridge || !busy.current || phase === 'cancelling') return;
    runTicket.current++; setPhase('cancelling');
    try { await bridge.cancel(); if (alive.current) setNotice('本次计算已取消，已有结果保留。'); }
    catch (cause) { if (alive.current) setError(`取消请求未完成：${errorMessage(cause)}。请关闭本地程序后重新启动。`); }
    finally { if (alive.current) { busy.current = false; setPhase('idle'); } }
  };
  useEffect(()=>{if(!active&&busy.current)void cancel();},[active]);
  const importResult = async (file?: File) => {
    if (!file || busy.current) return;
    setError('');
    if (file.size > MAX_FILE) { setError('结果文件超过 32 MB，请选择单次预测结果 JSON。'); return; }
    const ticket = ++runTicket.current;
    try { const next = parsePredictionResult(JSON.parse(await file.text())); if (alive.current && ticket === runTicket.current) accept(next); }
    catch (cause) { if (alive.current && ticket === runTicket.current) setError(`结果文件未载入：${errorMessage(cause)}`); }
  };
  const readHistory = async (file?: File) => {
    if (!file || busy.current) return;
    setError('');
    if (file.size > 2_000_000) { setError('历史 CSV 超过 2 MB。请只保留模型需要的 168 小时输入窗口。'); return; }
    const ticket = ++runTicket.current;
    try { const text = await file.text(); if (alive.current && ticket === runTicket.current) { setHistoryCsv(text); setHistoryName(file.name); setHistorySize(file.size); setRunCompleted(false); setNotice('历史 CSV 已在本地读取，运行时检查站点、列名与逐时覆盖。'); } }
    catch { if (alive.current && ticket === runTicket.current) setError('无法读取 CSV，请重新选择 UTF-8 编码文件。'); }
  };
  const selected = useMemo(() => result?.forecast.filter(p => p.station_id === stationId).sort((a, b) => a.horizon_h - b.horizon_h) ?? [], [result, stationId]);
  const definition = MODEL_POLLUTANTS.find(p => p.id === pollutant)!;
  const selectedStation = result?.stations.find(s => s.id === stationId);
  const forecastValues = selected.filter(p => p.horizon_h > 0).map(p => p.raw_pollutants[pollutant]);
  const mean = forecastValues.length ? forecastValues.reduce((a, b) => a + b, 0) / forecastValues.length : null;
  const mapCount = result?.map_dataset?.stations.length ?? 0;
  const working = phase !== 'idle';
  return <div className="mp-page" aria-busy={working}>
    <header className="mp-heading"><div><h1>DeST-Former 模型预测</h1><p>基于连续 168 小时历史预测未来 24 小时，结果自动同步到呼吸世界与其他工作台。</p></div><button className="bv-button" disabled={working} onClick={() => importInput.current?.click()}><FileUp size={16} />导入预测结果</button><input className="mp-file-hidden" ref={importInput} type="file" accept=".json,application/json" aria-label="导入 DeST-Former 完整预测结果 JSON" disabled={working} onChange={e => { void importResult(e.target.files?.[0]); e.target.value = ''; }} /></header>
    <div className="mp-workspace">
      <section className="mp-input" aria-labelledby="mp-input-title"><div className="mp-section-title"><h2 id="mp-input-title">运行预测</h2><span className="mp-connection"><i data-connected={!!status?.available} />{statusBusy ? '正在检查本地模型' : status?.available ? '本地模型可用' : bridge ? '模型待检查' : '浏览器查看模式'}</span></div>
        {!bridge ? <div className="mp-start-guide"><strong>浏览器可回放历史预测或导入结果</strong><p>点击“导入预测结果”加载完整 JSON。若要重新计算，请先按仓库说明配置本地模型资源，再启动桌面程序。</p></div> : <div className="mp-model-line"><span>{status ? `${status.model.name} · ${status.model.version} · seed ${status.model.seed}` : '等待本机模型信息'}</span><button className="mp-text-button" disabled={working || statusBusy} onClick={() => void refreshStatus()}><RefreshCw size={14} />重新检查</button></div>}
        {status?.message ? <p className="mp-context-note">{status.message}</p> : null}
        <SlidingSelection value={mode} reducedMotion={state.reducedMotion || state.animationPaused} className="mp-mode" role="group" aria-label="模型输入模式"><button aria-pressed={mode === 'historical_replay'} disabled={working} onClick={() => { setMode('historical_replay'); setRunCompleted(false); }}>历史回放预测</button><button aria-pressed={mode === 'uploaded_history'} disabled={working} onClick={() => { setMode('uploaded_history'); setRunCompleted(false); }}>上传历史数据</button></SlidingSelection>
        {mode === 'historical_replay' ? <div className="mp-mode-content"><label htmlFor="mp-origin">历史窗口结束时刻 · 北京时间</label><input id="mp-origin" type="datetime-local" step="3600" value={origin} min={status ? localInput(status.origin_min) : undefined} max={status ? localInput(status.origin_max) : undefined} disabled={working || !status} onChange={e => { setOrigin(e.target.value); setRunCompleted(false); }} /><p>使用 2020–2022 清洗历史资料回放。所选时刻作为 h0，h1–h24 是模型输出，不是实时预报。</p>{status ? <span className="mp-range">可选范围：{localInput(status.origin_min).replace('T', ' ')} — {localInput(status.origin_max).replace('T', ' ')}</span> : null}</div> : <div className="mp-mode-content"><label>连续 168 小时历史 CSV</label><HistoryDropzone disabled={working || !status} name={historyName} size={historySize} onFile={file => void readHistory(file)} onError={setError} /><p>每个模型站点均需完整逐时窗口。原始列名、单位、缺失值与时间连续性由本地推理程序严格检查。</p>{status ? <details className="mp-columns"><summary>查看模型输入列与站点</summary><p>特征列：{status.feature_columns.join('、')}</p><p>站点：{status.stations.map(s => `${s.name} (${s.id})`).join('、')}</p></details> : null}</div>}
        <div className="mp-run-actions"><button className="bv-button primary eco-run-button" data-state={working ? phase : runCompleted ? 'complete' : 'idle'} disabled={!status?.available || working || statusBusy || (mode === 'uploaded_history' && !historyCsv)} onClick={() => void run()}><span key={working ? phase : runCompleted ? 'complete' : 'idle'}>{working ? <LoaderCircle className="mp-spinner" size={16} /> : runCompleted ? <Check size={16} /> : <Play size={16} />}{phase === 'cancelling' ? '正在取消' : phase === 'running' ? '正在本机预测' : runCompleted ? '预测完成 · 再次运行' : '运行 24h 预测'}</span></button>{working ? <button className="bv-button" disabled={phase === 'cancelling'} onClick={() => void cancel()}><CircleStop size={16} />取消计算</button> : null}</div>
        <p className="mp-input-boundary">五项输出：PM2.5、PM10、SO₂、NO₂、O₃。所有推理在本机完成。</p>
      </section>
      <section className="mp-result" aria-labelledby="mp-result-title"><div className="mp-section-title"><h2 id="mp-result-title">预测结果</h2>{result ? <span className="mp-result-time">生成于 {formatClock(result.produced_at)}</span> : null}</div>
        {result ? <><div className="eco-model-flow" aria-label="168 小时历史经 DeST-Former 生成 24 小时预测"><div><strong>168 h</strong><small>历史输入</small></div><ArrowRight aria-hidden="true"/><div className="eco-flow-engine"><Cpu size={22} aria-hidden="true"/><div><strong>DeST<br/>Former</strong><small>本地推理</small></div></div><ArrowRight aria-hidden="true"/><div><strong>24 h</strong><small>未来预测</small></div></div><dl className="mp-result-facts"><div><dt>历史窗口</dt><dd>{formatClock(result.input.history_start)} — {formatClock(result.input.history_end)}</dd></div><div><dt>模型站点</dt><dd>{result.stations.length} 个真实站点 · {mapCount} 个在地图范围内</dd></div><div><dt>输入模式</dt><dd>{result.input.mode === 'historical_replay' ? '历史回放预测' : '上传历史预测'}</dd></div></dl><p className="mp-result-source">{result.input.source}</p><div className="mp-export-actions"><button className="bv-button" onClick={() => saveJson(result, `EcoBreath_DeSTFormer_${result.run_id}.json`)}><ArrowDownToLine size={16} />完整结果 JSON</button><button className="bv-button" disabled={!mapCount} onClick={() => saveJson(result.map_dataset, `EcoBreath_DeSTFormer_长沙地图_${result.run_id}.json`)}><ArrowDownToLine size={16} />地图数据 JSON</button><button className="bv-button primary" disabled={!mapCount || working} onClick={() => { try { onApply(result.map_dataset); setNotice(`已打开呼吸世界；${mapCount} 个地图范围内站点持续联动。`); setError(''); } catch (cause) { setError(`地图未应用：${errorMessage(cause)}`); } }}>查看已联动的呼吸世界<ArrowUpRight size={16} /></button></div>{!mapCount ? <p className="mp-context-note">本次没有位于长沙研究范围内的模型站点。结果可独立查看，不会映射到原 60 个假设点。</p> : null}<details className="mp-provenance"><summary>查看权重与输出处理</summary><p>权重标识 {result.model.version} · seed {result.model.seed}</p><p>权重 SHA-256：<code>{result.model.checkpoint_sha256}</code></p><p>原始输出完整保留，包括负值。用于地图与活动比较的数据采用 max(0, 原始输出)；本次全站五项共有 {result.postprocessing.negative_count} 个负输出。</p><p>{result.postprocessing.description}</p><p>地图按原站表经纬度近似显示，坐标基准未声明，精确叠合未经核验。</p><p>运行编号：<code>{result.run_id}</code></p></details></> : <div className="mp-empty"><div className="mp-empty-line" /><h3>从一次可追溯的预测开始</h3><p>运行模型或导入完整结果后，在这里查看真实站点、原始输出曲线与逐小时浓度。</p><p>模型结果与模拟数据保持独立。只有研究范围内的真实节点可以应用到长沙地图。</p></div>}
      </section>
    </div>
    <div className="mp-announcements" aria-live="polite">{notice ? <p className="mp-notice">{notice}</p> : null}{error ? <p className="mp-error" role="alert">{error}</p> : null}</div>
    {result && selectedStation ? <section className="mp-chart-section" aria-labelledby="mp-chart-title"><header><div><h2 id="mp-chart-title">逐小时原始输出</h2><p>h0 为历史输入最后一刻；h1–h24 为模型计算值。下方曲线和列表保留负输出，未做地图截零。</p></div><label className="mp-site-select">模型站点<select value={stationId} onChange={e => setStationId(e.target.value)}>{result.stations.map(s => <option key={s.id} value={s.id}>{s.name} · {s.id}</option>)}</select></label></header><SlidingSelection value={pollutant} reducedMotion={state.reducedMotion || state.animationPaused} className="mp-pollutants" role="group" aria-label="选择模型预测污染物">{MODEL_POLLUTANTS.map(p => <button key={p.id} aria-pressed={pollutant === p.id} onClick={() => setPollutant(p.id)}>{p.label}<small>{p.unit}</small></button>)}</SlidingSelection><div className="mp-linked-time"><GlobalTimeController /></div><div className="mp-chart-meta"><span>{selectedStation.name} · {definition.label}</span><span>未来 24h 端点均值 <strong>{mean?.toFixed(2)}</strong> {definition.unit}</span><span>{selectedStation.in_map_scope ? '长沙地图范围内' : '地图范围外，独立查看'}</span></div><ForecastPlot result={result} stationId={stationId} pollutant={pollutant} hour={state.selectedTime} onHour={store.setTime} /><details className="mp-hourly" open><summary>25 个逐时端点 · 原始值与地图处理值</summary><div className="mp-table-scroll"><table><caption>{definition.label} · 单位 {definition.unit} · 原始负输出不是有效的负浓度观测</caption><thead><tr><th scope="col">步长</th><th scope="col">北京时间</th><th scope="col">原始输出</th><th scope="col">地图处理值</th><th scope="col">数据角色</th></tr></thead><tbody>{selected.map(p => <tr key={p.horizon_h}><th scope="row">{p.horizon_h === 0 ? 'h0' : `+${p.horizon_h}h`}</th><td>{formatClock(p.timestamp)}</td><td data-negative={p.raw_pollutants[pollutant] < 0}>{p.raw_pollutants[pollutant].toFixed(3)}</td><td>{p.pollutants[pollutant].toFixed(3)}</td><td>{p.horizon_h === 0 ? '历史输入' : '模型预测'}</td></tr>)}</tbody></table></div></details></section> : null}
  </div>;
}
