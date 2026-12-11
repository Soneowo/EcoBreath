import { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { availablePollutants, getPollutant, POLLUTANTS, pollutantAt, type PollutantId } from '../../data/pollutants';
import { useVisualEngine } from '../core/VisualState';
import './pollutant-showcase.css';

export default function PollutantSnapshot({ onAnalyze }: { onAnalyze: (id: PollutantId) => void }) {
  const { state } = useVisualEngine();
  const available = useMemo(() => availablePollutants(state.data), [state.data]);
  const hour = state.selectedTime < 0 && state.demoChannels && state.data.meta.source_kind === 'DEMO' ? state.selectedTime + 24 : state.selectedTime;
  return <section className="pr-pollutant-snapshot" aria-label="当前节点五项污染物">
    <div className="pr-pollutant-heading"><h3>五项污染物</h3><span>{state.selectedTime < 0 ? '回放引用' : '当前时刻'}</span></div>
    <div className="pr-pollutant-readings">{POLLUTANTS.map(p => {
      const value = available.includes(p.id) ? pollutantAt(state.data, state.selectedStation, hour, p.id) : null;
      return <button key={p.id} disabled={value === null} onClick={() => onAnalyze(p.id)} aria-label={`${p.label} ${value === null ? '数据未接入' : `${value.toFixed(p.decimals)} ${p.unit}，查看站点分析`}`}>
        <span>{p.label}<ArrowUpRight size={12} /></span><strong>{value === null ? '—' : value.toFixed(p.decimals)}</strong><small>{value === null ? '未接入' : p.unit}</small>
      </button>;
    })}</div>
    <p>点击读数查看曲线 · 当前地图 {getPollutant(state.selectedPollutant).label}</p>
  </section>;
}
