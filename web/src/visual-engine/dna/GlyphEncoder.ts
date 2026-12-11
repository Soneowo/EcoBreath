import type { GlyphEncoding, VisualFrame, VisualStation } from '../types/visual.types';

/** Shared fixed scales; selecting a different station never rescales the glyph. */
export const GLYPH_MAPPING = Object.freeze({
  concentrationMaximum: 180, changeMaximum: 20, radius: [37, 73] as const,
  period: [8, 3] as const, amplitude: [.012, .042] as const,
  profile: [94, 105] as const, centre: 120, contourSamples: 24,
});
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const map = (value: number, range: readonly [number, number]) => range[0] + clamp(value) * (range[1] - range[0]);
const polar = (radius: number, angle: number) => ({x: 120 + radius * Math.cos(angle), y: 120 + radius * Math.sin(angle)});
const number = (value: number) => value.toFixed(3);

function contour(radii: readonly number[]): string {
  const points = radii.map((radius, index) => polar(radius, -Math.PI / 2 + index / radii.length * 2 * Math.PI));
  let path = `M ${number(points[0].x)} ${number(points[0].y)}`;
  points.forEach((current, index) => {
    const previous = points[(index + points.length - 1) % points.length];
    const next = points[(index + 1) % points.length], after = points[(index + 2) % points.length];
    path += ` C ${number(current.x + (next.x - previous.x) / 6)} ${number(current.y + (next.y - previous.y) / 6)} ${number(next.x - (after.x - current.x) / 6)} ${number(next.y - (after.y - current.y) / 6)} ${number(next.x)} ${number(next.y)}`;
  });
  return `${path} Z`;
}

function signatureId(payload: unknown, stationId: string) {
  let hash = 2166136261;
  const text = JSON.stringify(payload);
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return `BR-${stationId}-${(hash >>> 0).toString(16).padStart(8, '0').toUpperCase()}`;
}

export function encodeGlyph(station: VisualStation, frame?: VisualFrame): GlyphEncoding {
  if (!Number.isFinite(station.value) || station.value < 0 || !Number.isFinite(station.deltaPerHour)) throw new RangeError('指纹编码需要有效浓度与变化率。');
  const level = clamp(station.value / GLYPH_MAPPING.concentrationMaximum);
  const instability = clamp(Math.abs(station.deltaPerHour) / GLYPH_MAPPING.changeMaximum);
  const radius = map(level, GLYPH_MAPPING.radius);
  const hasDecomposition = station.globalComponent !== null && station.localComponent !== null && Number.isFinite(station.globalComponent) && station.globalComponent >= 0 && Number.isFinite(station.localComponent);
  const denominator = hasDecomposition ? Math.abs(station.globalComponent!) + Math.abs(station.localComponent!) : 0;
  const globalRatio = hasDecomposition ? denominator > 0 ? clamp(Math.abs(station.globalComponent!) / denominator) : 0 : null;
  const signedResidual = hasDecomposition ? Math.max(-1, Math.min(1, station.localComponent! / GLYPH_MAPPING.concentrationMaximum)) : 0;
  const radii = Array.from({length: GLYPH_MAPPING.contourSamples}, (_, index) => {
    const angle = index / GLYPH_MAPPING.contourSamples * 2 * Math.PI;
    // The ripple encodes temporal variation; the gentle skew encodes signed residual only.
    return radius * (1 + instability * .10 * Math.cos(angle * 3) + signedResidual * .06 * Math.sin(angle));
  });
  const regionalSamples = frame ? [...frame.stations].filter(site => Number.isFinite(site.value) && site.value >= 0).sort((a, b) => a.stationId.localeCompare(b.stationId, 'en')).map(site => ({id: site.stationId, value: site.value})) : [];
  const sampleTrace = regionalSamples.length > 1 ? contour(regionalSamples.map(sample => map(sample.value / GLYPH_MAPPING.concentrationMaximum, GLYPH_MAPPING.profile))) : '';
  const windDirection = typeof station.windDirection === 'number' && Number.isFinite(station.windDirection) ? ((station.windDirection % 360) + 360) % 360 : null;
  const windSpeed = typeof station.windSpeed === 'number' && Number.isFinite(station.windSpeed) && station.windSpeed >= 0 ? station.windSpeed : null;
  const color = station.value >= 90 ? '#a88f63' : station.value >= 65 ? '#82915c' : station.value >= 40 ? '#8ea774' : '#6c967d';
  const notes = [
    '核心半径：0–180 µg/m³ 映射至固定 37–73 单位；高于上限时图形饱和，文字保留真值。',
    '呼吸周期：逐时变化率绝对值 0–20 µg/m³/h 映射至 8–3 秒；变化越快，节律越快。',
    '外缘起伏：同一变化率幅度；它不是真实空气湍流或局地污染机理。',
    '压力外环：仅编码用户设定的压力代理，不是统计预测区间。',
    hasDecomposition ? '内层幅度关系 = |G| / (|G|+|R|)，残差正负控制轻微形状偏移；不是因果贡献百分比。' : '未提供完整 Global–Local 分解，双层与残差偏移隐藏。',
    windDirection === null || windSpeed === null ? '风通道缺失，方向指示隐藏；没有用时间变化率代替风场。' : frame?.metadata.weatherMethod ?? '方向与风速来自传入字段；请结合数据来源说明理解。',
    sampleTrace ? '外围采样轮廓编码同一帧各节点浓度，按节点 ID 排列；不是时间序列、空间输送边界或因果路径。' : '没有同帧区域节点，区域采样轮廓隐藏。',
    'Signature ID 是上述数据、来源与可见几何输入的确定性摘要，不是生物学 DNA 或模型质量评分。',
  ];
  const encoding: GlyphEncoding = {
    id: '', radius, period: map(instability, GLYPH_MAPPING.period), amplitude: map(instability, GLYPH_MAPPING.amplitude), instability,
    haloOpacity: clamp(Number.isFinite(station.uncertaintyProxy) ? station.uncertaintyProxy : 0) * .25,
    windDirection, windSpeed, globalRatio, color, contour: contour(radii), sampleTrace, state: station.state, notes,
  };
  encoding.id = signatureId({stationId: station.stationId, value: station.value, delta: station.deltaPerHour, global: station.globalComponent, local: station.localComponent, stress: station.uncertaintyProxy, windDirection, windSpeed, state: station.state, source: frame?.metadata.sourceType ?? null, timestamp: frame?.timestamp ?? null, regionalSamples}, station.stationId);
  return encoding;
}

export class GlyphEncoder { static encode = encodeGlyph; encode = encodeGlyph }
export default GlyphEncoder;
