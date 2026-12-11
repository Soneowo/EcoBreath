import { stationZone } from '../../data/regions';
import type { Station } from '../../data/types';
import { getPollutant, type PollutantId } from '../../data/pollutants';
import { windVector } from '../field/WindField';
import type { PerformanceBudget, VisualFrame, VisualStation } from '../types/visual.types';

export type MicroscopeDepth = 'city' | 'district' | 'station' | 'particle';
export const MICROSCOPE_MAPPING = Object.freeze({concentrationMaximum: 180, changeMaximum: 20, windMaximum: 8,
  particles: {HIGH: 540, MEDIUM: 320, LOW: 120}, period: [8, 3] as const,
  amplitude: [.012, .045] as const, symbolRadius: [3.5, 8.5] as const, signatureRadius: [.12, .37] as const,
  driftMaximum: .048, negative: '#779da6', positive: '#b99d6c'});
export interface MicroscopeEncoding {
  concentration: number; particleCount: number; color: string; pulsePeriod: number; pulseAmplitude: number;
  directionX: number; directionY: number; directionalSpeed: number; windAvailable: boolean;
  humidityOpacity: number | null; temperatureTint: number | null; globalRatio: number | null;
  signedResidual: number | null; sourceId: string; seed: number; notes: string[];
  symbolRadiusMin: number; symbolRadiusMax: number; signatureRadius: number;
}
const clamp = (value: number) => Math.max(0, Math.min(1, value));
export function microscopeSeed(id: string) {
  let seed = 2166136261;
  for (let index = 0; index < id.length; index++) seed = Math.imul(seed ^ id.charCodeAt(index), 16777619);
  return seed >>> 0;
}
export function encodeMicroscope(station: VisualStation, budget: PerformanceBudget, pollutant: PollutantId = 'pm25'): MicroscopeEncoding {
  if (!Number.isFinite(station.value) || station.value < 0 || !Number.isFinite(station.deltaPerHour) || !Number.isFinite(budget.particles) || budget.particles < 0) throw new RangeError('显微编码需要有效浓度、变化率和性能预算。');
  const level = clamp(station.value / MICROSCOPE_MAPPING.concentrationMaximum), change = clamp(Math.abs(station.deltaPerHour) / MICROSCOPE_MAPPING.changeMaximum);
  const vector = windVector(station.windDirection, station.windSpeed);
  const hasComponents = station.globalComponent !== null && station.localComponent !== null && Number.isFinite(station.globalComponent) && Number.isFinite(station.localComponent);
  const denominator = hasComponents ? Math.abs(station.globalComponent!) + Math.abs(station.localComponent!) : 0;
  const capacity = Math.min(MICROSCOPE_MAPPING.particles[budget.tier], Math.floor(budget.particles));
  return {concentration: station.value, particleCount: Math.round(level * capacity), color: level > .5 ? '#ac9870' : level > .3 ? '#94a974' : '#82a58a',
    symbolRadiusMin: MICROSCOPE_MAPPING.symbolRadius[0], symbolRadiusMax: MICROSCOPE_MAPPING.symbolRadius[1],
    signatureRadius: MICROSCOPE_MAPPING.signatureRadius[0] + level * (MICROSCOPE_MAPPING.signatureRadius[1] - MICROSCOPE_MAPPING.signatureRadius[0]),
    pulsePeriod: MICROSCOPE_MAPPING.period[0] + change * (MICROSCOPE_MAPPING.period[1] - MICROSCOPE_MAPPING.period[0]),
    pulseAmplitude: MICROSCOPE_MAPPING.amplitude[0] + change * (MICROSCOPE_MAPPING.amplitude[1] - MICROSCOPE_MAPPING.amplitude[0]),
    directionX: vector.x, directionY: vector.y, directionalSpeed: vector.available ? clamp(vector.speed / MICROSCOPE_MAPPING.windMaximum) * MICROSCOPE_MAPPING.driftMaximum : 0, windAvailable: vector.available,
    humidityOpacity: typeof station.humidity === 'number' && Number.isFinite(station.humidity) && station.humidity >= 0 && station.humidity <= 100 ? station.humidity / 100 * .16 : null,
    temperatureTint: typeof station.temperature === 'number' && Number.isFinite(station.temperature) ? clamp((station.temperature + 10) / 50) : null,
    globalRatio: hasComponents ? denominator ? clamp(Math.abs(station.globalComponent!) / denominator) : 0 : null,
    signedResidual: hasComponents ? Math.max(-1, Math.min(1, station.localComponent! / MICROSCOPE_MAPPING.concentrationMaximum)) : null,
    sourceId: station.stationId, seed: microscopeSeed(station.stationId),
    notes: [`符号数量编码 ${getPollutant(pollutant).label} 浓度；五项共用 0–180 µg/m³ 的视觉尺度，不是真实颗粒个数、尺寸、轨迹或 AQI。`,
      '位置与 3.5–8.5px 双膜符号大小由站点 ID 确定性排布；中央签名球半径随浓度变化，均为抽象几何而非物理粒径。',
      '呼吸周期由变化率编码，没有独立模拟、随机装饰数据或额外时钟。',
      '方向只在有效风字段存在时移动；气象来向转换为画面去向，不等于污染传输证据。',
      '湿度控制低对比背景纹理，温度控制轻微色调；缺失时隐藏。',
      '背景/残差外膜由既有 G/R 数值编码；负残差保留蓝色，不能当作负空气浓度。',
      '全部为 Data-driven visual metaphor；不涉及 CFD、粒径分布、显微观测或真实微观物理模拟。'],
  };
}

