import type { DataSource, ForecastDataset, ForecastPoint } from '../data/types';
import type { LabStatus, SourceKind } from '../data/schema-v2';

/** One mapping for all sites and times; visual scaling never changes with selection. */
export const BREATH_MAPPING = Object.freeze({
  pm25Range: [0, 180] as const,
  changeRateRange: [0, 20] as const,
  coreRadiusRange: [53, 106] as const,
  pulsePeriodRangeSeconds: [8, 2.4] as const,
  pulseAmplitudeRange: [0.015, 0.055] as const,
  profileRadiusRange: [132, 154] as const,
  haloRadius: 168,
  haloWidthRange: [0, 17] as const,
  haloOpacityRange: [0, 0.24] as const,
  stressPercentRange: [0, 40] as const,
  quietSlope: 2,
  smoothMaximum: 35,
  highStressMinimum: 90,
  contourInfluence: 0.45,
  contourFractions: [0.34, 0.56, 0.78] as const,
});

export type BreathState = 'smooth' | 'accumulating' | 'high_stress' | 'recovering' | 'changing' | 'unavailable';
export type BreathChannelName = 'core' | 'pulse' | 'halo' | 'direction' | 'wind' | 'globalLocal' | 'uncertainty';
export interface BreathChannel {
  available: boolean;
  source: DataSource | 'user_setting' | 'missing';
  status: 'available' | 'disabled';
  reason: string;
}
export interface BreathSample {
  hour: number;
  pm25: number;
  normalized: number;
  angleDegrees: number;
  x: number;
  y: number;
}
export interface BreathSignature {
  stationId: string;
  stationName: string;
  source: DataSource;
  /** Declared provenance is separate from the numerical engine's mock/model field. */
  sourceKind: SourceKind;
  dataStatus: LabStatus;
  status: 'demo' | 'model' | 'unavailable';
  available: boolean;
  hour: number;
  timestamp: string | null;
  pm25: number | null;
  deltaPerHour: number | null;
  derivativeDirection: 'backward' | 'forward' | null;
  state: BreathState;
  stateLabel: string;
  stateReason: string;
  trendText: string;
  stressPercent: number;
  channels: Record<BreathChannelName, BreathChannel>;
  visual: {
    coreRadius: number;
    corePath: string;
    innerContourPaths: string[];
    pulsePeriodSeconds: number;
    pulseAmplitude: number;
    haloRadius: number;
    haloWidth: number;
    haloOpacity: number;
    profilePath: string;
    selectedSample: BreathSample | null;
    samples: BreathSample[];
    completeProfile: boolean;
  };
  notes: string[];
}

const HOUR_MS = 3_600_000;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const normalize = (value: number, range: readonly [number, number]) => clamp((value - range[0]) / (range[1] - range[0]), 0, 1);
const map = (position: number, range: readonly [number, number]) => range[0] + position * (range[1] - range[0]);
const format = (value: number) => value.toFixed(2);

function polar(radius: number, angle: number) {
  const radians = angle * Math.PI / 180;
  return { x: 180 + radius * Math.cos(radians), y: 180 + radius * Math.sin(radians) };
}

/** Smooth, closed geometry through the actual trajectory's radial encodings. */
function closedContour(radii: number[]): string {
  const points = radii.map((radius, index) => polar(radius, -90 + index * 360 / radii.length));
  let path = `M ${format(points[0].x)} ${format(points[0].y)}`;
  for (let index = 0; index < points.length; index++) {
    const previous = points[(index + points.length - 1) % points.length];
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const after = points[(index + 2) % points.length];
    path += ` C ${format(current.x + (next.x - previous.x) / 6)} ${format(current.y + (next.y - previous.y) / 6)} ${format(next.x - (after.x - current.x) / 6)} ${format(next.y - (after.y - current.y) / 6)} ${format(next.x)} ${format(next.y)}`;
  }
  return `${path} Z`;
}

function goodPoint(point: ForecastPoint | undefined): point is ForecastPoint {
  return !!point && Number.isFinite(point.pollutants.pm25) && point.pollutants.pm25 >= 0 && Number.isFinite(Date.parse(point.timestamp));
}

