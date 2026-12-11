import { deriveUnknownGrid, resetSensingExperiment, type SensingExperiment, type UnknownCell } from '../../domain/sensing';

export interface KnowledgeComparison {before: UnknownCell[]; after: UnknownCell[]; meanBefore: number; meanAfter: number; method: string}
export function knowledgeComparison(experiment: SensingExperiment): KnowledgeComparison {
  const before = deriveUnknownGrid(resetSensingExperiment(experiment)), after = deriveUnknownGrid(experiment);
  const mean = (cells: UnknownCell[]) => cells.length ? cells.reduce((sum, cell) => sum + cell.unknown, 0) / cells.length : 0;
  return {before, after, meanBefore: mean(before), meanAfter: mean(after), method: '同一地理网格到最近模拟节点的距离 / 8 km；前后雾量是距离代理，非真实预测方差或误差。'};
}
export class KnowledgeFog { static compare = knowledgeComparison; compare = knowledgeComparison }
export default KnowledgeFog;
