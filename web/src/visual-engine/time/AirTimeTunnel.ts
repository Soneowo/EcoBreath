import { createVisualFrame } from '../core/VisualDataAdapter';
import type { ManagedEngineScene } from '../core/SceneManager';
import type { PerformanceBudget, VisualFrame, VisualState } from '../types/visual.types';
import { HistoricalReplay, replayGate, type ReplayCallbacks } from './HistoricalReplay';

export const TUNNEL_HOURS = [-24,-18,-12,-6,0,6,12,24] as const;
export interface TunnelSection { hour:number; frame:VisualFrame; history:boolean }
export interface TunnelRing { x:number;y:number;radiusX:number;radiusY:number;depth:number;opacity:number }

export function tunnelSections(state:VisualState):TunnelSection[] {
  const history=replayGate(state).available;
  return TUNNEL_HOURS.filter(hour=>hour>=0||history).map(hour=>({hour,history:hour<0,frame:createVisualFrame({...state,selectedTime:hour})}));
}
/** Perspective geometry is a visual metaphor; it makes no spatial/atmospheric prediction. */
export function tunnelRing(index:number,count:number,width:number,height:number,seconds=0,reduced=false):TunnelRing {
  const depth=(index+1)/(count+1), scale=.23+depth*.79;
  const drift=reduced?0:Math.sin(seconds*.12+index*.18)*height*.008;
  return {x:width*(.53-.085*depth),y:height*(.38+.09*depth)+drift,radiusX:width*.43*scale,radiusY:height*.35*scale,depth,opacity:.14+.57*depth};
}

