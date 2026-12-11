import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const directory=path.dirname(fileURLToPath(import.meta.url));
const sourcePath=path.resolve(directory,'../../data/tianxin-geography.json');
const geography=JSON.parse(await fs.readFile(sourcePath,'utf8'));
const data=JSON.parse(await fs.readFile(path.resolve(directory,'../../data/demo-data.json'),'utf8'));
const cell=.005,index=new Map(),large=[];
const bounds=coordinates=>{const result=[Infinity,Infinity,-Infinity,-Infinity];const visit=items=>{if(typeof items[0]==='number'){result[0]=Math.min(result[0],items[0]);result[1]=Math.min(result[1],items[1]);result[2]=Math.max(result[2],items[0]);result[3]=Math.max(result[3],items[1]);}else items.forEach(visit);};visit(coordinates);return result;};
for(const feature of geography.features){
  if(!['building','road','green','water'].includes(feature.properties.kind))continue;
  const box=bounds(feature.geometry.coordinates),point=[(box[0]+box[2])/2,(box[1]+box[3])/2],entry={feature,point,box};
  const left=Math.floor(box[0]/cell),right=Math.floor(box[2]/cell),bottom=Math.floor(box[1]/cell),top=Math.floor(box[3]/cell);
  if((right-left+1)*(top-bottom+1)>30){large.push(entry);continue;}
  for(let x=left;x<=right;x++)for(let y=bottom;y<=top;y++){const key=`${x}/${y}`;if(!index.has(key))index.set(key,[]);index.get(key).push(entry);}
}
const simplify=(ring,max=32)=>ring.filter((_,i)=>i%Math.max(1,Math.ceil(ring.length/max))===0).map(coordinate=>coordinate.slice(0,2));
const places={};
for(const station of data.stations){
  const gx=Math.floor(station.lon/cell),gy=Math.floor(station.lat/cell),found=new Set();
  for(let x=gx-3;x<=gx+3;x++)for(let y=gy-3;y<=gy+3;y++)for(const entry of index.get(`${x}/${y}`)??[])found.add(entry);
  large.forEach(entry=>found.add(entry));
  const near=[...found].filter(entry=>entry.box[0]<=station.lon+.014&&entry.box[2]>=station.lon-.014&&entry.box[1]<=station.lat+.014&&entry.box[3]>=station.lat-.014);
  near.sort((a,b)=>(a.point[0]-station.lon)**2+(a.point[1]-station.lat)**2-((b.point[0]-station.lon)**2+(b.point[1]-station.lat)**2));
  const layers={building:[],road:[],green:[],water:[]},limits={building:70,road:20,green:5,water:3};
  const distributed=[];
  for(const kind of Object.keys(layers)){
    const bins=new Map();
    for(const entry of near.filter(entry=>entry.feature.properties.kind===kind)){
      const x=Math.max(0,Math.min(3,Math.floor((entry.point[0]-station.lon+.014)/.028*4))),y=Math.max(0,Math.min(3,Math.floor((entry.point[1]-station.lat+.014)/.028*4))),key=`${x}/${y}`;
      if(!bins.has(key))bins.set(key,[]);bins.get(key).push(entry);
    }
    // Round-robin neighbourhood cells instead of clustering every footprint at the selected point.
    let more=true;while(more){more=false;for(const queue of bins.values())if(queue.length){distributed.push(queue.shift());more=true;}}
  }
  for(const {feature} of distributed){
    const kind=feature.properties.kind;if(layers[kind].length>=limits[kind])continue;
    const geometry=feature.geometry;
    const paths=geometry.type==='Polygon'?[geometry.coordinates[0]]:geometry.type==='MultiPolygon'?geometry.coordinates.map(polygon=>polygon[0]):geometry.type==='LineString'?[geometry.coordinates]:geometry.type==='MultiLineString'?geometry.coordinates:[];
    for(const ring of paths){
      if(layers[kind].length>=limits[kind])break;
      const points=simplify(ring,kind==='building'?20:40).map(([lon,lat])=>[Number(((lon-station.lon)/.014).toFixed(4)),Number(((lat-station.lat)/.014).toFixed(4))]);
      if(points.length<2)continue;
      const xs=points.map(point=>point[0]),ys=points.map(point=>point[1]);if(Math.min(...xs)>1.3||Math.max(...xs)<-1.3||Math.min(...ys)>1.3||Math.max(...ys)<-1.3)continue;
      layers[kind].push(points);
    }
  }
  places[station.id]={name:station.name,lon:station.lon,lat:station.lat,layers};
}
const artifact={schema:'ecobreath-arsight-background-1.0',source:'Project tianxin-geography.json, simplified ground geometry only; no camera pose or building heights.',boundsScaleDegrees:.014,attribution:'OpenStreetMap contributors / Overture Maps Foundation / Qian Shi et al. (2023), per supplied project attribution.',places};
await fs.writeFile(path.join(directory,'ar-city-background.json'),JSON.stringify(artifact));
console.log(JSON.stringify({places:Object.keys(places).length,bytes:Buffer.byteLength(JSON.stringify(artifact)),sourceFeatures:geography.features.length,footprints:Object.values(places).reduce((sum,place)=>sum+place.layers.building.length,0)}));