function stateOf(value: number | null, delta: number | null, previousDelta: number | null): [BreathState, string, string] {
  if (value === null) return ['unavailable', '暂无指纹', '当前时刻缺少有效 PM2.5 数据。'];
  if (value >= BREATH_MAPPING.highStressMinimum) return ['high_stress', '高压', `当前浓度达到视觉状态阈值 ${BREATH_MAPPING.highStressMinimum} µg/m³；这是产品状态，非官方预警。`];
  if (delta !== null && previousDelta !== null && delta > BREATH_MAPPING.quietSlope && previousDelta > BREATH_MAPPING.quietSlope) {
    return ['accumulating', '累积', '连续两个相邻小时数值上升；仅描述序列，不推断污染来源。'];
  }
  if (delta !== null && previousDelta !== null && delta < -BREATH_MAPPING.quietSlope && previousDelta < -BREATH_MAPPING.quietSlope) {
    return ['recovering', '恢复', '连续两个相邻小时数值下降；仅描述趋势，不表示已达到安全水平。'];
  }
  if (value <= BREATH_MAPPING.smoothMaximum && delta !== null && Math.abs(delta) <= BREATH_MAPPING.quietSlope) {
    return ['smooth', '舒缓', '低于视觉映射阈值且相邻小时变化较小；不等于医学意义的安全。'];
  }
  return ['changing', '平稳变化', delta === null ? '相邻时刻数据不完整，使用固定慢速呼吸。' : '当前序列未满足持续累积或持续恢复判据。'];
}

