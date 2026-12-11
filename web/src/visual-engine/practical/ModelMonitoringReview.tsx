import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowUpRight, Check, ClipboardCheck, Download, MapPinned, Search } from 'lucide-react';
import { availablePollutants, getPollutant, POLLUTANTS, readPollutant, type PollutantId } from '../../data/pollutants';
import type { LabDataset } from '../../data/schema-v2';
import type { PredictionResult } from '../../model-prediction/types';
import { download } from '../../features/export';
import { useVisualEngine } from '../core/VisualState';
import './model-monitoring-review.css';

interface ReviewRow {
  id: string; name: string; lat: number; lon: number; inMap: boolean;
  mean: number; minimum: number; maximum: number; amplitude: number; count: number;
}
interface ReviewProvenance {
  run_id?: string; checkpoint_sha256?: string; input_mode?: string;
  coordinate_reference_assumption?: string;
}
interface ReviewNote {
  station: { id: string; name: string; lat: number; lon: number };
  recordedAt: string; notes: string;
  checks: { power: boolean; communication: boolean; installation: boolean };
  reference: {
    runId: string; checkpointSha256: string; sourceKind: 'MODEL'; inputMode: string;
    forecastStart: string; forecastEnd: string; browseTimestamp: string; browseHour: number;
    pollutant: PollutantId; unit: string; mean: number; minimum: number; maximum: number; amplitude: number;
    coordinateReference: string; concentrationProcessing: string;
  };
}
const sessionRecords = new Map<string, Record<string, ReviewNote>>();
const emptyChecks = () => ({ power: false, communication: false, installation: false });
const clock = (value: string) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));

/** Descriptive endpoint statistics, not forecast variance, model accuracy or installation value. */
export function modelReviewRows(data: LabDataset, prediction: PredictionResult | null | undefined, pollutant: PollutantId): ReviewRow[] {
  const meta = data.meta as typeof data.meta & ReviewProvenance;
  const full = prediction && prediction.run_id === meta.run_id ? prediction : null;
  const mapIds = new Set(data.stations.map(site => site.id));
  const sites = full?.stations ?? data.stations;
  const forecast = full?.forecast ?? data.forecast;
  return sites.flatMap(site => {
    const points = forecast.filter(point => point.station_id === site.id && point.horizon_h > 0 && point.horizon_h <= 24);
    const values = points.flatMap(point => { const value = readPollutant(point, pollutant); return value === null ? [] : [value]; });
    if (values.length !== 24) return [];
    const minimum = Math.min(...values), maximum = Math.max(...values);
    return [{ id: site.id, name: site.name, lat: site.lat, lon: site.lon, inMap: mapIds.has(site.id),
      mean: values.reduce((sum, value) => sum + value, 0) / values.length, minimum, maximum, amplitude: maximum - minimum, count: values.length }];
  }).sort((a, b) => b.amplitude - a.amplitude || a.id.localeCompare(b.id));
}

