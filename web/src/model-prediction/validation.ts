import { toLabDataset } from '../data/adapters-v2';
import { MAP_BOUNDS } from '../data/regions';
import { MODEL_POLLUTANTS, type PredictionModel, type PredictionResult, type PredictionStation, type PredictionStatus } from './types';

const HOUR = 3_600_000;
const fail = (message: string): never => { throw new Error(message); };
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
function object(v: unknown, label: string): Record<string, unknown> { return isObject(v) ? v : fail(`${label} 必须为对象。`); }
function channels(v: unknown, label: string): Record<string, unknown> {
  const values = object(v, label);
  if (Object.keys(values).length !== 5 || Object.keys(values).some(key => !MODEL_POLLUTANTS.some(item => item.id === key))) fail(`${label} 必须且仅包含五项模型污染物。`);
  return values;
}
function text(v: unknown, label: string): string { return typeof v === 'string' && v.trim() ? v : fail(`${label} 缺少有效文本。`); }
function finite(v: unknown, label: string, min = -Infinity, max = Infinity): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fail(`${label} 必须为 ${min} 至 ${max} 范围内的有限数值。`);
}
function time(v: unknown, label: string): number {
  const value = text(v, label);
  if (!/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) fail(`${label} 必须为含时区的 ISO 时间。`);
  return Date.parse(value);
}
function model(v: unknown): PredictionModel {
  const m = object(v, '模型信息'); text(m.name, '模型名称'); text(m.version, '模型版本');
  if (!Number.isInteger(finite(m.seed, '模型种子', 0))) fail('模型种子必须为整数。');
  if (m.input_length !== 168 || m.pred_len !== 24) fail('本接入仅接受 168 小时输入、24 小时输出的 DeST-Former。');
  if (!Array.isArray(m.variables) || m.variables.length !== 5 || new Set(m.variables).size !== 5 || MODEL_POLLUTANTS.some(p => !(m.variables as unknown[]).includes(p.id))) fail('模型必须声明 PM2.5、PM10、SO₂、NO₂、O₃ 五项输出。');
  const units = channels(m.units, '模型单位');
  for (const p of MODEL_POLLUTANTS) if (units[p.id] !== p.unit) fail(`${p.label} 单位必须为 ${p.unit}。`);
  return m as unknown as PredictionModel;
}
function stations(v: unknown): PredictionStation[] {
  if (!Array.isArray(v) || !v.length || v.length > 2000) return fail('站点数量必须在 1 至 2000 之间。');
  const seen = new Set<string>();
  return v.map((entry, index) => {
    const s = object(entry, `站点 ${index + 1}`), id = text(s.id, '站点编号');
    if (seen.has(id)) fail(`站点编号 ${id} 重复。`); seen.add(id); text(s.name, '站点名称');
    const lat = finite(s.lat, `${id} 纬度`, -90, 90), lon = finite(s.lon, `${id} 经度`, -180, 180);
    if (typeof s.in_map_scope !== 'boolean') fail(`${id} 必须声明地图覆盖状态。`);
    if (s.in_map_scope && (lon < MAP_BOUNDS[0][0] || lon > MAP_BOUNDS[1][0] || lat < MAP_BOUNDS[0][1] || lat > MAP_BOUNDS[1][1])) fail(`${id} 不在长沙研究范围内，不可标为可应用地图。`);
    return s as unknown as PredictionStation;
  });
}
/** Validate both IPC and imported files; a provenance label alone is never an accepted numerical contract. */
export function parsePredictionStatus(input: unknown): PredictionStatus {
  const s = object(input, '本地预测状态');
  if (typeof s.available !== 'boolean') fail('本地预测状态缺少 available。');
  model(s.model); stations(s.stations);
  const low = time(s.origin_min, '最早回放时间'), high = time(s.origin_max, '最晚回放时间'), origin = time(s.default_origin, '默认回放时间');
  if (low > high || origin < low || origin > high) fail('历史回放时间范围无效。');
  if (!Array.isArray(s.feature_columns) || !s.feature_columns.length || s.feature_columns.some(v => typeof v !== 'string' || !v.trim()) || new Set(s.feature_columns).size !== s.feature_columns.length) fail('历史输入列名必须为不重复的非空文本。');
  if (s.message !== undefined) text(s.message, '本地状态说明');
  return input as PredictionStatus;
}

