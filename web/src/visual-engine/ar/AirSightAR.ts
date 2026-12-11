import type { ManagedEngineScene } from '../core/SceneManager';
import type { PerformanceBudget,VisualFrame,VisualState } from '../types/visual.types';
import ARFallback from './ARFallback';
import ARProjectionLayer from './ARProjectionLayer';

export class AirSightAR implements ManagedEngineScene {
  private context:CanvasRenderingContext2D|null;private frame:VisualFrame|null=null;private state:VisualState|null=null;
  private width=1;private height=1;private ratio=1;private active=false;private camera=false;private disposed=false;
  private readonly projection=new ARProjectionLayer();
  constructor(private readonly canvas:HTMLCanvasElement,private readonly fallback=new ARFallback()){this.context=canvas.getContext('2d');}
  setCamera(camera:boolean){this.camera=camera;}
  setActive(active:boolean){this.active=active;}
  update(frame:VisualFrame,state:VisualState){if(this.disposed)return;this.frame=frame;this.state=state;}
  resize(width:number,height:number,pixelRatio:number){
    if(this.disposed||width<=0||height<=0)return;this.width=width;this.height=height;this.ratio=Math.max(1,Math.min(1.6,pixelRatio));
    const w=Math.round(width*this.ratio),h=Math.round(height*this.ratio);if(w!==this.canvas.width||h!==this.canvas.height){this.canvas.width=w;this.canvas.height=h;}
  }
  render(seconds:number,_delta:number,budget:PerformanceBudget){
    if(this.disposed||!this.active||!this.frame||!this.state||!this.context)return;
    const context=this.context;context.setTransform(this.ratio,0,0,this.ratio,0,0);context.clearRect(0,0,this.width,this.height);
    if(!this.camera)this.fallback.draw(context,this.frame.selected,this.width,this.height);
    this.projection.draw(context,this.frame,this.state,this.width,this.height,seconds,budget);
  }
  dispose(){if(this.disposed)return;this.disposed=true;this.active=false;this.context?.clearRect(0,0,this.canvas.width,this.canvas.height);this.context=null;this.frame=null;this.state=null;this.fallback.dispose();}
}

export default AirSightAR;
