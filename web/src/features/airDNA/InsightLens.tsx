import { useMemo, useState } from 'react';
import { ChevronRight, ScanEye, ShieldCheck, ShieldQuestion } from 'lucide-react';
import type { ForecastDataset } from '../../data/types';
import { clockText } from '../../data/adapters';
import { deriveInsight, INSIGHT_GROUPS } from '../../domain/insight';
import type { InsightGroupId } from '../../domain/insight';
import './insightLens.css';

export interface InsightLensProps { data: ForecastDataset; stationId: string; hour: number }
export default function InsightLens({ data, stationId, hour }: InsightLensProps) {
  const record = useMemo(() => deriveInsight(data, stationId, hour), [data, stationId, hour]);
  const [selectedId, setSelectedId] = useState<InsightGroupId>('regional_background');
  const selected = record.dimensions.find(d => d.id === selectedId) ?? record.dimensions[0];
  const definition = selected && INSIGHT_GROUPS[selected.id];
  const available = record.dimensions.length > 0;
  let offset = 0;
  const circumference = Math.PI * 2 * 89;
  const segments = record.dimensions.map(dimension => {
    const start = offset; offset += dimension.value;
    return { dimension, start };
  });
  return <section className="insight-workspace" aria-labelledby="insight-lens-title" data-source={record.source ?? 'MISSING'} data-status={record.status}>
    <header className="insight-heading"><div><span><ScanEye size={14} /> INSIGHT LENS / EXPLANATION</span><h2 id="insight-lens-title">这枚指纹，参考了哪些信息？</h2><p>{record.stationName} · {record.timestamp ? clockText(data, record.timestamp) : '无时刻'} · 相对信息权重</p></div><b>{record.source === 'DEMO' ? 'DEMO · 示例权重' : record.source === 'MODEL' ? 'MODEL · 声明解释' : '解释未提供'}</b></header>
    <div className="insight-lens-layout"><div className="insight-dimensions"><p className="insight-provenance-intro">{record.reason}</p>
      {available ? <div className="insight-weight-list" aria-label="信息维度相对权重">{record.dimensions.map((dimension, index) => <button key={dimension.id} className={selected?.id === dimension.id ? 'insight-selected' : ''} aria-pressed={selected?.id === dimension.id} data-dimension={dimension.id} onClick={() => setSelectedId(dimension.id)}>
        <span className="insight-dimension-index">{String(index + 1).padStart(2, '0')}</span><span className="insight-dimension-body"><strong>{INSIGHT_GROUPS[dimension.id].title}</strong><span className="insight-weight-track"><i style={{ width: `${dimension.percent}%`, background: INSIGHT_GROUPS[dimension.id].color }} /></span></span><b>{dimension.percent.toFixed(0)}<small>%</small></b><ChevronRight size={14} />
      </button>)}</div> : <div className="insight-empty"><ShieldQuestion size={32} /><h3>{record.status === 'invalid' ? '解释输出暂不可用' : '此时刻没有解释数据'}</h3><p>让空缺保持可见，等待带有方法与来源的解释输出。</p><span>不会生成权重 · 不跨时刻插值</span></div>}
      <div className="insight-science-boundary"><ShieldCheck size={17}/><p><strong>信息贡献 ≠ 因果效应</strong><br/>权重描述信息维度的相对重要性，不推断污染来源或治理效果。区域背景权重也不等于 Global–Local 浓度分解。</p></div>
    </div><aside className="insight-evidence"><div className="insight-ring">
      <svg viewBox="0 0 240 240" aria-label={available ? `${definition?.title}相对信息权重${selected?.percent.toFixed(0)}%` : '未提供解释权重'} role="img"><circle cx="120" cy="120" r="105" fill="none" stroke="#edf2e7" strokeWidth="1" /><circle cx="120" cy="120" r="89" fill="none" stroke="#edf3ea" strokeWidth="16" />{segments.map(({ dimension, start }) => <circle key={dimension.id} cx="120" cy="120" r="89" fill="none" stroke={INSIGHT_GROUPS[dimension.id].color} strokeOpacity={selected?.id === dimension.id ? 1 : .3} strokeWidth={selected?.id === dimension.id ? 20 : 13} strokeDasharray={`${dimension.value * circumference} ${circumference}`} strokeDashoffset={-start * circumference} transform="rotate(-90 120 120)" />)}<circle cx="120" cy="120" r="65" fill="#f7fbf3" stroke="#e1ecd9" strokeWidth="1" /></svg>
      <div><small>{available ? 'SELECTED DIMENSION' : 'NO EXPLANATION'}</small><strong>{selected ? selected.percent.toFixed(0) : '—'}{selected && <em>%</em>}</strong><span>{definition?.short ?? '保留空缺'}</span></div>
    </div><div className="insight-selection-copy" aria-live="polite"><span>SELECTED INFORMATION</span><h3>{definition?.title ?? '解释依据尚未接入'}</h3><p>{definition?.meaning ?? '没有解释数据时，不从空气指纹、预测曲线或地图中反推出信息贡献。'}</p>{definition && <small>{definition.boundary}</small>}</div>
      <dl><div><dt>解释来源</dt><dd>{record.source === 'DEMO' ? '人工设置的示例权重' : record.source === 'MODEL' ? '导入文件声明' : '未提供'}</dd></div><div><dt>方法标识</dt><dd>{record.method ?? '未提供'}</dd></div><div><dt>模型版本</dt><dd>{record.modelVersion ?? (record.source === 'DEMO' ? '未接入真实模型' : '未声明')}</dd></div><div><dt>数据状态</dt><dd>{record.status}</dd></div></dl>
    </aside></div>
  </section>;
}
