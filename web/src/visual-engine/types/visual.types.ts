import type { LabDataset, SourceKind } from '../../data/schema-v2';
import type { ScenarioInput } from '../../data/types';
import type { FutureBranch } from '../../domain/futures';
import type { SensingExperiment } from '../../domain/sensing';
import type { PollutantId } from '../../data/pollutants';
import type { PredictionResult } from '../../model-prediction/types';

export type VisualMode = 'breath'|'dna'|'uncertainty'|'global-local'|'network'|'sensing'|'terrain';
export type VisualPage = 'world'|'futures'|'explore'|'sense'|'airsight'|'prediction';
export type EvidenceKind = 'REAL DATA'|'MODEL FORECAST'|'DEMO'|'INTERPOLATED'|'SIMULATED'|'ILLUSTRATIVE'|'STRESS TEST'|'VISUAL METAPHOR';
export type PerformanceTier = 'HIGH'|'MEDIUM'|'LOW';
export type BreathStateName = 'SMOOTH'|'ACCUMULATING'|'TRANSPORTING'|'HIGH STRESS'|'RECOVERING';
export interface VisualState {
  timeReplayRunning?: boolean;
  data: LabDataset; selectedTime: number; selectedHorizon: number;
  selectedStation: string; selectedPollutant: PollutantId; selectedScenario: ScenarioInput;
  prediction?: PredictionResult|null; predictionStationId?: string;
  predictionRestoreState?: 'loading'|'restored'|'none'|'error';
  selectedFuture: FutureBranch|null; futureBranches: FutureBranch[]; pinnedFutureIds?: string[]; futureBatchIds?:string[]; futureForkSerial?:number;
  visualMode: VisualMode; page: VisualPage; globalLocalRatio: number;
  uncertaintyMode: 'hidden'|'stress'; stressPercent: number;
  soundEnabled: boolean; soundPaused: boolean; soundVolume: number; arEnabled: boolean;
  animationPaused: boolean; reducedMotion: boolean; demoChannels: boolean;
  sensing: SensingExperiment|null; networkView: 'station'|'variable'|'regional';
  sensingWeights?: {spatialGap:number;localVariability:number;interpolationUncertainty:number;coverageGain:number};
}
export interface VisualStation {
  stationId: string; name: string; lat: number; lon: number; x: number; y: number;
  value: number; observed: number|null; predicted: number|null; deltaPerHour: number;
  windSpeed: number|null; windDirection: number|null; humidity: number|null; temperature: number|null;
  globalComponent: number|null; localComponent: number|null; uncertaintyProxy: number;
  informationValue: number|null; weights: Record<string,number>;
  state: BreathStateName; stateLabel: string;
}
export interface VisualFrame {
  timestamp: string; horizon: number; networkHorizon: number; pollutant: PollutantId;
  stations: VisualStation[]; selected: VisualStation; field: {bounds:readonly[number,number,number,number]; method:string; min:number; max:number; mean:number; trend:number};
  futures: FutureBranch[]; sensing: SensingExperiment|null;
  metadata: {sourceType:SourceKind;isMock:boolean;temporalMode:'history'|'now'|'future';interpolationMethod:string;uncertaintyMethod:string;decompositionMethod:string;weatherMethod:string;historyMethod:string;networkMethod:string;missingChannels:string[];evidence:EvidenceKind[];datasetLabel:string};
}
export interface GlyphEncoding {
  id: string; radius:number; period:number; amplitude:number; instability:number; haloOpacity:number;
  windDirection:number|null; windSpeed:number|null; globalRatio:number|null;
  color:string; contour:string; sampleTrace:string; state:BreathStateName; notes:string[];
}
export interface PerformanceBudget {tier:PerformanceTier;particles:number;fieldResolution:number;terrainMesh:number;pixelRatio:number;networkAmount:number;targetFps:number;}
export interface PerformanceSample {fps:number;frameP50:number;frameP95:number;cpuP95:number;samples:number;seconds:number;tier:PerformanceTier;activeRaf:number;scene:string;}
export interface EngineScene {
  update(frame:VisualFrame,state:VisualState):void;
  render(seconds:number,delta:number,budget:PerformanceBudget):void;
  resize(width:number,height:number,pixelRatio:number):void;
  dispose():void;
}
