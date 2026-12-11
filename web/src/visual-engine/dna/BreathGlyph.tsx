import { useId, useSyncExternalStore, type CSSProperties } from 'react';
import { useVisualState } from '../core/VisualState';
import { getPollutant } from '../../data/pollutants';
import type { VisualFrame, VisualStation } from '../types/visual.types';
import GlyphEncoder from './GlyphEncoder';
import './dna.css';

const visibilitySubscribers = new Set<() => void>();
const notifyVisibility = () => visibilitySubscribers.forEach(listener => listener());
function subscribeVisibility(listener: () => void) {
  if (typeof document === 'undefined') return () => {};
  if (!visibilitySubscribers.size) document.addEventListener('visibilitychange', notifyVisibility);
  visibilitySubscribers.add(listener);
  return () => { visibilitySubscribers.delete(listener); if (!visibilitySubscribers.size) document.removeEventListener('visibilitychange', notifyVisibility); };
}
const documentHidden = () => typeof document !== 'undefined' && document.hidden;

export interface BreathGlyphProps {
  station: VisualStation; frame?: VisualFrame; mini?: boolean;
  showCore?: boolean; showPulse?: boolean; showHalo?: boolean; showWind?: boolean; showMembrane?: boolean;
}

export function BreathGlyph({station, frame, mini = false, showCore = true, showPulse = true, showHalo = true, showWind = true, showMembrane = true}: BreathGlyphProps) {
  const state = useVisualState(), hidden = useSyncExternalStore(subscribeVisibility, documentHidden, () => false);
  const encoding = GlyphEncoder.encode(station, frame), id = useId().replace(/:/g, '');
  const pollutant = getPollutant(frame?.pollutant ?? state.selectedPollutant);
  const paused = state.animationPaused || state.reducedMotion || hidden || !showPulse || (mini && (state.visualMode !== 'dna' || state.page !== 'world'));
  const gradient = `bv-dna-gradient-${id}`;
  const style = {'--bv-glyph-period': `${encoding.period}s`, '--bv-glyph-scale': String(1 + encoding.amplitude), '--bv-glyph-color': encoding.color} as CSSProperties;
  return <svg viewBox="0 0 240 240" className={`bv-glyph${mini ? ' bv-glyph-mini' : ''}${paused ? ' bv-glyph-still' : ''}`} role="img" aria-label={`${station.name}空气指纹，${pollutant.label} ${station.value.toFixed(1)} ${pollutant.unit}，${station.stateLabel}`} data-signature-id={encoding.id} data-station-id={station.stationId} data-visual-time={frame?.horizon} data-pollutant={pollutant.id} data-motion={paused ? 'still' : 'breathing'} style={style}>
    <defs><radialGradient id={gradient}><stop offset="0" stopColor="#fcfff4" stopOpacity=".95"/><stop offset=".54" stopColor={encoding.color} stopOpacity=".15"/><stop offset="1" stopColor={encoding.color} stopOpacity=".60"/></radialGradient></defs>
    <circle className="bv-glyph-guide" cx="120" cy="120" r="108"/>
    {showHalo && encoding.haloOpacity > 0 && <circle className="bv-glyph-stress" cx="120" cy="120" r="106" fill="none" stroke="#abb7a0" strokeWidth={3 + encoding.haloOpacity * 32} opacity={encoding.haloOpacity} strokeDasharray="2 4"/>}
    {!mini && encoding.sampleTrace && <path className="bv-glyph-profile" d={encoding.sampleTrace} fill="none"/>}
    {showCore && <g className="bv-glyph-core"><path d={encoding.contour} fill={`url(#${gradient})`} stroke={encoding.color} strokeOpacity=".65" strokeWidth="1.1"/>{[.58, .79].map(scale => <path key={scale} d={encoding.contour} fill="none" stroke={encoding.color} strokeOpacity=".25" strokeWidth=".8" transform={`translate(${120 * (1 - scale)} ${120 * (1 - scale)}) scale(${scale})`}/>)}</g>}
    {showMembrane && encoding.globalRatio !== null && <circle className="bv-glyph-membrane" cx="120" cy="120" r={25 + encoding.globalRatio * 24} fill="none" stroke="#6e957e" strokeDasharray="2 4" strokeWidth="1" opacity=".65"/>}
    {showWind && encoding.windDirection !== null && encoding.windSpeed !== null && <g className="bv-glyph-wind" transform={`rotate(${encoding.windDirection} 120 120)`}><path d="M 120 21 L 120 9 M 116 14 L 120 9 L 124 14" fill="none" stroke="#6c8a74" strokeWidth="1.4" strokeLinecap="round"/></g>}
    {!mini && <g className="bv-glyph-value"><text x="120" y="119" textAnchor="middle">{station.value.toFixed(1)}</text><text x="120" y="139" textAnchor="middle" className="bv-glyph-unit">{pollutant.label} · {pollutant.unit}</text></g>}
    {mini && <circle cx="120" cy="120" r="4" fill={encoding.color}/>}
  </svg>;
}
export default BreathGlyph;
