import { SENSING_CONFIG } from '../../domain/sensing';

export type ScoutMetric = 'spatialGap' | 'localVariability' | 'interpolationUncertainty' | 'coverageGain';
export interface ScoutConfig { weights: Record<ScoutMetric, number> }
export const SCOUT_CONFIG: Readonly<ScoutConfig> = Object.freeze({weights: Object.freeze({spatialGap: 40, localVariability: 20, interpolationUncertainty: 20, coverageGain: 20})});
export const SCOUT_METRICS: Record<ScoutMetric, {label: string; detail: string}> = {
  spatialGap: {label: '覆盖距离空缺', detail: `到最近模拟节点距离 / ${SENSING_CONFIG.unknownDistanceCapKm} km，封顶 1。`},
  localVariability: {label: '局地变化代理', detail: '|当前相邻小时变化率| / 20 µg/m³/h，封顶 1。时间变化不是空间局地成因。'},
  interpolationUncertainty: {label: '插值未知代理', detail: 'C × 用户压力 / 72 µg/m³，再乘距离空缺。不是真实插值方差或校准不确定性。'},
  coverageGain: {label: '网格覆盖增益', detail: `虚拟添加候选后，新增进入 ${SENSING_CONFIG.coverageRadiusKm} km 范围的网格点 / 当前未覆盖网格点数。不是人口覆盖率。`},
};
export const SCOUT_VALUE_RANGE = Object.freeze({changeMaximum: 20});
export const SCOUT_MAP = Object.freeze({width: 820, height: 540, padding: 42, radiusKm: SENSING_CONFIG.coverageRadiusKm});
