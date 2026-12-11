import { useEffect, useRef } from 'react';
import { useVisualTelemetry } from '../core/VisualRuntime';
import { getPollutant } from '../../data/pollutants';
import { useVisualFrame } from '../core/VisualState';
import type { AirTerrain } from './AirTerrain';
import './terrain.css';

/** React owns only the canvas mount; AirTerrain owns geometry, drawing and the shared clock. */
export default function TerrainFallbackCanvas({ terrain, active = true }: { terrain: AirTerrain | null; active?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useVisualTelemetry();
  useEffect(() => { terrain?.setFallbackCanvas(canvas.current); return () => terrain?.setFallbackCanvas(null); }, [terrain]);
  const diagnostic = terrain?.getDiagnostics();
  const frame = useVisualFrame(), pollutant = getPollutant(frame.pollutant);
  return <div className="bv-terrain-fallback" hidden={!active} data-terrain-fallback={diagnostic?.fallback ? 'active' : 'hidden'}>
    <canvas ref={canvas} hidden aria-label={`${pollutant.label} 地理对齐的 2.5D 浓度地形，视觉高度不是实测高度`}/>
    {diagnostic?.fallback && <div className="bv-terrain-fallback-caption"><span>2.5D CONCENTRATION TERRAIN</span><small>{diagnostic.fallbackReason} · 与真实地图地理对齐</small></div>}
  </div>;
}
export { TerrainFallbackCanvas };
