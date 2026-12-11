import type { EngineScene, PerformanceBudget, VisualFrame, VisualState } from '../types/visual.types';
import type { ManagedEngineScene } from './SceneManager';

/** One world scene clock; only its chosen primary renderer runs. */
export class WorldScene implements EngineScene {
 private active=false;
 private mode:VisualState['visualMode']='breath';
 constructor(private readonly field:ManagedEngineScene,private readonly terrain:ManagedEngineScene){}
 update(frame:VisualFrame,state:VisualState){
  this.mode=state.visualMode;
  const isTerrain=this.mode==='terrain';
  this.field.setActive?.(this.active&&!isTerrain);
  this.terrain.setActive?.(this.active&&isTerrain);
  if(isTerrain)this.terrain.update(frame,state);else this.field.update(frame,state);
 }
 setActive(active:boolean){this.active=active;this.field.setActive?.(active&&this.mode!=='terrain');this.terrain.setActive?.(active&&this.mode==='terrain')}
 render(seconds:number,delta:number,budget:PerformanceBudget){if(!this.active)return;(this.mode==='terrain'?this.terrain:this.field).render(seconds,delta,budget)}
 resize(width:number,height:number,ratio:number){this.field.resize(width,height,ratio);this.terrain.resize(width,height,ratio)}
 dispose(){this.active=false;this.field.dispose();this.terrain.dispose()}
}
export default WorldScene;
