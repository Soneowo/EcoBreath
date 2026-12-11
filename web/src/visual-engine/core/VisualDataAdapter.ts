import type { LabDataset, LabForecastPoint } from '../../data/schema-v2';
import { validateDataset } from '../../data/scenario';
import type { Explanation } from '../../data/types';
import type { EvidenceKind, VisualFrame, VisualState, VisualStation } from '../types/visual.types';
import { classifyBreathState } from './BreathStateClassifier';
import { availablePollutants, getPollutant, type PollutantId } from '../../data/pollutants';

const HOUR = 3_600_000;
const BOUNDS = [112.905, 27.955, 113.11, 28.21] as const;
const networkHorizons = new Set([1, 6, 12, 24, 48, 72]);
const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
interface DatasetIndex {
  first: number;
  points: Map<string, LabForecastPoint[]>;
  explanations: Map<string, Explanation>;
}
/** Weak ownership lets replaced imports be collected; indexes reference canonical records. */
const indexes = new WeakMap<LabDataset, DatasetIndex>();

function indexFor(data: LabDataset): DatasetIndex {
  const cached = indexes.get(data);
  if (cached) return cached;
  validateDataset(data);
  if (!['DEMO', 'MODEL', 'OBSERVED'].includes(data.meta.source_kind) || (data.meta.source_kind === 'DEMO') !== (data.meta.source === 'mock')) {
    throw new RangeError('视觉数据来源必须与经过验证的数值协议一致。');
  }
  const points = new Map(data.stations.map(station => [station.id, [] as LabForecastPoint[]]));
  for (const point of data.forecast) points.get(point.station_id)![point.horizon_h] = point;
  const explanations = new Map(data.explanations.map(record => [`${record.station_id}:${Date.parse(record.timestamp)}`, record]));
  const index = { first: Date.parse(data.meta.forecast_start), points, explanations };
  indexes.set(data, index);
  return index;
}

function readOptional(point: LabForecastPoint, names: readonly string[], range: readonly [number, number]): number | null {
  const record = point as unknown as Record<string, unknown>;
  for (const name of names) {
    const value = record[name];
    if (typeof value === 'number' && Number.isFinite(value) && value >= range[0] && value <= range[1]) return value;
  }
  return null;
}

function optionalAt(points: LabForecastPoint[], hour: number, names: readonly string[], range: readonly [number, number]): number | null {
  const lower = Math.floor(hour), a = readOptional(points[lower], names, range);
  if (Number.isInteger(hour)) return a;
  const b = readOptional(points[lower + 1], names, range);
  return a === null || b === null ? null : a + (b - a) * (hour - lower);
}

function concentrationAt(points: LabForecastPoint[], hour: number, pollutant:PollutantId='pm25'): number {
  const lower = Math.floor(hour), a = points[lower].pollutants[pollutant]!;
  return Number.isInteger(hour) ? a : a + (points[lower + 1].pollutants[pollutant]! - a) * (hour - lower);
}

function slopeAt(points: LabForecastPoint[], hour: number, pollutant:PollutantId='pm25'): { delta: number; previous: number | null } {
  const segment = Math.max(0, Math.min(23, Number.isInteger(hour) ? hour - 1 : Math.floor(hour)));
  return {
    delta: points[segment + 1].pollutants[pollutant]! - points[segment].pollutants[pollutant]!,
    previous: segment ? points[segment].pollutants[pollutant]! - points[segment - 1].pollutants[pollutant]! : null,
  };
}

/** Direction is circular: interpolate along the shortest arc, never through the opposite heading. */
function directionAt(points: LabForecastPoint[], hour: number): number | null {
  const lower = Math.floor(hour), names = ['windDirection', 'wind_direction'] as const;
  const a = readOptional(points[lower], names, [0, 360]);
  if (Number.isInteger(hour)) return a === null ? null : a % 360;
  const b = readOptional(points[lower + 1], names, [0, 360]);
  return a === null || b === null ? null : ((a + ((b - a + 540) % 360 - 180) * (hour - lower)) % 360 + 360) % 360;
}

function stablePhase(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4_294_967_296;
}