function csvCell(value: unknown) {
  const raw = String(value ?? ''), text = /^\s*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

export default function ModelMonitoringReview() {
  const { state, frame, store } = useVisualEngine();
  const meta = state.data.meta as typeof state.data.meta & ReviewProvenance;
  const runId = meta.run_id ?? state.data.meta.generated_at;
  const checkpoint = meta.checkpoint_sha256 ?? '';
  const runKey = `${runId}/${checkpoint}`;
  const pollutant = getPollutant(state.selectedPollutant);
  const available = useMemo(() => availablePollutants(state.data), [state.data]);
  const rows = useMemo(() => modelReviewRows(state.data, state.prediction, state.selectedPollutant), [state.data, state.prediction, state.selectedPollutant]);
  const [query, setQuery] = useState(''), [notice, setNotice] = useState('');
  const [recordsState, setRecordsState] = useState(() => ({ runKey, records: sessionRecords.get(runKey) ?? {} }));
  const records = recordsState.runKey === runKey ? recordsState.records : sessionRecords.get(runKey) ?? {};
  const selected = rows.find(row => row.id === (state.predictionStationId ?? state.selectedStation)) ?? rows[0];
  const [draft, setDraft] = useState({ notes: '', checks: emptyChecks() });
  useEffect(() => {
    const record = selected ? sessionRecords.get(runKey)?.[selected.id] : undefined;
    setDraft(record ? { notes: record.notes, checks: { ...record.checks } } : { notes: '', checks: emptyChecks() });
    setNotice('');
  }, [runKey, selected?.id]);
  useEffect(() => { setQuery(''); }, [runKey]);
  const visible = rows.filter(row => `${row.name} ${row.id}`.toLowerCase().includes(query.trim().toLowerCase()));
  const nativeResultAvailable = !!state.prediction && state.prediction.run_id === meta.run_id;
  const coordinateReference = meta.coordinate_reference_assumption
    ? '原站表经纬度；坐标基准未声明，地图近似显示，精确叠合未经核验'
    : `数据声明 ${state.data.meta.coordinate_system}；原始站点坐标，非现场定位`;
  const processing = 'h1–h24 共 24 个逐时端点；使用 max(0, 原始输出) 的展示浓度，不含 h0；原始负输出可在模型预测页查看';
  const snapshot = (row: ReviewRow): ReviewNote['reference'] => ({ runId, checkpointSha256: checkpoint, sourceKind: 'MODEL', inputMode: meta.input_mode ?? 'imported_model',
    forecastStart: state.data.meta.forecast_start, forecastEnd: state.data.meta.forecast_end, browseTimestamp: frame.timestamp, browseHour: state.selectedTime,
    pollutant: pollutant.id, unit: pollutant.unit, mean: row.mean, minimum: row.minimum, maximum: row.maximum, amplitude: row.amplitude,
    coordinateReference, concentrationProcessing: processing });
  const select = (row: ReviewRow) => { if (nativeResultAvailable) store.setPredictionStation(row.id); else store.setStation(row.id); };
  const showCurve = (row: ReviewRow) => { select(row); store.patch({ page: nativeResultAvailable ? 'prediction' : 'explore' }); };
  const saveRecord = (event: FormEvent) => {
    event.preventDefault(); if (!selected) return;
    const record: ReviewNote = { station: { id: selected.id, name: selected.name, lat: selected.lat, lon: selected.lon }, recordedAt: new Date().toISOString(),
      notes: draft.notes.trim(), checks: { ...draft.checks }, reference: snapshot(selected) };
    const next = { ...records, [selected.id]: record };
    sessionRecords.set(runKey, next); setRecordsState({ runKey, records: next });
    setNotice(`已保留 ${selected.name} 的核查备注及本次 ${pollutant.label} 数据引用，刷新前请导出。`);
  };
  const exportRows = () => {
    const header = ['排序', '原生站点ID', '站点名称', '地图范围内', '经度_原站表', '纬度_原站表', '污染物', '单位', 'h1至h24端点均值', '最低展示浓度', '最高展示浓度', '预测振幅_最大减最小', '运行编号', '权重SHA256', '输入模式', '预测起点', '预测终点', '导出时浏览时刻', '导出时浏览小时', '坐标说明', '浓度处理', '人工备注', '备注记录时间', '备注引用污染物', '备注引用浏览时刻', '备注引用浏览小时', '备注引用端点均值', '备注引用最低值', '备注引用最高值', '备注引用振幅', '供电条件记录_待核查', '通信条件记录_待核查', '安装条件记录_待核查'];
    const values = rows.map((row, index) => { const note = records[row.id], ref = snapshot(row); return [index + 1, row.id, row.name, row.inMap ? '是' : '否', row.lon, row.lat,
      pollutant.label, pollutant.unit, row.mean, row.minimum, row.maximum, row.amplitude, ref.runId, ref.checkpointSha256, ref.inputMode, ref.forecastStart, ref.forecastEnd,
      ref.browseTimestamp, ref.browseHour, ref.coordinateReference, ref.concentrationProcessing, note?.notes ?? '', note?.recordedAt ?? '', note ? getPollutant(note.reference.pollutant).label : '',
      note?.reference.browseTimestamp ?? '', note?.reference.browseHour ?? '', note?.reference.mean ?? '', note?.reference.minimum ?? '', note?.reference.maximum ?? '', note?.reference.amplitude ?? '',
      note?.checks.power ? '已手工记录_尚未核验' : '', note?.checks.communication ? '已手工记录_尚未核验' : '', note?.checks.installation ? '已手工记录_尚未核验' : '']; });
    download(new Blob(['\uFEFF' + [header, ...values].map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `EcoBreath_${pollutant.label}_预测波动核查.csv`);
    setNotice(`已导出 ${rows.length} 个站点的预测波动清单，包含本次运行依据与手工备注。`);
  };
  const exportRecords = () => {
    download(new Blob([JSON.stringify({ schema: 'ecobreath-model-monitoring-review/1.0', exportedAt: new Date().toISOString(), runId, checkpointSha256: checkpoint,
      inputMode: meta.input_mode ?? 'imported_model', selectedPollutant: pollutant.id, browseTimestamp: frame.timestamp, coordinateReference,
      calculation: processing, stations: rows, records: Object.values(records), boundary: '预测振幅排序仅描述输出曲线；不是预测方差、准确率、污染成因、布设收益或设备安装建议。尚未接入独立候选点和新观测。' }, null, 2)], { type: 'application/json;charset=utf-8' }), 'EcoBreath_模型监测核查记录.json');
    setNotice('已导出本轮模型统计与手工核查引用快照。');
  };

  return <section className="mm-review" aria-label="模型监测核查" data-review-run={runId} data-review-pollutant={pollutant.id}>
    <header className="mm-heading"><div><h2>让模型结果，成为下一次核查的线索。</h2><p>查看同一轮预测中各站点的变化幅度，保留待核查事项。当前没有独立候选点数据，不能自动推荐新增设备的位置。</p></div><span className="mm-source">DeST-Former · 模型输出</span></header>
    <div className="mm-context"><span><strong>{rows.length}</strong> 个原生站点</span><span><strong>{rows.filter(row => row.inMap).length}</strong> 个可在长沙地图定位</span><span>{clock(state.data.meta.forecast_start)} — {clock(state.data.meta.forecast_end)}</span><span>{meta.input_mode === 'historical_replay' ? '历史回放预测' : meta.input_mode === 'uploaded_history' ? '上传历史预测' : '导入模型数据'}</span></div>
    <div className="mm-toolbar"><div className="mm-pollutants" role="group" aria-label="核查污染物">{POLLUTANTS.map(item => <button key={item.id} type="button" aria-pressed={item.id === pollutant.id} disabled={!available.includes(item.id)} onClick={() => store.setPollutant(item.id)}>{item.label}</button>)}</div><label className="mm-search"><Search size={16}/><input type="search" aria-label="搜索模型核查站点" placeholder="搜索站点名称或编号" value={query} onChange={event => setQuery(event.target.value)}/></label><button type="button" onClick={exportRows}><Download size={15}/>导出清单</button></div>
    <div className="mm-layout"><section className="mm-directory" aria-label="预测波动排序"><div className="mm-directory-heading"><h3>{pollutant.label} · 预测波动排序</h3><span>按振幅由大到小 · {pollutant.unit}</span></div><p className="mm-method">统计 h1–h24 的展示浓度。振幅 = 最高值 − 最低值；均值为 24 个逐时端点的算术平均，不是预测方差或核查优先级的科学证明。</p><div className="mm-table-scroll" role="region" aria-label="模型站点预测波动清单，可横向滚动" tabIndex={0}><table><thead><tr><th scope="col">站点</th><th scope="col">均值</th><th scope="col">最低 / 最高</th><th scope="col">振幅</th><th scope="col">查看</th></tr></thead><tbody>{visible.map(row => <tr key={row.id} data-selected={row.id === selected?.id}><th scope="row"><button className="mm-site" type="button" aria-pressed={row.id === selected?.id} onClick={() => select(row)}>{row.name}<small>{row.id} · {row.inMap ? '地图范围内' : '地图范围外'}{records[row.id] ? ' · 已留备注' : ''}</small></button></th><td>{row.mean.toFixed(1)}</td><td>{row.minimum.toFixed(1)} / {row.maximum.toFixed(1)}</td><td>{row.amplitude.toFixed(1)}</td><td><div className="mm-row-actions"><button type="button" aria-label={`查看 ${row.name} 的预测曲线`} onClick={() => showCurve(row)}>曲线<ArrowUpRight size={13}/></button>{row.inMap && <button type="button" aria-label={`在呼吸世界定位 ${row.name}`} onClick={() => { store.setStation(row.id); store.patch({ page: 'world' }); }}><MapPinned size={13}/>地图</button>}</div></td></tr>)}</tbody></table>{!visible.length && <p className="mm-no-results">没有匹配的站点，请更换名称或编号。</p>}</div></section>
      <aside className="mm-note">{selected ? <><div className="mm-note-heading"><ClipboardCheck size={18}/><h3>{selected.name}</h3></div><p className="mm-note-coordinates">{selected.id} · {selected.lon.toFixed(5)}, {selected.lat.toFixed(5)}<br/>原站表坐标，非现场定位</p><form onSubmit={saveRecord}><fieldset><legend>手工记录待核查条件</legend>{([{ id: 'power', label: '供电条件' }, { id: 'communication', label: '通信条件' }, { id: 'installation', label: '安装与场地条件' }] as const).map(item => <label key={item.id}><input type="checkbox" checked={draft.checks[item.id]} onChange={event => setDraft(previous => ({ ...previous, checks: { ...previous.checks, [item.id]: event.target.checked } }))}/>{item.label}已记录</label>)}</fieldset><label className="mm-note-text">核查备注<textarea value={draft.notes} maxLength={2000} rows={5} onChange={event => setDraft(previous => ({ ...previous, notes: event.target.value }))} placeholder="记录需要复核的曲线时段、设备外观或场地事项。"/></label><p className="mm-note-boundary">勾选仅为你的手工记录，不代表现场核验、许可或实际安装。保存时引用当前 {pollutant.label}、运行编号与浏览时刻。</p><button type="submit" className="mm-save"><Check size={15}/>保留本次核查备注</button></form><button type="button" className="mm-export-records" onClick={exportRecords}><Download size={14}/>导出本轮核查 JSON</button></> : <p>本次没有完整的 24 小时站点序列，请重新运行模型或导入完整结果。</p>}</aside>
    </div>
    {notice && <p className="mm-notice" role="status">{notice}</p>}
    <footer className="mm-footer"><p>{nativeResultAvailable ? '清单使用本次完整原生模型结果；地图范围外的站点保留原编号，在预测页独立查看。' : '当前只导入地图数据，清单仅统计已提供的站点；导入完整模型结果可查看全部 24 站。'}{processing}。</p><p>{coordinateReference}。备注只保留在当前程序会话，刷新或关闭前请导出；没有新增观测，也未修改模型预测。</p></footer>
  </section>;
}
