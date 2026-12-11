import type { DataSource } from '../data/types';

/** A deliberately fixed, disclosed scenario set; these are not probabilistic draws. */
export const STRESS_SCENARIOS = Object.freeze([0, 5, 10, 15, 20, 25, 30, 35, 40]);

export interface StressCheck {
  source: DataSource;
  status: 'passed' | 'failed' | 'not_comparable';
  stressPercent: number;
  minimumImprovementPercent: number;
  candidateUpperLoad: number;
  baselineLowerLoad: number;
  nominalReductionPercent: number | null;
  worstCaseReductionPercent: number | null;
  passed: boolean | null;
  reason: string;
}

export interface StressProfile {
  source: DataSource;
  status: 'passed_all' | 'mixed' | 'failed_all' | 'not_comparable';
  checks: StressCheck[];
  passedCount: number;
  totalCount: number;
  label: string;
  method: string;
}

function requireNonnegative(value: number, name: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} 必须为非负有限数值。`);
}

/** Conservative opposing-error check, not a confidence interval or medical risk. */
export function checkStressRobustness(
  candidateLoad: number, baselineLoad: number, stressPercent: number,
  minimumImprovementPercent = 1, source: DataSource = 'mock',
): StressCheck {
  requireNonnegative(candidateLoad, '候选相对负荷');
  requireNonnegative(baselineLoad, '原计划相对负荷');
  requireNonnegative(stressPercent, '压力设定');
  requireNonnegative(minimumImprovementPercent, '最小改善阈值');
  if (stressPercent > 40) throw new RangeError('压力设定必须在 0–40% 之间。');
  if (minimumImprovementPercent > 100) throw new RangeError('最小改善阈值必须在 0–100% 之间。');
  const error = stressPercent / 100;
  const candidateUpperLoad = candidateLoad * (1 + error);
  const baselineLowerLoad = baselineLoad * (1 - error);
  if (!Number.isFinite(candidateUpperLoad)) throw new RangeError('候选压力负荷超出数值范围。');
  const comparable = baselineLoad > 0;
  const nominalReductionPercent = comparable ? (1 - candidateLoad / baselineLoad) * 100 : null;
  const worstCaseReductionPercent = comparable ? (1 - candidateUpperLoad / baselineLowerLoad) * 100 : null;
  if ((nominalReductionPercent !== null && !Number.isFinite(nominalReductionPercent)) ||
      (worstCaseReductionPercent !== null && !Number.isFinite(worstCaseReductionPercent))) {
    throw new RangeError('相对负荷比例超出可计算数值范围。');
  }
  const threshold = (1 - minimumImprovementPercent / 100) * baselineLowerLoad;
  // Scale-aware floating tolerance only; it does not relax the declared threshold.
  const tolerance = Number.EPSILON * 8 * Math.max(1, threshold, candidateUpperLoad);
  const passed = comparable ? candidateUpperLoad <= threshold + tolerance : null;
  return {
    source, status: passed === null ? 'not_comparable' : passed ? 'passed' : 'failed',
    stressPercent, minimumImprovementPercent, candidateUpperLoad, baselineLowerLoad,
    nominalReductionPercent, worstCaseReductionPercent, passed,
    reason: passed === null ? '原计划负荷为 0，相对改善没有分母，无法作相对稳健比较。' :
      passed ? `在 ±${stressPercent}% 对向压力设定下，仍至少改善 ${minimumImprovementPercent}%。` :
        `在 ±${stressPercent}% 对向压力设定下，未达到 ${minimumImprovementPercent}% 的最小改善阈值。`,
  };
}

/** Counts across a declared finite scenario grid; never label this as a probability. */
export function evaluateStressProfile(
  candidateLoad: number, baselineLoad: number, source: DataSource = 'mock', minimumImprovementPercent = 1,
): StressProfile {
  const checks = STRESS_SCENARIOS.map(level => checkStressRobustness(candidateLoad, baselineLoad, level, minimumImprovementPercent, source));
  const passedCount = checks.filter(check => check.passed === true).length;
  const totalCount = checks.length;
  const status = checks[0].passed === null ? 'not_comparable' : passedCount === totalCount ? 'passed_all' : passedCount === 0 ? 'failed_all' : 'mixed';
  return {
    source, status, checks, passedCount, totalCount,
    label: status === 'not_comparable' ? '相对稳健性无法比较' : `通过 ${passedCount}/${totalCount} 个压力情境`,
    method: `固定情境为 ±0、5、10、15、20、25、30、35、40%；候选负荷乘 (1+e)，原计划乘 (1−e)，至少改善 ${minimumImprovementPercent}%。情境计数不表示概率。`,
  };
}
