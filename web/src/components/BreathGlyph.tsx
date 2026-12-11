import { useId, type CSSProperties } from 'react';
import type { BreathSignature } from '../domain/breathSignature';
import '../features/airDNA/airDNA.css';

export interface BreathGlyphProps {
  signature: BreathSignature;
  reduced?: boolean;
  compact?: boolean;
  showCore?: boolean;
  showPulse?: boolean;
  showHalo?: boolean;
}

/** Every contour, pulse and pressure halo is derived by breathSignature.ts. */
export default function BreathGlyph({ signature, reduced = false, compact = false, showCore = true, showPulse = true, showHalo = true }: BreathGlyphProps) {
  const id = useId().replaceAll(':', '');
  const { visual } = signature;
  const animated = showPulse && !reduced && signature.available;
  const style = {
    '--breath-period': `${visual.pulsePeriodSeconds}s`,
    '--breath-expansion': String(1 + visual.pulseAmplitude),
  } as CSSProperties;
  return <svg
    className={`breath-glyph ${compact ? 'breath-compact' : ''} ${reduced ? 'breath-reduced' : ''}`}
    viewBox="0 0 360 360" role="img" aria-labelledby={`breath-title-${id} breath-desc-${id}`} style={style}
    data-breath-state={signature.state} data-motion={animated ? 'breathing' : 'still'}
  >
    <title id={`breath-title-${id}`}>{`${signature.stationName}的空气指纹 · ${signature.stateLabel}`}</title>
    <desc id={`breath-desc-${id}`}>{signature.pm25 === null ? '没有有效数据' : `PM2.5 ${signature.pm25} 微克每立方米`}。数据声明：{signature.sourceKind}。{signature.trendText}。{signature.stressPercent > 0 ? `外环表示用户设定的正负 ${signature.stressPercent}% 压力情境，并非统计区间。` : '压力设定为零，无压力外环。'}{reduced ? '减少动态已开启。' : ''}</desc>
    <defs>
      <radialGradient id={`breath-fill-${id}`} cx="36%" cy="30%" r="78%">
        <stop offset="0" stopColor="#ecf8d1"/>
        <stop offset="0.42" stopColor="#c3e9b0"/>
        <stop offset="0.78" stopColor="#74c4a9"/>
        <stop offset="1" stopColor="#2b917b"/>
      </radialGradient>
      <radialGradient id={`breath-halo-${id}`}>
        <stop offset="0.72" stopColor="#9ebcbb" stopOpacity="0"/>
        <stop offset="1" stopColor="#bed1cf" stopOpacity={visual.haloOpacity}/>
      </radialGradient>
      <filter id={`breath-soft-${id}`} x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>
    {showHalo && signature.channels.halo.available && <g className="breath-stress-halo">
      <circle cx="180" cy="180" r={visual.haloRadius + visual.haloWidth / 2} fill={`url(#breath-halo-${id})`}/>
      <circle cx="180" cy="180" r={visual.haloRadius} fill="none" stroke="#789c9b" strokeWidth={visual.haloWidth} opacity={visual.haloOpacity} filter={`url(#breath-soft-${id})`}/>
      <circle cx="180" cy="180" r={visual.haloRadius} fill="none" stroke="#6b9293" strokeWidth="0.8" strokeDasharray="2 6" opacity="0.48"/>
    </g>}
    {showCore && <g className="breath-profile" aria-hidden="true">
      <path d="M 114 294.32 A 132 132 0 1 1 246 294.32" fill="none" stroke="#dbe7e3" strokeWidth="0.7" strokeDasharray="2 5"/>
      {visual.profilePath && <path d={visual.profilePath} fill="none" stroke="#6b9690" strokeWidth="1.5" strokeLinejoin="round"/>}
      {visual.samples.map(sample => <circle key={sample.hour} cx={sample.x} cy={sample.y} r={sample.hour % 6 === 0 ? 2.4 : 1.3} fill="#749b92" opacity={sample.hour === signature.hour ? 0.2 : 0.7}/>)}
      {visual.selectedSample && <g>
        <line x1="180" y1="180" x2={visual.selectedSample.x} y2={visual.selectedSample.y} stroke="#608d82" strokeWidth="0.65" strokeDasharray="2 5" opacity="0.4"/>
        <circle cx={visual.selectedSample.x} cy={visual.selectedSample.y} r="6.6" fill="#f7fbf5" stroke="#789e92" strokeWidth="1"/>
        <circle cx={visual.selectedSample.x} cy={visual.selectedSample.y} r="2.3" fill="#245f51"/>
      </g>}
      {!compact && <g className="breath-hour-labels">
        <text x="101" y="313" textAnchor="middle">0 h</text>
        <text x="259" y="313" textAnchor="middle">24 h</text>
        <text x="180" y="18" textAnchor="middle">24 h · TRAJECTORY</text>
      </g>}
    </g>}
    {signature.available && showCore && <g className={`breath-body ${animated ? 'breath-body-animated' : ''}`}>
      <path d={visual.corePath} fill={`url(#breath-fill-${id})`} fillOpacity="0.88" stroke="#469e82" strokeWidth="1.15"/>
      {visual.innerContourPaths.map((path, index) => <path key={index} d={path} fill="none" stroke={index === 0 ? '#fcfff0' : '#f1ffe5'} strokeWidth={index === 0 ? 1.7 : 1.1} opacity={0.7 - index * 0.13}/>)}
      <path d={visual.corePath} fill="none" stroke="#fafde7" strokeWidth="0.6" strokeDasharray="2 6" opacity="0.65"/>
    </g>}
    {signature.available && showPulse && <circle className={animated ? 'breath-pulse-ring' : ''} cx="180" cy="180" r={visual.coreRadius + 8} fill="none" stroke="#70ad92" strokeWidth="0.6" opacity="0.4" aria-hidden="true"/>}
    <g className="breath-core-label" aria-hidden="true">
      <text x="180" y="164" textAnchor="middle" className="breath-value">{signature.pm25 === null ? '—' : Math.round(signature.pm25)}</text>
      <text x="180" y="187" textAnchor="middle" className="breath-unit">PM2.5 · µg/m³</text>
      <text x="180" y="213" textAnchor="middle" className="breath-state">{signature.stateLabel}</text>
    </g>
    {!compact && <text x="180" y="342" textAnchor="middle" className="breath-caption">{signature.available ? signature.sourceKind : 'NO DATA'} · {signature.stressPercent > 0 && showHalo ? `±${signature.stressPercent}% PRESSURE` : 'BREATH SIGNATURE'}</text>}
  </svg>;
}
