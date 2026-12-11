import type { VisualFrame,VisualState,PerformanceBudget } from '../types/visual.types';
import { readPollutant } from '../../data/pollutants';

export interface ARProjection {value:number;mean:number;delta:number;color:string;radius:number;pressure:number;windDirection:number|null;windSource:'illustrative'|'declared'|'missing';trend:number[]}
export function arProjection(frame:VisualFrame,state:VisualState):ARProjection {
  const selected=frame.selected,level=Math.max(0,Math.min(1,selected.value/180));
  const points=state.data.forecast.filter(point=>point.station_id===state.selectedStation).sort((a,b)=>a.horizon_h-b.horizon_h);
  return {value:selected.value,mean:frame.field.mean,delta:selected.deltaPerHour,color:selected.value>=90?'#b9a16a':selected.value>=65?'#9baa73':'#96b980',radius:.13+level*.17,pressure:state.uncertaintyMode==='stress'?state.stressPercent/40:0,
    windDirection:selected.windDirection,windSource:selected.windDirection===null?'missing':state.data.meta.source_kind==='DEMO'&&state.demoChannels?'illustrative':'declared',trend:points.map(point=>{const value=readPollutant(point,frame.pollutant);if(value===null)throw new RangeError('当前污染物缺少完整逐时曲线。');return value;})};
}
export class ARProjectionLayer {
  draw(context:CanvasRenderingContext2D,frame:VisualFrame,state:VisualState,width:number,height:number,seconds:number,budget:PerformanceBudget){
    const projection=arProjection(frame,state),still=state.reducedMotion||state.animationPaused;
    const pulse=still?1:1+Math.sin(seconds*.47)*.035,radius=Math.max(width*.20,height*.34)*projection.radius*2.7*pulse;
    const centreX=width*.49,centreY=height*.52;
    const air=context.createRadialGradient(centreX,centreY,3,centreX,centreY,radius);
    air.addColorStop(0,`${projection.color}68`);air.addColorStop(.55,`${projection.color}38`);air.addColorStop(1,`${projection.color}00`);
    context.fillStyle=air;context.fillRect(0,0,width,height);
    const count=budget.tier==='LOW'?3:5;
    for(let index=0;index<count;index++){
      const r=radius*(.39+index*.13);context.beginPath();context.ellipse(centreX,centreY,r,r*.36,0,0,Math.PI*2);context.strokeStyle=`${projection.color}${index%2?'42':'68'}`;context.lineWidth=.7;context.stroke();
    }
    context.save();context.translate(centreX,centreY);context.strokeStyle='#faffefaa';context.lineWidth=1;
    for(let index=0;index<4;index++){context.rotate(Math.PI/2);context.beginPath();context.moveTo(-13,-31);context.lineTo(-31,-31);context.lineTo(-31,-13);context.stroke();}context.restore();
    // The trend is the original 25-point dataset, not a forecast inferred from camera pixels.
    const left=width*.08,top=height*.82,chartWidth=width*.34,chartHeight=height*.075,max=Math.max(1,...projection.trend);
    context.beginPath();projection.trend.forEach((value,index)=>{const x=left+index/24*chartWidth,y=top-value/max*chartHeight;index?context.lineTo(x,y):context.moveTo(x,y);});context.strokeStyle='#92ad7388';context.lineWidth=1.6;context.stroke();
    if(projection.windDirection!==null){
      const angle=projection.windDirection*Math.PI/180,x=width*.80,y=height*.83;
      context.save();context.translate(x,y);context.rotate(angle);context.beginPath();context.moveTo(0,-17);context.lineTo(0,17);context.moveTo(-5,-10);context.lineTo(0,-17);context.lineTo(5,-10);context.strokeStyle='#9bb781aa';context.lineWidth=1.1;context.stroke();context.restore();
    }
  }
}

export default ARProjectionLayer;