/** Explicit sample channels derive from the one dataset, never from another mock file. */
function sampleWeather(id: string, value: number, delta: number, hour: number) {
  const phase = stablePhase(id);
  return {
    windSpeed: 1.2 + 3.2 * clamp((value + Math.abs(delta) * 5) / 180),
    windDirection: ((phase * 360 + hour * 4 + delta * 2) % 360 + 360) % 360,
    temperature: 21 + 4 * Math.cos((hour - 6) / 24 * Math.PI * 2) + value / 180 * 2,
    humidity: clamp(48 + value * .22 - delta * .5, 0, 100),
  };
}

export function createVisualFrame(state: VisualState): VisualFrame {
  const { data } = state, index = indexFor(data);
  if (!Number.isFinite(state.selectedTime) || state.selectedTime < -24 || state.selectedTime > 24) throw new RangeError('全局视觉时间必须在 −24…24h 内。');
  if (!networkHorizons.has(state.selectedHorizon)) throw new RangeError('信息窗口仅支持 1、6、12、24、48、72h。');
  if (state.selectedPollutant !== 'pm25' && !availablePollutants(data).includes(state.selectedPollutant)) throw new RangeError('当前数据没有该污染物的完整逐时序列。');
  if (!Number.isFinite(state.stressPercent) || state.stressPercent < 0 || state.stressPercent > 40) throw new RangeError('压力情境必须在 0–40% 内。');
  const history = state.selectedTime < 0, isMock = data.meta.source_kind === 'DEMO';
  // The number-valued frame contract cannot represent unavailable history. Reject explicitly.
  if (history && (!isMock || !state.demoChannels)) throw new RangeError('未提供真实历史记录；仅开启 DEMO 示例通道时可显示样例回放，其余历史回放不可用。');
  const sampleHour = history ? state.selectedTime + 24 : state.selectedTime;
  const timestamp = new Date(index.first + state.selectedTime * HOUR).toISOString();
  const sampleTimestamp = new Date(index.first + sampleHour * HOUR).toISOString();
  const sampleChannels = isMock && state.demoChannels;
  const nearestExplanationHour = Math.round(sampleHour);
  const explanationTimestamp = index.first + nearestExplanationHour * HOUR;
  const values = data.stations.map(station => concentrationAt(index.points.get(station.id)!, sampleHour,state.selectedPollutant));
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const missing = new Set<string>();
  const stations: VisualStation[] = data.stations.map((station, stationIndex) => {
    const points = index.points.get(station.id)!, value = values[stationIndex];
    const slope = slopeAt(points, sampleHour,state.selectedPollutant);
    const weather = sampleChannels ? sampleWeather(station.id, concentrationAt(points,sampleHour), slopeAt(points,sampleHour).delta, sampleHour) : {
      windSpeed: optionalAt(points, sampleHour, ['windSpeed', 'wind_speed'], [0, 150]),
      windDirection: directionAt(points, sampleHour),
      humidity: optionalAt(points, sampleHour, ['humidity'], [0, 100]),
      temperature: optionalAt(points, sampleHour, ['temperature'], [-100, 80]),
    };
    if (weather.windSpeed === null || weather.windDirection === null) missing.add('wind');
    if (weather.humidity === null) missing.add('humidity');
    if (weather.temperature === null) missing.add('temperature');
    let globalComponent = sampleChannels ? mean : optionalAt(points, sampleHour, ['globalComponent', 'global_component'], [0, Number.MAX_VALUE]);
    let localComponent = sampleChannels ? value - mean : optionalAt(points, sampleHour, ['localComponent', 'local_component'], [-Number.MAX_VALUE, Number.MAX_VALUE]);
    if (globalComponent === null || localComponent === null || !Number.isFinite(globalComponent + localComponent) || Math.abs(globalComponent + localComponent - value) > 1e-6 * Math.max(1, value)) {
      globalComponent = null; localComponent = null; missing.add('globalLocal');
    }
    const explanation = index.explanations.get(`${station.id}:${explanationTimestamp}`);
    const weights = explanation ? Object.fromEntries(explanation.groups.map(group => [group.name, group.value])) : {};
    if (!explanation) missing.add('information');
    const classified = state.selectedPollutant==='pm25'?classifyBreathState({ value, deltaPerHour: slope.delta, previousDeltaPerHour: slope.previous, windSpeed: weather.windSpeed, weatherSource: sampleChannels ? 'illustrative' : weather.windSpeed === null ? 'missing' : 'declared' }):{state:Math.abs(slope.delta)<.1?'SMOOTH' as const:slope.delta>0?'ACCUMULATING' as const:'RECOVERING' as const,label:Math.abs(slope.delta)<.1?'变化平稳':slope.delta>0?'浓度上升':'浓度下降'};
    return {
      stationId: station.id, name: station.name, lat: station.lat, lon: station.lon, x: station.x, y: station.y,
      value, observed: data.meta.source_kind === 'OBSERVED' ? value : null,
      predicted: data.meta.source_kind === 'OBSERVED' ? null : value, deltaPerHour: slope.delta,
      ...weather, globalComponent, localComponent,
      uncertaintyProxy: state.stressPercent / 40,
      informationValue: explanation ? Math.max(...explanation.groups.map(group => group.value)) : null,
      weights, state: classified.state, stateLabel: classified.label,
    };
  });
  const selected = stations.find(station => station.stationId === state.selectedStation);
  if (!selected) throw new RangeError('所选视觉站点不在当前数据中。');
  missing.add('calibratedUncertainty'); missing.add('informationLag'); missing.add('informationStability');
  if (!sampleChannels) missing.add('history');
  const evidence: EvidenceKind[] = [isMock ? 'DEMO' : data.meta.source_kind === 'MODEL' ? 'MODEL FORECAST' : 'REAL DATA', 'INTERPOLATED'];
  if (sampleChannels) evidence.push('ILLUSTRATIVE');
  if (history) evidence.push('SIMULATED');
  if (state.uncertaintyMode === 'stress' && state.stressPercent > 0) evidence.push('STRESS TEST');
  return {
    timestamp, horizon: state.selectedTime, networkHorizon: state.selectedHorizon, pollutant: state.selectedPollutant, stations, selected,
    field: { bounds: BOUNDS, method: `${getPollutant(state.selectedPollutant).label} 站点数值连续空间插值；不是逐网格真实预测。`, min: Math.min(...values), max: Math.max(...values), mean, trend: stations.reduce((sum, station) => sum + station.deltaPerHour, 0) / stations.length },
    futures: state.futureBranches, sensing: state.sensing,
    metadata: {
      sourceType: data.meta.source_kind, isMock, temporalMode: history ? 'history' : state.selectedTime === 0 ? 'now' : 'future',
      interpolationMethod: `浓度在原逐时端点间线性插值；空间连续场采用站点插值编码。${Number.isInteger(sampleHour) ? '当前为原逐时端点。' : '当前为逐时端点间的插值时刻。'}`,
      uncertaintyMethod: `用户设定 ±${state.stressPercent}% 压力情境；视觉代理为设定值 / 40，不是概率、方差或校准区间。关闭叠层不修改该设定。`,
      decompositionMethod: sampleChannels ? 'ILLUSTRATIVE：同一帧全部节点均值 G_demo(t) + 本站残差 C_i−G_demo；可含负残差，精确重构样例浓度。不是科研模型背景分解。' : missing.has('globalLocal') ? '未提供完整有效的 Global–Local 分解，通道隐藏；解释占比不替代浓度分解。' : '展示导入声明的 globalComponent/localComponent，并核对逐时重构；模型与方法未经独立验证。',
      weatherMethod: sampleChannels ? 'ILLUSTRATIVE：示例风、温湿度由 canonical PM2.5、变化率、原序列时刻与节点 ID 确定性编码生成，不是观测或气象模型输出。' : '仅读取导入记录明确提供的有效风速/方向/温湿度；缺字段保持 null，不生成正式气象；来源声明未经独立核验。',
      historyMethod: history ? `DEMO 样例回放：显示示例时刻 ${timestamp}，引用原 canonical 序列 ${sampleTimestamp}（原 +${sampleHour}h）。没有真实历史观测、事件或回测，不改变原数据时间。` : sampleChannels ? '真实历史尚未接入；仅开启 DEMO 示例通道时允许明确标记的 canonical 样例序列回放。' : '未提供历史记录；负时间回放不可用。',
      networkMethod: `读取当前帧最近完整逐时记录（原 +${nearestExplanationHour}h）的解释占比；informationValue 为最大占比，不是信息增益。${isMock ? '当前为人工示例权重。' : '按文件声明展示，未独立验证。'}${state.selectedHorizon > 24 ? `${state.selectedHorizon}h 仅信息窗口示意，不增加或外推浓度。` : `${state.selectedHorizon}h 为网络展示窗口。`}未提供 lead-lag、方向或稳定性。`,
      missingChannels: [...missing], evidence, datasetLabel: data.meta.dataset_label,
    },
  };
}
