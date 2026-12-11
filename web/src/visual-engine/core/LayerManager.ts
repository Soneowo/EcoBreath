import type { VisualState } from '../types/visual.types';
export interface VisualLayerPlan {primary:string; supporting:string[]}
/** Prevent independent feature controls from enabling every layer together. */
export function activeLayers(state:VisualState):VisualLayerPlan {
 if(state.page==='futures')return {primary:'FutureForkTheatre',supporting:[]};
 if(state.page==='explore')return {primary:'ExploreScene',supporting:[]};
 if(state.page==='sense')return {primary:'SensorConstellation',supporting:['KnowledgeFog']};
 if(state.page==='airsight')return {primary:'AirSightOverlay',supporting:[state.arEnabled?'CameraBackdrop':'CitySimulation']};
 const primary={breath:'BreathField',dna:'AirDNA',uncertainty:'UncertaintyFog','global-local':'GlobalLocalMembrane',network:'InformationNervousSystem',sensing:'SensorConstellation',terrain:'AirTerrain'}[state.visualMode];
 const supporting:string[]=[];
 if(state.visualMode!=='dna'&&state.visualMode!=='sensing')supporting.push('MiniGlyphs');
 if(state.visualMode==='sensing')supporting.push('KnowledgeFog');
 if(state.uncertaintyMode==='stress'&&state.visualMode!=='uncertainty'&&['breath','dna'].includes(state.visualMode))supporting.push('StressFog');
 if(['dna','network','sensing','uncertainty'].includes(state.visualMode))supporting.push('ConcentrationContext');
 return {primary,supporting:supporting.slice(0,2)};
}
