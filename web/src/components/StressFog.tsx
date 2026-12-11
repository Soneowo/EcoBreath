import type { CSSProperties } from 'react';
import '../features/airDNA/airDNA.css';

export default function StressFog({ stressPercent, reduced = false, enabled = true }: { stressPercent: number; reduced?: boolean; enabled?: boolean }) {
  if (!enabled || stressPercent <= 0) return null;
  const bounded = Math.min(40, Math.max(0, Number.isFinite(stressPercent) ? stressPercent : 0));
  if (!bounded) return null;
  return <div className={`stress-fog ${reduced ? 'stress-fog-reduced' : ''}`} role="img"
    aria-label={`压力雾：用户设定 ±${bounded}% 的对向压力情境，不是统计不确定性或浓度风险。`}
    data-stress-percent={bounded} data-motion={reduced ? 'still' : 'drifting'}
    style={{ '--stress-opacity': String(bounded / 40 * 0.34) } as CSSProperties}>
    <div className="stress-fog-atmosphere"/>
    <div className="stress-fog-wash"/>
    <span className="stress-fog-label">±{bounded}% 压力雾<span>用户压力情境 · 非统计区间</span></span>
  </div>;
}