export function parsePredictionResult(input: unknown): PredictionResult {
  const r = object(input, '预测结果');
  if (r.schema !== 'ecobreath-destformer-result/1.0') fail('结果文件协议不匹配，请选择 EcoBreath DeST-Former 完整结果 JSON。');
  text(r.run_id, '运行编号'); time(r.produced_at, '生成时间'); const m = model(r.model);
  if (!/^[a-f\d]{64}$/i.test(text(object(r.model, '模型信息').checkpoint_sha256, '权重校验值'))) fail('checkpoint_sha256 应为 64 位十六进制校验值。');
  const history = object(r.input, '输入信息');
  if (!['historical_replay', 'uploaded_history'].includes(history.mode as string)) fail('输入模式无效。');
  const first = time(history.history_start, '历史开始时间'), origin = time(history.history_end, '历史结束时间');
  if (origin - first !== (m.input_length - 1) * HOUR) fail('输入时间必须覆盖连续 168 个逐时端点。');
  text(history.source, '输入来源'); text(history.timezone, '输入时区');
  const sites = stations(r.stations), ids = new Set(sites.map(s => s.id));
  const forecast = r.forecast;
  if (!Array.isArray(forecast) || forecast.length !== sites.length * 25) return fail('每个真实模型站点需要 h0…h24 共 25 条记录。');
  const pointByKey = new Map<string, Record<string, unknown>>(); let negatives = 0;
  for (const entry of forecast) {
    const p = object(entry, '预测端点'), id = text(p.station_id, '端点站点编号'), h = finite(p.horizon_h, '预测步长', 0, 24);
    if (!ids.has(id) || !Number.isInteger(h)) fail('预测端点引用未知站点或非整点步长。');
    if (time(p.timestamp, '端点时间') !== origin + h * HOUR) fail(`${id} 的端点时间与 h${h} 不一致。`);
    const key = `${id}:${h}`; if (pointByKey.has(key)) fail(`${id} 的 h${h} 端点重复。`); pointByKey.set(key, p);
    const raw = channels(p.raw_pollutants, '原始模型输出'), clipped = channels(p.pollutants, '地图浓度');
    for (const pollutant of MODEL_POLLUTANTS) {
      const value = finite(raw[pollutant.id], `${id} h${h} ${pollutant.label} 原始输出`), display = finite(clipped[pollutant.id], `${id} h${h} ${pollutant.label} 地图浓度`, 0);
      if (value < 0) negatives++;
      if (Math.abs(display - Math.max(0, value)) > 1e-5) fail(`${id} h${h} 的 ${pollutant.label} 地图值未按 max(0, 原始输出) 处理。`);
    }
  }
  for (const id of ids) for (let h = 0; h <= 24; h++) if (!pointByKey.has(`${id}:${h}`)) fail(`${id} 缺少 h${h}。`);
  const post = object(r.postprocessing, '后处理说明');
  if (post.kind !== 'negative_to_zero' || post.negative_count !== negatives) fail('负输出后处理说明或数量与原始输出不一致。');
  text(post.description, '后处理描述');
  let mapData = null;
  if (r.map_dataset !== undefined && r.map_dataset !== null) {
    const mapInput = object(r.map_dataset, '地图数据');
    channels(object(mapInput.meta, '地图元数据').pollutant_units, '地图单位');
    if (!Array.isArray(mapInput.forecast)) fail('地图数据缺少逐时序列。');
    for (const entry of mapInput.forecast as unknown[]) channels(object(entry, '地图端点').pollutants, '地图浓度');
    mapData = toLabDataset(r.map_dataset);
    const metadata = mapData.meta as typeof mapData.meta & {coordinate_reference_assumption?:string};
    const declaredGeography=/WGS.?84|EPSG.?4326/i.test(metadata.coordinate_system);
    const disclosedDisplayAssumption=metadata.coordinate_reference_assumption==='display_original_lon_lat_as_EPSG4326_unverified';
    if (mapData.meta.source !== 'model' || mapData.meta.source_kind !== 'MODEL' || mapData.meta.coordinates_are_fictional || !(declaredGeography||disclosedDisplayAssumption)) fail('地图数据必须为原模型经纬度，并声明坐标基准或明确的近似显示约定，不能使用模拟站点。');
    if (Date.parse(mapData.meta.forecast_start) !== origin) fail('地图数据起点与模型 h0 不一致。');
    for (const s of mapData.stations) {
      const native = sites.find(site => site.id === s.id);
      if (!native?.in_map_scope || Math.abs(s.lat - native.lat) > 1e-7 || Math.abs(s.lon - native.lon) > 1e-7) fail(`地图节点 ${s.id} 必须对应研究范围内的原始模型站点。`);
    }
    for (const p of mapData.forecast) {
      const native = pointByKey.get(`${p.station_id}:${p.horizon_h}`)!;
      if (Date.parse(p.timestamp) !== Date.parse(native.timestamp as string)) fail('地图端点时间与模型结果不一致。');
      for (const pollutant of MODEL_POLLUTANTS) if (p.pollutants[pollutant.id] !== undefined && Math.abs(p.pollutants[pollutant.id]! - (native.pollutants as Record<string, number>)[pollutant.id]) > 1e-5) fail('地图浓度与原始模型结果不一致。');
      if (Object.keys(p.pollutants).some(key => !MODEL_POLLUTANTS.some(item => item.id === key))) fail('地图结果只能包含模型支持的五项污染物。');
    }
  }
  return { ...(input as PredictionResult), map_dataset: mapData };
}
