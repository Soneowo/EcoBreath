import type { ExplanationGroup, ForecastDataset } from '../data/types';

export type InsightGroupId = ExplanationGroup['name'];
export const INSIGHT_GROUPS: Record<InsightGroupId, { title: string; short: string; meaning: string; boundary: string; color: string }> = {
  regional_background: { title: '区域共同背景', short: '区域', meaning: '表示解释记录对区域站点共同变化信息所分配的相对权重。', boundary: '这不是区域浓度 G(t)，也不能由该权重推断区域污染贡献。', color: '#078c7d' },
  local_history: { title: '本站历史轨迹', short: '历史', meaning: '表示解释记录对本站过去变化信息所分配的相对权重。', boundary: '未提供历史观测明细时，不能据此重建历史轨迹或证明模型记忆。', color: '#5ca98d' },
  neighbor_stations: { title: '邻近节点关联', short: '邻近', meaning: '表示解释记录对邻近节点关联信息所分配的相对权重。', boundary: '邻近关联不等于污染传输路径，不证明因果关系。', color: '#85bca2' },
  meteorology: { title: '气象辅助信息', short: '气象', meaning: '表示解释记录对气象输入这一信息维度所分配的相对权重。', boundary: '存在气象权重不代表提供了风速或风向；不会据此生成风流线。', color: '#b5cfa8' },
  cross_pollutant: { title: '跨污染物信息', short: '其他', meaning: '表示解释记录对其他污染物关联信息所分配的相对权重。', boundary: '不提供其他污染物的实测浓度，也不说明污染成因。', color: '#d9e6bd' },
};
export interface InsightDimension {
  id: InsightGroupId; value: number; percent: number;
  source: 'DEMO' | 'MODEL'; status: 'illustrative' | 'declared_explanation';
}
export interface InsightRecord {
  stationId: string; stationName: string; timestamp: string | null; hour: number;
  source: 'DEMO' | 'MODEL' | null; status: 'illustrative' | 'declared_explanation' | 'missing' | 'invalid';
  method: string | null; modelVersion: string | null; dimensions: InsightDimension[]; reason: string;
  scientificBoundary: string;
}
export function deriveInsight(data: ForecastDataset, stationId: string, hour: number): InsightRecord {
  const station = data.stations.find(s => s.id === stationId);
  const time = Date.parse(data.meta.forecast_start) + hour * 3_600_000;
  const timestamp = Number.isFinite(time) ? new Date(time).toISOString() : null;
  const base: InsightRecord = { stationId, stationName: station?.name ?? '未知节点', timestamp, hour,
    source: null, status: 'missing', method: null, modelVersion: data.meta.model_version,
    dimensions: [], reason: '', scientificBoundary: '信息贡献 ≠ 因果效应。相对权重不是浓度分解、污染来源或治理效果。' };
  if (!station || !timestamp) return { ...base, reason: '节点或时刻不可用，保留解释空缺。' };
  const matches = data.explanations.filter(e => e.station_id === stationId && Date.parse(e.timestamp) === time);
  if (!matches.length) return { ...base, reason: '这个节点在当前时刻没有解释输出。不会用邻站或相邻时刻的权重补齐。' };
  if (matches.length !== 1) return { ...base, status: 'invalid', reason: '当前时刻存在重复解释记录，暂不显示。' };
  const explanation = matches[0];
  const ids = new Set<InsightGroupId>();
  const valid = explanation.groups.length > 0 && explanation.groups.every(g => {
    if (!INSIGHT_GROUPS[g.name] || ids.has(g.name) || !Number.isFinite(g.value) || g.value < 0 || g.value > 1) return false;
    ids.add(g.name); return true;
  }) && Math.abs(explanation.groups.reduce((sum, g) => sum + g.value, 0) - 1) < 1e-6;
  if (!valid || !explanation.method?.trim() || (explanation.source !== 'mock' && explanation.source !== 'model')) return { ...base, status: 'invalid', reason: '解释字段、方法或占比校验未通过，保留空缺；不会自动归一化或生成权重。' };
  const source = explanation.source === 'mock' ? 'DEMO' : 'MODEL';
  const status = source === 'DEMO' ? 'illustrative' : 'declared_explanation';
  return { ...base, source, status, method: explanation.method,
    dimensions: explanation.groups.map<InsightDimension>(g => ({ id: g.name, value: g.value, percent: g.value * 100, source, status }))
      .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id)),
    reason: source === 'DEMO' ? '人工设置的相对信息权重，只演示解释交互；尚未执行真实模型归因。' : '按导入文件展示解释输出。来源标识由文件声明，方法与模型仍需独立核对。' };
}
