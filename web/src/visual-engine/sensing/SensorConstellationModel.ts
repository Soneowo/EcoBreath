import type { SensingExperiment } from '../../domain/sensing';
import type { VisualFrame } from '../types/visual.types';
import { rank } from './AirScoutEngine';
import { SCOUT_CONFIG, type ScoutConfig } from './SCOUT_CONFIG';

export interface ConstellationNode {
  stationId: string; name: string; lon: number; lat: number;
  role: 'seed' | 'deployed' | 'candidate' | 'reference'; selected: boolean;
  recommended: boolean; rank: number | null; score: number | null; installed: false;
}
/** MapLibre overlays and the placement lab share this state-derived coordinate model. */
export function createConstellation(frame: VisualFrame, experiment: SensingExperiment, config: ScoutConfig = SCOUT_CONFIG): ConstellationNode[] {
  const ranked = rank(frame, experiment, config), next = ranked.find(candidate => candidate.score !== null)?.id;
  const seeds = new Set(experiment.seedIds), deployed = new Set(experiment.deployedIds);
  return experiment.sites.map(site => {
    const rankIndex = ranked.findIndex(candidate => candidate.id === site.id), candidate = ranked[rankIndex];
    return {stationId: site.id, name: site.name, lon: site.lon, lat: site.lat, role: seeds.has(site.id) ? 'seed' : deployed.has(site.id) ? 'deployed' : candidate ? 'candidate' : 'reference',
      selected: frame.selected.stationId === site.id, recommended: site.id === next, rank: candidate ? rankIndex + 1 : null, score: candidate?.score ?? null, installed: false};
  });
}