/** Derive all semantic and visual channels outside React; no wind or G/R is invented. */
export function deriveBreathSignature(data: ForecastDataset, stationId: string, hour: number, stressPercent: number): BreathSignature {
  if (!Number.isFinite(stressPercent) || stressPercent < 0 || stressPercent > 40) throw new RangeError('压力设定必须在 0–40% 之间。');
  const meta = data.meta as ForecastDataset['meta'] & { source_kind?: unknown; status?: unknown };
  const sourceKind: SourceKind = typeof meta.source_kind === 'string' && ['DEMO', 'MODEL', 'OBSERVED'].includes(meta.source_kind) ? meta.source_kind as SourceKind : data.meta.source === 'mock' ? 'DEMO' : 'MODEL';
  const dataStatus: LabStatus = typeof meta.status === 'string' && ['demonstration', 'computed', 'observed'].includes(meta.status) ? meta.status as LabStatus : sourceKind === 'DEMO' ? 'demonstration' : sourceKind === 'OBSERVED' ? 'observed' : 'computed';
  const station = data.stations.find(item => item.id === stationId);
  const records = data.forecast.filter(item => item.station_id === stationId);
  const byHour = new Map<number, ForecastPoint>();
  const duplicateHours = new Set<number>();
  for (const record of records) {
    if (byHour.has(record.horizon_h)) duplicateHours.add(record.horizon_h);
    byHour.set(record.horizon_h, record);
  }
  const at = (index: number): ForecastPoint | undefined => {
    if (!Number.isInteger(index) || index < 0 || index > 24) return undefined;
    const point = byHour.get(index);
    const expected = Date.parse(data.meta.forecast_start) + index * HOUR_MS;
    return !duplicateHours.has(index) && goodPoint(point) && Date.parse(point.timestamp) === expected ? point : undefined;
  };
  const validHour = Number.isInteger(hour) && hour >= 0 && hour <= 24;
  const point = station && validHour ? at(hour) : undefined;
  const current = point?.pollutants.pm25 ?? null;
  const previous = point ? at(hour - 1) : undefined;
  const next = point ? at(hour + 1) : undefined;
  const beforePrevious = previous ? at(hour - 2) : undefined;
  const delta = current === null ? null : previous ? current - previous.pollutants.pm25 : next ? next.pollutants.pm25 - current : null;
  const previousDelta = previous && beforePrevious ? previous.pollutants.pm25 - beforePrevious.pollutants.pm25 : null;
  const derivativeDirection = previous ? 'backward' as const : next ? 'forward' as const : null;
  const [state, stateLabel, stateReason] = stateOf(current, delta, previousDelta);
  const normalizedCurrent = current === null ? 0 : normalize(current, BREATH_MAPPING.pm25Range);
  const normalizedChange = delta === null ? 0 : normalize(Math.abs(delta), BREATH_MAPPING.changeRateRange);
  const coreRadius = current === null ? 0 : map(normalizedCurrent, BREATH_MAPPING.coreRadiusRange);
  const stressFraction = normalize(stressPercent, BREATH_MAPPING.stressPercentRange);
  const samples: BreathSample[] = [];
  let completeProfile = true;
  for (let index = 0; index <= 24; index++) {
    const item = at(index);
    if (!item) { completeProfile = false; continue; }
    const normalized = normalize(item.pollutants.pm25, BREATH_MAPPING.pm25Range);
    const angleDegrees = -240 + index / 24 * 300;
    samples.push({ hour: index, pm25: item.pollutants.pm25, normalized, angleDegrees, ...polar(map(normalized, BREATH_MAPPING.profileRadiusRange), angleDegrees) });
  }
  // Incomplete data never becomes a fabricated smooth connecting curve.
  const profilePath = completeProfile ? samples.map((sample, index) => `${index ? 'L' : 'M'} ${format(sample.x)} ${format(sample.y)}`).join(' ') : '';
  const shapeRadii = Array.from({ length: 24 }, (_, index) => {
    const item = at(index);
    const encoded = completeProfile && item ? normalize(item.pollutants.pm25, BREATH_MAPPING.pm25Range) : normalizedCurrent;
    return coreRadius * (1 + (encoded - normalizedCurrent) * BREATH_MAPPING.contourInfluence);
  });
  const channel = (available: boolean, source: BreathChannel['source'], reason: string): BreathChannel => ({ available, source, status: available ? 'available' : 'disabled', reason });
  const channels: BreathSignature['channels'] = {
    core: channel(current !== null, current !== null ? data.meta.source : 'missing', current !== null ? '核心半径映射当前 PM2.5；全部站点共用 0–180 µg/m³ 的固定显示标尺。' : '没有有效数据，核心隐藏。'),
    pulse: channel(delta !== null, delta !== null ? data.meta.source : 'missing', delta !== null ? '脉动周期映射相邻小时变化率绝对值；变化越快，周期越短。' : '缺少完整相邻时刻，保持固定慢速；没有推断变化率。'),
    halo: channel(stressPercent > 0, 'user_setting', stressPercent > 0 ? `外环仅映射用户设定的 ±${stressPercent}% 压力情境，不表示真实误差区间。` : '压力设定为 0%，不显示压力外环。'),
    direction: channel(false, 'missing', '当前数据没有经过验证的空间梯度，隐藏方向性。'),
    wind: channel(false, 'missing', '当前数据没有风向或风速观测，禁用定向粒子。'),
    globalLocal: channel(false, 'missing', '没有真实 G(t) / Rᵢ(t) 分解，隐藏双层背景/局地通道。解释权重不能代替浓度分解。'),
    uncertainty: channel(false, 'missing', '没有校准残差、分位数或集合预测，不显示统计不确定性。'),
  };
  const trendText = delta === null ? '相邻时刻不完整 · 固定慢速' : `${derivativeDirection === 'forward' ? sourceKind === 'OBSERVED' ? '相邻下一' : '接下来' : '过去'} 1 小时${delta > 0 ? '上升' : delta < 0 ? '下降' : '持平'} ${Math.abs(delta).toFixed(1)} µg/m³`;
  return {
    stationId, stationName: station?.name ?? stationId, source: data.meta.source, sourceKind, dataStatus,
    status: current === null ? 'unavailable' : data.meta.source === 'mock' ? 'demo' : 'model',
    available: current !== null, hour, timestamp: point?.timestamp ?? null, pm25: current,
    deltaPerHour: delta, derivativeDirection, state, stateLabel, stateReason, trendText, stressPercent, channels,
    visual: {
      coreRadius, corePath: current !== null ? closedContour(shapeRadii) : '',
      innerContourPaths: current !== null ? BREATH_MAPPING.contourFractions.map(fraction => closedContour(shapeRadii.map(radius => radius * fraction))) : [],
      pulsePeriodSeconds: map(normalizedChange, BREATH_MAPPING.pulsePeriodRangeSeconds),
      pulseAmplitude: map(normalizedChange, BREATH_MAPPING.pulseAmplitudeRange),
      haloRadius: BREATH_MAPPING.haloRadius, haloWidth: map(stressFraction, BREATH_MAPPING.haloWidthRange),
      haloOpacity: map(stressFraction, BREATH_MAPPING.haloOpacityRange), profilePath,
      selectedSample: samples.find(sample => sample.hour === hour) ?? null, samples, completeProfile,
    },
    notes: [
      completeProfile ? '核心轮廓的径向起伏编码 24 个逐时数值相对当前值的差异；内轮廓为同一数据形状的缩放，不代表 Global–Local 分解。' : '序列不完整，核心改用圆形，仅表达当前值；不补造径向轨迹。内圈是形状缩放，不代表 Global–Local 分解。',
      '外围轨迹沿 300° 展开 0–24 h，留白处是首尾边界，不假定序列会周期性循环。',
      '固定显示标尺以 180 µg/m³ 封顶；更高值保留文字真值，图形饱和。减少动态只关闭动画，不改变数据或计算。',
      '呼吸状态描述数值与趋势，不等于污染成因、因果传输、官方预警或医学判断。',
    ],
  };
}
