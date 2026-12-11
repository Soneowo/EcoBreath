import background from './ar-city-background.json';
import type { VisualStation } from '../types/visual.types';

export interface BackgroundPlace {name:string;lon:number;lat:number;layers:{building:number[][][];road:number[][][];green:number[][][];water:number[][][]}}
interface BackgroundArtifact {schema:string;source:string;attribution:string;places:Record<string,BackgroundPlace>}
export const AR_BACKGROUND=background as unknown as BackgroundArtifact;
export function simulationPlace(station:Pick<VisualStation,'stationId'|'lon'|'lat'>) {
  const exact=AR_BACKGROUND.places[station.stationId];
  if(exact&&Math.abs(exact.lon-station.lon)<1e-5&&Math.abs(exact.lat-station.lat)<1e-5)return {place:exact,exact:true};
  const place=Object.values(AR_BACKGROUND.places).reduce((best,candidate)=>(candidate.lon-station.lon)**2+(candidate.lat-station.lat)**2<(best.lon-station.lon)**2+(best.lat-station.lat)**2?candidate:best);
  return {place,exact:false};
}
export function cityPlane(point:readonly number[],width:number,height:number):[number,number] {
  const depth=Math.max(-.5,Math.min(1.5,(1-point[1])/2));
  return [width*.50+point[0]*width*.37*(.55+depth*.52),height*.23+depth*height*.59];
}

/** Offline project ground geometry. Perspective and roof shades are illustrative, never measured heights. */
export class ARFallback {
  private canvas:HTMLCanvasElement|null=null;private context:CanvasRenderingContext2D|null=null;
  private key='';private disposed=false;
  constructor(private readonly createCanvas:()=>HTMLCanvasElement=()=>document.createElement('canvas')){}
  draw(context:CanvasRenderingContext2D,station:VisualStation,width:number,height:number){
    if(this.disposed)return;
    const {place}=simulationPlace(station),key=`${place.name}/${width}/${height}`;
    if(!this.canvas){this.canvas=this.createCanvas();this.context=this.canvas.getContext('2d');}
    const target=this.context;
    if(target&&this.canvas&&key!==this.key){
      this.key=key;this.canvas.width=Math.round(width);this.canvas.height=Math.round(height);
      const sky=target.createLinearGradient(0,0,0,height);sky.addColorStop(0,'#e4eddc');sky.addColorStop(.42,'#f2f6e9');sky.addColorStop(1,'#d5e3c7');target.fillStyle=sky;target.fillRect(0,0,width,height);
      target.beginPath();target.moveTo(-width*.1,height*.37);target.lineTo(width*.35,height*.24);target.lineTo(width*.8,height*.30);target.lineTo(width*1.1,height*.36);target.lineTo(width*1.1,height);target.lineTo(-width*.1,height);target.closePath();target.fillStyle='#e8efdf';target.fill();
      const path=(points:number[][],close=true)=>{target.beginPath();points.forEach((point,index)=>{const[x,y]=cityPlane(point,width,height);index?target.lineTo(x,y):target.moveTo(x,y);});if(close)target.closePath();};
      for(const points of place.layers.green){path(points);target.fillStyle='#b6c99abb';target.fill();}
      for(const points of place.layers.water){path(points);target.fillStyle='#9dbdb2e0';target.fill();}
      for(const points of place.layers.road){path(points,false);target.strokeStyle='#c0ceae';target.lineWidth=8.4;target.stroke();target.strokeStyle='#fcfff4';target.lineWidth=5.2;target.stroke();}
      for(const points of [...place.layers.building].sort((a,b)=>b[0][1]-a[0][1])){
        path(points);target.fillStyle='#9aaf7dbb';target.fill();target.strokeStyle='#7d966aaa';target.lineWidth=.9;target.stroke();
        const roof=points.map(([x,y])=>[x,y+.017]);path(roof);target.fillStyle='#f4f8eaf0';target.fill();target.strokeStyle='#9fb385b3';target.stroke();
      }
      const mist=target.createLinearGradient(0,height*.24,0,height*.80);mist.addColorStop(0,'#eff6e84d');mist.addColorStop(.6,'#eff6e800');mist.addColorStop(1,'#eff6e810');target.fillStyle=mist;target.fillRect(0,0,width,height);
    }
    if(this.canvas&&target)context.drawImage(this.canvas,0,0,width,height);
    else{context.fillStyle='#edf5e3';context.fillRect(0,0,width,height);}
  }
  dispose(){this.disposed=true;if(this.canvas){this.canvas.width=1;this.canvas.height=1;}this.canvas=null;this.context=null;this.key='';}
}

export default ARFallback;