/** Aggregate only canonical frame values; the zone is a display study area, not an administrative measurement. */
export function microscopeSites(frame: VisualFrame, depth: MicroscopeDepth, sources?: readonly Station[]): VisualStation[] {
  const zoneOf = (site: VisualStation) => stationZone(sources?.find(source => source.id === site.stationId) ?? {...site, id: site.stationId, supported_activities: ['commute']});
  return depth === 'city' ? frame.stations : depth === 'district' ? frame.stations.filter(site => zoneOf(site) === zoneOf(frame.selected)) : [frame.selected];
}
export function microscopeStation(frame: VisualFrame, depth: MicroscopeDepth, sources?: readonly Station[]): {station: VisualStation; count: number; scope: string} {
  if (depth === 'station' || depth === 'particle') return {station: frame.selected, count: 1, scope: frame.selected.name};
  const selectedZone = stationZone(sources?.find(source => source.id === frame.selected.stationId) ?? {...frame.selected, id: frame.selected.stationId, supported_activities: ['commute']});
  const sites = microscopeSites(frame, depth, sources);
  if (!sites.length) throw new RangeError('显微聚合需要当前片区有可用节点。');
  const mean = (pick: (station: VisualStation) => number) => sites.reduce((sum, site) => sum + pick(site), 0) / sites.length;
  const optionalMean = (pick: (station: VisualStation) => number | null) => sites.every(site => pick(site) !== null && Number.isFinite(pick(site))) ? mean(site => pick(site)!) : null;
  const completeWind = sites.every(site => windVector(site.windDirection, site.windSpeed).available);
  const vectors = sites.map(site => windVector(site.windDirection, site.windSpeed));
  // Speed-weighted vector mean; cancellation leaves direction missing rather than inventing one.
  const meanX = completeWind ? vectors.reduce((sum, vector) => sum + vector.x * vector.speed, 0) / vectors.length : 0;
  const meanY = completeWind ? vectors.reduce((sum, vector) => sum + vector.y * vector.speed, 0) / vectors.length : 0;
  const windLength = Math.hypot(meanX, meanY);
  const station: VisualStation = {...frame.selected, stationId: depth === 'city' ? 'CITY' : `AREA-${selectedZone}`, name: depth === 'city' ? '全域节点均值' : `${selectedZone} 展示片区均值`,
    value: mean(site => site.value), deltaPerHour: mean(site => site.deltaPerHour), lat: mean(site => site.lat), lon: mean(site => site.lon),
    observed: optionalMean(site => site.observed), predicted: optionalMean(site => site.predicted), globalComponent: optionalMean(site => site.globalComponent), localComponent: optionalMean(site => site.localComponent),
    humidity: optionalMean(site => site.humidity), temperature: optionalMean(site => site.temperature),
    windSpeed: completeWind ? windLength : null, windDirection: completeWind && windLength > 1e-8 ? ((Math.atan2(-meanX, meanY) * 180 / Math.PI) % 360 + 360) % 360 : null};
  return {station, count: sites.length, scope: depth === 'city' ? '全域参考节点均值' : '所选展示片区节点均值'};
}
