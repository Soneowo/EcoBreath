import { useMemo, useState } from 'react';
import { Activity, Circle, Layers, ShieldQuestion, Wind } from 'lucide-react';
import type { ForecastDataset } from '../../data/types';
import { BREATH_MAPPING, deriveBreathSignature } from '../../domain/breathSignature';
import BreathGlyph from '../../components/BreathGlyph';
import './airDNA.css';

export interface AirDNAPanelProps {
  data: ForecastDataset;
  stationId: string;
  hour: number;
  stressPercent: number;
  reduced?: boolean;
}

export default function AirDNAPanel({ data, stationId, hour, stressPercent, reduced = false }: AirDNAPanelProps) {
  const signature = useMemo(() => deriveBreathSignature(data, stationId, hour, stressPercent), [data, stationId, hour, stressPercent]);
  const [core, setCore] = useState(true), [pulse, setPulse] = useState(true), [halo, setHalo] = useState(true);
  const [localReduced, setLocalReduced] = useState(false);
  const reducedMotion = reduced || localReduced;
  return <section className="dna-panel" aria-labelledby="dna-title">
    <header className="dna-heading">
      <div><span className="dna-kicker">03 / AIR DNA</span><h2 id="dna-title">一枚可以读懂的空气指纹</h2><p>{signature.sourceKind === 'OBSERVED' ? '形态来自按声明导入的观测序列，节律来自变化。' : '形态来自预测轨迹，节律来自变化。'}每一次呼吸，都可以追溯。</p></div>
      <span className={`dna-source dna-source-${signature.status}`}>{!signature.available ? '缺少当前数据' : signature.sourceKind === 'DEMO' ? 'DEMO · 示例预测' : signature.sourceKind === 'OBSERVED' ? 'OBSERVED · 声明的观测序列' : 'MODEL · 模型预测'}</span>
    </header>
    <div className="dna-main-grid">
      <div className="dna-specimen">
        <div className="dna-specimen-top"><span>{signature.stationName}</span><span>t + {hour} h</span></div>
        <BreathGlyph signature={signature} reduced={reducedMotion} showCore={core} showPulse={pulse} showHalo={halo}/>
        <div className="dna-trend-summary"><Activity size={15}/><span>{signature.trendText}</span></div>
        <p className="dna-state-note">{signature.stateReason}</p>
      </div>
      <div className="dna-mapping">
        <div className="dna-mapping-title"><span>DATA → FORM</span><strong>通道图例</strong></div>
        <label className={`dna-channel ${core ? 'dna-channel-on' : ''}`}><Circle size={17}/><span><strong>核心尺度</strong><small>PM2.5 → 半径 · 全站共用 {BREATH_MAPPING.pm25Range[0]}–{BREATH_MAPPING.pm25Range[1]} µg/m³ 标尺</small></span><input aria-label="显示核心尺度" type="checkbox" checked={core} disabled={!signature.channels.core.available} onChange={event => setCore(event.target.checked)}/></label>
        <label className={`dna-channel ${pulse ? 'dna-channel-on' : ''}`}><Activity size={17}/><span><strong>呼吸节律</strong><small>{signature.deltaPerHour === null ? '相邻时刻不完整 · 固定慢速' : `|变化率| → 周期 ${signature.visual.pulsePeriodSeconds.toFixed(1)} s`}{reducedMotion ? ' · 动态已减少' : ''}</small></span><input aria-label="显示呼吸节律" type="checkbox" checked={pulse} disabled={!signature.available} onChange={event => setPulse(event.target.checked)}/></label>
        <label className={`dna-channel ${halo && stressPercent > 0 ? 'dna-channel-on' : ''}`}><Layers size={17}/><span><strong>压力外环</strong><small>{stressPercent > 0 ? `±${stressPercent}% 用户压力设定 → 外环厚度` : '压力为 0% · 外环隐藏'} · 非统计区间</small></span><input aria-label="显示压力外环" type="checkbox" checked={halo} disabled={!signature.channels.halo.available} onChange={event => setHalo(event.target.checked)}/></label>
        <label className="dna-motion-control"><input aria-label="减少空气指纹动态" type="checkbox" checked={reducedMotion} disabled={reduced} onChange={event => setLocalReduced(event.target.checked)}/><span>减少动态</span><small>{reduced ? '全局已开启' : '保持相同数据和形态'}</small></label>
        <div className="dna-missing-channels">
          <div><ShieldQuestion size={16}/><strong>缺少依据的通道自动关闭</strong></div>
          <p><Wind size={13}/><span>风向 / 风速 / 空间方向</span><b>无可靠数据</b></p>
          <p><Layers size={13}/><span>Global–Local 双层分解</span><b>未接入</b></p>
          <p><ShieldQuestion size={13}/><span>统计不确定性</span><b>未校准</b></p>
          <small>解释权重不替代风数据或浓度分解；压力外环仅表达用户设定。</small>
        </div>
      </div>
    </div>
    <div className="dna-reading">
      <div><span>READ THE SIGNATURE</span><h3>从数值，到形态，再回到证据。</h3></div>
      <p>{signature.notes[0]}外围曲线沿 300° 展开 0–24 h，不暗示周期性循环。{!signature.visual.completeProfile && <strong> 当前序列不完整，外围连线已关闭，仅保留已有点。</strong>}</p>
      <p className="dna-boundary">{signature.sourceKind === 'DEMO' ? '当前指纹基于示例预测。' : signature.sourceKind === 'OBSERVED' ? '当前指纹是按数据声明导入的观测序列视觉编码；不表示未来预测，来源仍需核验。' : '当前指纹基于模型预测。'}呼吸状态是产品视觉判据，不是官方 AQI、污染来源或医学风险判断。</p>
    </div>
  </section>;
}