export interface TimeTunnelOptions extends ReplayCallbacks { isHidden?():boolean }
export class AirTimeTunnel implements ManagedEngineScene {
  private context:CanvasRenderingContext2D|null;
  private frame:VisualFrame|null=null;
  private state:VisualState|null=null;
  private sections:TunnelSection[]=[];
  private sectionKey='';
  private data:VisualState['data']|null=null;
  private width=1;private height=1;private pixelRatio=1;
  private active=false;private disposed=false;
  readonly replay:HistoricalReplay;
  constructor(private readonly canvas:HTMLCanvasElement,private readonly options:TimeTunnelOptions) {
    this.context=canvas.getContext('2d');
    this.replay=new HistoricalReplay(options);
  }
  update(frame:VisualFrame,state:VisualState) {
    if(this.disposed)return;
    this.frame=frame;this.state=state;
    this.replay.sync(state.selectedTime,!!state.timeReplayRunning);
    const key=`${state.selectedStation}/${state.selectedPollutant}/${state.demoChannels}/${state.selectedHorizon}/${state.stressPercent}`;
    if(this.data!==state.data||this.sectionKey!==key){this.data=state.data;this.sectionKey=key;this.sections=tunnelSections(state);}
  }
  setActive(active:boolean){this.active=active;if(!active)this.replay.reset();}
  resize(width:number,height:number,pixelRatio:number){
    if(this.disposed||width<=0||height<=0)return;
    this.width=width;this.height=height;this.pixelRatio=Math.min(1.6,Math.max(1,pixelRatio));
    const physicalWidth=Math.round(width*this.pixelRatio),physicalHeight=Math.round(height*this.pixelRatio);
    if(this.canvas.width!==physicalWidth||this.canvas.height!==physicalHeight){this.canvas.width=physicalWidth;this.canvas.height=physicalHeight;}
  }
  render(seconds:number,delta:number,budget:PerformanceBudget) {
    if(this.disposed||!this.active||!this.state||!this.frame)return;
    const state=this.state;
    this.replay.tick(delta,{hour:state.selectedTime,running:!!state.timeReplayRunning,available:replayGate(state).available,active:state.page==='explore',paused:state.animationPaused,reduced:state.reducedMotion,hidden:this.options.isHidden?.()??false});
    const context=this.context;if(!context)return;
    const w=this.width,legendHeight=48,h=Math.max(1,this.height-legendHeight);
    context.setTransform(this.pixelRatio,0,0,this.pixelRatio,0,0);context.clearRect(0,0,w,this.height);
    context.fillStyle='#f4f7f2';context.fillRect(0,0,w,legendHeight);
    // Time labels have their own lane, rather than converging at perspective-ring edges.
    context.font=`${w<600?12:13}px Segoe UI, Microsoft YaHei, sans-serif`;context.textAlign='center';
    this.sections.forEach((section,index)=>{
      const selected=Math.abs(section.hour-state.selectedTime)<.26;
      context.fillStyle=selected?'#205847':'#4c6158';
      context.fillText(section.hour===0?'NOW':`${section.hour>0?'+':''}${section.hour}h`,(index+.5)*w/this.sections.length,28);
    });
    context.setTransform(this.pixelRatio,0,0,this.pixelRatio,0,legendHeight*this.pixelRatio);
    const wash=context.createRadialGradient(w*.49,h*.44,5,w*.49,h*.44,w*.55);
    wash.addColorStop(0,'#edf5e5');wash.addColorStop(.6,'#f1f6e9');wash.addColorStop(1,'#f7faef');context.fillStyle=wash;context.fillRect(0,0,w,h);
    const subset=budget.tier==='LOW'?this.sections.filter((_,index)=>index%2===0||index===this.sections.length-1):this.sections;
    const geometries=subset.map((section,index)=>({section,ring:tunnelRing(index,subset.length,w,h,seconds,state.reducedMotion||state.animationPaused)}));
    // Connect fixed temporal cross-sections. No invented advection or wind channel is used.
    for(let ray=0;ray<16;ray++){
      const angle=ray/16*Math.PI*2;context.beginPath();
      geometries.forEach(({ring},index)=>{const x=ring.x+Math.cos(angle)*ring.radiusX,y=ring.y+Math.sin(angle)*ring.radiusY;index?context.lineTo(x,y):context.moveTo(x,y);});
      context.strokeStyle='#becfad3b';context.lineWidth=.6;context.stroke();
    }
    for(const {section,ring} of geometries){
      const selected=Math.abs(section.hour-state.selectedTime)<.26;
      context.beginPath();context.ellipse(ring.x,ring.y,ring.radiusX,ring.radiusY,0,0,Math.PI*2);
      context.fillStyle=`rgba(229,239,214,${selected?.25:.055})`;context.fill();
      context.strokeStyle=selected?'#789d60':`rgba(151,178,126,${ring.opacity})`;context.lineWidth=selected?1.7:.85;context.stroke();
      const samples=budget.tier==='LOW'?section.frame.stations.filter((_,index)=>index%2===0):section.frame.stations;
      const [west,south,east,north]=section.frame.field.bounds;
      for(const station of samples){
        const longitude=(station.lon-west)/(east-west),latitude=(station.lat-south)/(north-south);
        const angle=-Math.PI*.88+longitude*Math.PI*1.76;
        const x=ring.x+Math.cos(angle)*ring.radiusX*(.76+latitude*.1),y=ring.y+Math.sin(angle)*ring.radiusY*(.76+latitude*.1);
        const peak=Math.min(1,station.value/180),size=1+ring.depth*1.8;
        context.fillStyle=station.value>=90?`rgba(163,145,85,${ring.opacity})`:`rgba(102,150,103,${ring.opacity})`;
        context.beginPath();context.arc(x,y,size,0,Math.PI*2);context.fill();
        // Height encodes concentration; skyline nodes are geographic projections, not real buildings.
        context.strokeStyle=station.value>=90?'#a89d6e66':'#91af786e';context.lineWidth=.7;
        context.beginPath();context.moveTo(x,y);context.lineTo(x,y-peak*ring.radiusY*.15);context.stroke();
      }
    }
    const selected=this.frame.selected,level=Math.min(1,selected.value/180),pulse=state.reducedMotion||state.animationPaused?1:1+Math.sin(seconds*.65)*.025;
    context.beginPath();context.ellipse(w*.445,h*.47,Math.max(12,w*.029)*(1+level*.5)*pulse,h*.04*(1+level*.35)*pulse,0,0,Math.PI*2);
    context.fillStyle='#88aa662b';context.fill();context.strokeStyle='#97b77888';context.lineWidth=1;context.stroke();
  }
  dispose(){if(this.disposed)return;this.disposed=true;this.active=false;this.replay.dispose();this.context?.clearRect(0,0,this.canvas.width,this.canvas.height);this.context=null;this.frame=null;this.state=null;this.sections=[];this.data=null;}
}

export default AirTimeTunnel;
