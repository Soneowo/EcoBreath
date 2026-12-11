import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowDownToLine, Check, ClipboardList, FilePenLine, MapPin, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { atHour, clockText, dateText } from '../../data/adapters';
import { POLLUTANTS,availablePollutants,pollutantAt,type PollutantKey } from '../../data/pollutants';
import { useVisualEngine } from '../core/VisualState';
import './field-notebook.css';

const OBSERVATIONS = [
  { id: 'dust', label: '道路扬尘或裸土', detail: '记录肉眼所见，不据此判断颗粒物浓度。' },
  { id: 'traffic', label: '车辆较多或怠速', detail: '记录交通现场，不自动推断排放量。' },
  { id: 'odor', label: '有明显气味', detail: '描述气味特征，不推断成分或来源。' },
  { id: 'smoke', label: '可见烟雾', detail: '可在备注中描述位置和持续情况。' },
  { id: 'equipment', label: '设备外观或供电异常', detail: '记录外观状态，仪器读数仍需另行核查。' },
  { id: 'quiet', label: '暂无明显现象', detail: '仅代表此次观察，不能据此判断空气质量。' },
] as const;
type Observation = typeof OBSERVATIONS[number]['id'];
type RecordStatus = 'pending' | 'recorded';
interface ForecastReference {
  stationId: string; stationName: string; longitude: number; latitude: number;
  timestamp: string; displayTime: string; browseHour: number;
  pm25: number | null; sourceKind: string; sourceLabel: string;
  datasetLabel: string; datasetSource: string; timeMeaning: string;
  sourceHour: number;
  pollutants: Record<PollutantKey, number | null>;
  pollutantUnits: Record<PollutantKey, string>;
  modelRunId?:string; checkpointSha256?:string; inputMode?:string; selectedPollutant?:PollutantKey;
}
interface FieldNote {
  id: string; recordedAt: string; updatedAt: string;
  reference: ForecastReference; observations: Observation[]; note: string; status: RecordStatus;
}
// Memory only: navigation retains notes; reloading or closing the page clears them.
// No record is persisted to browser storage or sent to a server.
let sessionNotes: FieldNote[] = [];
let sessionSerial = 0;
const statusLabel = (status: RecordStatus) => status === 'pending' ? '待核查' : '已记录';
const observationLabel = (id: Observation) => OBSERVATIONS.find(item => item.id === id)?.label ?? id;
const humanTime = (iso: string) => new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}).format(new Date(iso));
const fileStamp = () => new Date().toISOString().replace(/[:.]/g, '-');
function downloadFile(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a'); link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// Spreadsheet applications may execute formula-like user text; export it as text.
function csvCell(value: unknown) {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}
function PollutantSnapshot({ reference, compact=false }: { reference:ForecastReference; compact?:boolean }) {
  return <dl className={`bv-notebook-pollutants${compact?' is-compact':''}`} aria-label="五项污染物数据引用">{POLLUTANTS.map(item=>{
    const value=reference.pollutants?.[item.key]??(item.key==='pm25'?reference.pm25:null);
    return <div key={item.key}><dt>{item.label}</dt><dd>{value===null?'未提供':value.toFixed(item.decimals)}<small>{reference.pollutantUnits?.[item.key]??item.unit}</small></dd></div>;
  })}</dl>;
}

export default function FieldNotebook() {
  const { state, frame, store } = useVisualEngine();
  const prefix = useId();
  const editor = useRef<HTMLFormElement>(null);
  const [notes, setNotes] = useState<FieldNote[]>(() => sessionNotes);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<RecordStatus>('pending');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [deleted, setDeleted] = useState<{ record: FieldNote; index: number } | null>(null);
  const editing = notes.find(item => item.id === editingId);
  const sourceLabel = frame.metadata.isMock ? '模拟数据' : frame.metadata.sourceType === 'MODEL' ? 'DeST-Former 模型预测' : '导入数据（按数据声明）';
  const sourceHour=state.selectedTime<0&&frame.metadata.isMock?state.selectedTime+24:state.selectedTime;
  const referenceTimestamp=atHour(state.data,sourceHour);
  const provided=useMemo(()=>availablePollutants(state.data),[state.data]);
  const pollutants=Object.fromEntries(POLLUTANTS.map(item=>[item.key,provided.includes(item.key)?pollutantAt(state.data,state.selectedStation,sourceHour,item.key):null])) as Record<PollutantKey,number|null>;
  const pollutantUnits=Object.fromEntries(POLLUTANTS.map(item=>[item.key,item.unit])) as Record<PollutantKey,string>;
  const timeMeaning = frame.metadata.sourceType === 'OBSERVED' ? '导入观测记录，非本次现场测量' : state.selectedTime < 0
    ? frame.metadata.isMock ? `模拟回放，对应原始 +${sourceHour.toFixed(1)}h 序列` : '导入数据的历史截面'
    : state.selectedTime === 0 ? '数据集起始截面，非当前实测' : '数据集未来截面，非现场测量';
  const liveReference: ForecastReference = {
    stationId: frame.selected.stationId, stationName: frame.selected.name,
    longitude: frame.selected.lon, latitude: frame.selected.lat,
    timestamp: referenceTimestamp,
    displayTime: `${dateText(state.data, referenceTimestamp)} ${clockText(state.data, referenceTimestamp)}`,
    browseHour: state.selectedTime,sourceHour,pollutants,pollutantUnits,pm25:pollutants.pm25,
    sourceKind: frame.metadata.sourceType, sourceLabel, datasetLabel: state.data.meta.dataset_label,
    datasetSource: state.data.meta.source, timeMeaning:timeMeaning+(Number.isInteger(sourceHour)?'':'；小数时刻为线性插值'),
    modelRunId:state.prediction?.run_id,checkpointSha256:state.prediction?.model.checkpoint_sha256,inputMode:state.prediction?.input.mode,selectedPollutant:state.selectedPollutant,
  };
  const reference = editing?.reference ?? liveReference;
  const updateNotes = (next: FieldNote[]) => { sessionNotes = next; setNotes(next); };
  const resetForm = () => { setEditingId(null); setObservations([]); setNote(''); setStatus('pending'); setError(''); };
  const toggleObservation = (id: Observation) => {
    setError('');
    setObservations(current => current.includes(id) ? current.filter(item => item !== id)
      : id === 'quiet' ? ['quiet'] : [...current.filter(item => item !== 'quiet'), id]);
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!observations.length && !note.trim()) { setError('请选择一项现场现象，或填写观察备注后再保存。'); return; }
    const now = new Date().toISOString();
    if (editing) {
      updateNotes(notes.map(item => item.id === editing.id ? { ...item, observations: [...observations], note: note.trim(), status, updatedAt: now } : item));
      setMessage('记录已更新；原人工记录时间和原数据引用保持不变。');
    } else {
      const record: FieldNote = { id: `field-${Date.now()}-${++sessionSerial}`, recordedAt: now, updatedAt: now, reference: { ...liveReference }, observations: [...observations], note: note.trim(), status };
      updateNotes([record, ...notes]);
      setMessage(`已添加 ${record.reference.stationName} 的人工记录。`);
    }
    resetForm();
  };
  const editRecord = (record: FieldNote) => {
    setEditingId(record.id); setObservations([...record.observations]); setNote(record.note); setStatus(record.status); setError('');
    setMessage('正在编辑所选记录，数据引用使用保存时的快照。');
    editor.current?.scrollIntoView({ behavior: state.reducedMotion ? 'auto' : 'smooth', block: 'start' });
    window.setTimeout(() => editor.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true }), 0);
  };
  const deleteRecord = (record: FieldNote) => {
    const index = notes.findIndex(item => item.id === record.id);
    setDeleted({ record, index }); updateNotes(notes.filter(item => item.id !== record.id));
    if (editingId === record.id) resetForm();
    setMessage('记录已移除，可撤销最近一次删除。');
  };
  const undoDelete = () => {
    if (!deleted) return;
    const next = [...notes]; next.splice(Math.min(deleted.index, next.length), 0, deleted.record);
    updateNotes(next); setDeleted(null); setMessage('已恢复最近删除的记录。');
  };
  const exportJSON = () => {
    downloadFile(`EcoBreath_现场记录_${fileStamp()}.json`, JSON.stringify({
      schema: 'ecobreath-field-notes/1.1', exportedAt: new Date().toISOString(),
      scope: '人工现场描述；不包含仪器实测；引用值来自独立数据集，不是用户所测空气。',
      manualTimeZone: 'Asia/Shanghai', records: notes.map(item => ({ ...item, observationDescriptions: item.observations.map(observationLabel) })),
    }, null, 2), 'application/json;charset=utf-8');
    setMessage(`已导出 ${notes.length} 条人工记录（JSON）。`);
  };
  const exportCSV = () => {
    const rows: unknown[][] = [['记录 ID', '人工记录时间（北京时间）', '最后编辑时间（北京时间）', '记录状态', '地点 ID', '地点名称', '经度（节点坐标，非定位）', '纬度（节点坐标，非定位）', '人工所见', '人工备注', '引用数据时刻', '引用数据时间含义', ...POLLUTANTS.map(item=>`引用 ${item.label}（${item.unit}，非现场测量）`), '引用数据类型', '来源 schema', '数据集', '数据来源', '浏览小时', '原始序列小时', '模型运行编号', '权重 SHA256', '输入模式', '引用时选中污染物']];
    for (const item of notes) rows.push([item.id, humanTime(item.recordedAt), humanTime(item.updatedAt), statusLabel(item.status), item.reference.stationId, item.reference.stationName, item.reference.longitude, item.reference.latitude, item.observations.map(observationLabel).join('；'), item.note, item.reference.displayTime, item.reference.timeMeaning, ...POLLUTANTS.map(pollutant=>item.reference.pollutants?.[pollutant.key]??(pollutant.key==='pm25'?item.reference.pm25:null)), item.reference.sourceLabel,item.reference.sourceKind, item.reference.datasetLabel, item.reference.datasetSource,item.reference.browseHour,item.reference.sourceHour,item.reference.modelRunId,item.reference.checkpointSha256,item.reference.inputMode,item.reference.selectedPollutant]);
    downloadFile(`EcoBreath_现场记录_${fileStamp()}.csv`, '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    setMessage(`已导出 ${notes.length} 条人工记录（CSV）。`);
  };

  return <section className="bv-field-notebook" aria-label="现场记录">
    <header className="bv-notebook-heading">
      <div><h2>记录观察，整理待核查线索</h2><p>为选定地点添加人工观察。每条记录独立保留人工记录时间与引用数据，方便后续调查。</p></div>
      <span className="bv-notebook-session"><ClipboardList size={16} aria-hidden="true"/>仅本次会话 · 刷新清除</span>
    </header>
    <div className="bv-notebook-layout">
      <form ref={editor} className="bv-notebook-editor" onSubmit={save} aria-label={editing ? '编辑现场记录' : '添加现场记录'}>
        <div className="bv-notebook-section-title"><h3>{editing ? '编辑记录' : '添加记录'}</h3>{editing && <button type="button" onClick={() => { resetForm(); setMessage('已结束编辑，可以添加新记录。'); }}><X size={15} aria-hidden="true"/>结束编辑</button>}</div>
        {editing ? <div className="bv-notebook-edit-context"><MapPin size={16} aria-hidden="true"/><div><strong>{reference.stationName}</strong><span>保留原数据引用；切换全局地点不会改写这条记录。</span></div></div> : <label className="bv-notebook-field" htmlFor={`${prefix}-station`}>关联地点<select id={`${prefix}-station`} value={state.selectedStation} onChange={event => store.setStation(event.target.value)}>{state.data.stations.map(station => <option key={station.id} value={station.id}>{station.name}</option>)}</select><small>节点坐标 {reference.latitude.toFixed(4)}° N / {reference.longitude.toFixed(4)}° E，未请求设备定位。</small></label>}
        <div className="bv-notebook-reference" aria-label="引用数据，与人工观察分开">
          <div><strong>引用数据</strong><span>{reference.sourceLabel}</span></div>
          <dl className="bv-notebook-reference-time"><div><dt>引用的数据时刻</dt><dd>{reference.displayTime}</dd></div></dl>
          <PollutantSnapshot reference={reference}/>
          <p>{reference.timeMeaning}。引用值不会成为人工测量值。</p>
          <small>{reference.datasetLabel}</small>
        </div>
        <fieldset className="bv-notebook-observations"><legend>现场所见 <span>可多选</span></legend><div>{OBSERVATIONS.map(item => <label key={item.id} title={item.detail}><input type="checkbox" checked={observations.includes(item.id)} onChange={() => toggleObservation(item.id)}/><span>{item.label}</span></label>)}</div></fieldset>
        <label className="bv-notebook-field" htmlFor={`${prefix}-note`}>观察备注<textarea id={`${prefix}-note`} value={note} onChange={event => { setNote(event.target.value); setError(''); }} rows={4} maxLength={2000} placeholder="例如：道路东侧有施工车辆经过，可见短时扬尘。请区分所见与推测，避免填写姓名、电话等个人信息。"/><small>{note.length} / 2000 字</small></label>
        <label className="bv-notebook-field" htmlFor={`${prefix}-status`}>记录状态<select id={`${prefix}-status`} value={status} onChange={event => setStatus(event.target.value as RecordStatus)}><option value="pending">待核查</option><option value="recorded">已记录</option></select><small>“已记录”只表示人工描述已整理，不代表空气质量或污染来源已经验证。</small></label>
        {error && <p className="bv-notebook-error" role="alert">{error}</p>}
        <div className="bv-notebook-submit"><button className="bv-notebook-primary" type="submit">{editing ? <Check size={16} aria-hidden="true"/> : <Plus size={16} aria-hidden="true"/>}{editing ? '保存修改' : '添加到本次记录'}</button><span>{editing ? `最初记录：${humanTime(editing.recordedAt)}` : '人工记录时间将在添加时生成（北京时间）。'}</span></div>
      </form>
      <div className="bv-notebook-list-region">
        <div className="bv-notebook-list-heading"><div><h3>本次记录 <span>{notes.length}</span></h3><p>离开此页再返回会保留，刷新或关闭页面后清除。需要留存时，请先导出。</p></div><div className="bv-notebook-exports" role="group" aria-label="导出人工记录"><button type="button" disabled={!notes.length} onClick={exportCSV}><ArrowDownToLine size={15} aria-hidden="true"/>CSV</button><button type="button" disabled={!notes.length} onClick={exportJSON}><ArrowDownToLine size={15} aria-hidden="true"/>JSON</button></div></div>
        <div className="bv-notebook-feedback" role="status" aria-live="polite">{message && <span>{message}</span>}{deleted && <button type="button" onClick={undoDelete}><RotateCcw size={14} aria-hidden="true"/>撤销删除</button>}</div>
        {notes.length ? <ol className="bv-notebook-records">{notes.map(record => <li key={record.id} data-record-id={record.id}>
          <article className={record.id === editingId ? 'is-editing' : ''}>
            <header><div><h4>{record.reference.stationName}</h4><time dateTime={record.recordedAt}>人工记录：{humanTime(record.recordedAt)}（北京）</time></div><span className={`bv-notebook-status ${record.status}`}>{statusLabel(record.status)}</span></header>
            {record.observations.length > 0 && <ul className="bv-notebook-tags" aria-label="人工观察描述">{record.observations.map(id => <li key={id}>{observationLabel(id)}</li>)}</ul>}
            {record.note && <p className="bv-notebook-user-note">{record.note}</p>}
            <dl className="bv-notebook-record-ref"><div><dt>引用时刻</dt><dd>{record.reference.displayTime}</dd></div><div><dt>来源</dt><dd>{record.reference.sourceLabel} · {record.reference.datasetLabel}</dd></div></dl>
            <PollutantSnapshot reference={record.reference} compact/>
            {record.updatedAt !== record.recordedAt && <small className="bv-notebook-updated">最后编辑：{humanTime(record.updatedAt)}（北京）</small>}
            <footer><button type="button" aria-label={`编辑 ${record.reference.stationName} 的现场记录`} onClick={() => editRecord(record)}><FilePenLine size={15} aria-hidden="true"/>编辑</button><button type="button" className="bv-notebook-delete" aria-label={`删除 ${record.reference.stationName} 的现场记录`} onClick={() => deleteRecord(record)}><Trash2 size={15} aria-hidden="true"/>删除</button></footer>
          </article>
        </li>)}</ol> : <div className="bv-notebook-empty"><ClipboardList size={32} strokeWidth={1.5} aria-hidden="true"/><h4>从一条现场观察开始</h4><p>先选择地点，填写所见后添加记录。此处不会自动生成调查结果，也不会请求摄像头、定位或上传。</p></div>}
      </div>
    </div>
    <footer className="bv-notebook-boundary"><strong>人工描述与数据引用独立保存。</strong><p>文字不会转为浓度。记录保留在本次会话，刷新前请导出。</p></footer>
  </section>;
}
