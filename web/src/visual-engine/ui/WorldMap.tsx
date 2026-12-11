import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import maplibregl, { type GeoJSONSource, type Map as GLMap } from 'maplibre-gl';
import { Compass, Layers3, LocateFixed, Minus, Plus, Satellite, Scan, Settings2, X } from 'lucide-react';
import { useGeography } from '../../data/useGeography';
import boundary from '../../data/tianxin-boundary.json';
import { createCityMapStyle } from '../../components/cityMapStyle';
import { useVisualEngine } from '../core/VisualState';
import { useVisualRuntime, useVisualTelemetry } from '../core/VisualRuntime';
import { buildNetwork } from '../network/InformationNervousSystem';
import NetworkOverlay from '../network/NetworkOverlay';
import { WorldSensingOverlay } from './WorldSensing';
import AirTerrain from '../terrain/AirTerrain';
import TerrainFallbackCanvas from '../terrain/TerrainFallbackCanvas';
import WorldScene from '../core/WorldScene';
import { BreathField } from '../field/BreathField';
import { BreathGlyph } from '../dna/BreathGlyph';
import type { VisualStation } from '../types/visual.types';
import type { ImageryConfig } from '../../components/ImagerySettings';
import { researchCenter, researchCoverZoom, researchOverview } from './worldMapCamera';
import { connectWorldImagery, validImageryConfig, type WorldImageryStatus } from './worldMapImagery';
import './world-map.css';

type CellPortal = { station: VisualStation; element: HTMLButtonElement };
// UI insets follow the actual map stage. On phones, titles and the timeline are outside it.
function cameraInsets(width:number,height:number){
 return {top:24,left:24,right:24,bottom:Math.min(48,height*.16)};
}
export default function WorldMap({onInspect,onTerrain,imagery=null,onOpenImagery}:{onInspect:()=>void;onTerrain?:(terrain:AirTerrain|null)=>void;imagery?:ImageryConfig|null;onOpenImagery?:()=>void}) {
 const {state,frame,store}=useVisualEngine(),runtime=useVisualRuntime();
 const host=useRef<HTMLDivElement>(null),map=useRef<GLMap|null>(null),field=useRef<BreathField|null>(null),rebuildRef=useRef<(()=>void)|null>(null);
 const framing=useRef<'neighborhood'|'overview'|'free'>('neighborhood');
 const [framingMode,setFramingMode]=useState<'neighborhood'|'overview'>('neighborhood');
 const [basemap,setBasemap]=useState<'local'|'imagery'>('local'),[imageryStatus,setImageryStatus]=useState<WorldImageryStatus>('idle'),[imageryRetry,setImageryRetry]=useState(0);
 const imageryActive=basemap==='imagery'&&validImageryConfig(imagery)&&imageryStatus!=='error';
 const imageryActiveRef=useRef(imageryActive);imageryActiveRef.current=imageryActive;
 const latest=useRef({state,frame,onInspect,onTerrain});latest.current={state,frame,onInspect,onTerrain};
 const [ready,setReady]=useState(false),[failed,setFailed]=useState(''),[portals,setPortals]=useState<CellPortal[]>([]),[detail,setDetail]=useState(false),[tilt,setTilt]=useState(false);
 const geography=useGeography(state.page==='world');
 const startReady=!!geography.collection&&(state.page==='world'||ready);
 const [mapAttempt,setMapAttempt]=useState(0);
 const [diagnostics,setDiagnostics]=useState('');
 const [terrainInstance,setTerrainInstance]=useState<AirTerrain|null>(null);
 const [terrainDiagnostics,setTerrainDiagnostics]=useState('');
 const metrics=useVisualTelemetry();
 const [viewport,setViewport]=useState({width:1,height:1,revision:0});
 const [cameraSnapshot,setCameraSnapshot]=useState('');
 const network=useMemo(()=>state.visualMode==='network'?buildNetwork(frame,state,metrics?.budget):null,[frame,state.visualMode,state.selectedHorizon,state.networkView,state.selectedStation,state.demoChannels,metrics?.budget.tier]);
 const selected=frame.selected,coordinateKey=frame.stations.map(s=>`${s.stationId}:${s.name}:${s.lon},${s.lat}`).join('|'),boundsKey=frame.field.bounds.join(',');
 const duration=(value:number)=>latest.current.state.reducedMotion||latest.current.state.animationPaused?0:value;
 const constrainLocal=(m:GLMap,focusSelected=false)=>{const box=m.getContainer(),b=latest.current.frame.field.bounds,z=Math.max(m.getZoom(),researchCoverZoom(box.clientWidth,box.clientHeight,b,m.getPitch(),m.getBearing())),center=focusSelected?latest.current.frame.selected:{lon:m.getCenter().lng,lat:m.getCenter().lat};m.setMinZoom(9);m.setMaxBounds([[b[0],b[1]],[b[2],b[3]]]);m.setMinZoom(researchCoverZoom(box.clientWidth,box.clientHeight,b,m.getPitch(),m.getBearing()));m.jumpTo({center:researchCenter(box.clientWidth,box.clientHeight,z,center,b,m.getPitch(),m.getBearing()),zoom:z})};
 const keepSelectedVisible=()=>{const m=map.current;if(!m||framing.current==='overview')return;const box=m.getContainer(),s=latest.current.frame.selected,p=m.project([s.lon,s.lat]),padding=cameraInsets(box.clientWidth,box.clientHeight);if(p.x<padding.left||p.x>box.clientWidth-padding.right||p.y<padding.top||p.y>box.clientHeight-padding.bottom){m.easeTo({center:imageryActiveRef.current?[s.lon,s.lat]:researchCenter(box.clientWidth,box.clientHeight,m.getZoom(),s,latest.current.frame.field.bounds,m.getPitch(),m.getBearing()),duration:duration(240)});setDetail(false)}};
 const applyOverview=(m:GLMap,animate=false)=>{const f=latest.current.frame,b=[...f.field.bounds] as [number,number,number,number];for(const s of f.stations){b[0]=Math.min(b[0],s.lon);b[1]=Math.min(b[1],s.lat);b[2]=Math.max(b[2],s.lon);b[3]=Math.max(b[3],s.lat)}const view=researchOverview(m.getContainer().clientWidth,m.getContainer().clientHeight,b);m.setMinZoom(9);m.setMaxBounds(null);m.jumpTo({pitch:0,bearing:0});m.setMaxBounds([[view.envelope[0],view.envelope[1]],[view.envelope[2],view.envelope[3]]]);m.setMinZoom(view.zoom);m.easeTo({center:view.center,zoom:view.zoom,pitch:0,bearing:0,duration:animate?duration(300):0})};
 const fit=()=>{const m=map.current;if(!m)return;framing.current='overview';setFramingMode('overview');applyOverview(m,true);setDetail(false);setTilt(false)};
 const browseLocal=()=>{const m=map.current;if(!m)return;framing.current='neighborhood';setFramingMode('neighborhood');if(imageryActiveRef.current){const b=latest.current.frame.field.bounds;m.setMinZoom(9);m.setMaxBounds([[b[0]-.3,b[1]-.3],[b[2]+.3,b[3]+.3]]);m.easeTo({center:[latest.current.frame.selected.lon,latest.current.frame.selected.lat],zoom:Math.max(m.getZoom(),12.6),duration:duration(300)})}else constrainLocal(m,true);setDetail(false)};
 useEffect(()=>{
  if(!host.current||!runtime||!geography.collection||!startReady)return;
  let m:GLMap|null=null,observer:ResizeObserver|null=null,unregister:(()=>void)|null=null;
  const markers:maplibregl.Marker[]=[],labels:maplibregl.Marker[]=[];
  let terrain:AirTerrain|null=null;
  const popup=new maplibregl.Popup({maxWidth:'280px'});
  let closed=false;
  const rebuild=()=>{
   if(!m||closed)return;markers.splice(0).forEach(p=>p.remove());
   const cells:CellPortal[]=[],occupied:{x:number;y:number}[]=[];
   const stations=[...latest.current.frame.stations].sort((a,b)=>Number(b.stationId===latest.current.state.selectedStation)-Number(a.stationId===latest.current.state.selectedStation));
   for(const s of stations){const p=m.project([s.lon,s.lat]);if(p.x<0||p.y<0||p.x>m.getContainer().clientWidth||p.y>m.getContainer().clientHeight)continue;
    if(s.stationId!==latest.current.state.selectedStation&&occupied.some(o=>Math.hypot(o.x-p.x,o.y-p.y)<24))continue;occupied.push(p);
    const element=document.createElement('button');element.type='button';element.className='bv-air-marker';element.setAttribute('aria-label',`空气指纹 ${s.name}`);
    element.addEventListener('click',()=>{store.setStation(s.stationId);latest.current.onInspect()});
    markers.push(new maplibregl.Marker({element,anchor:'center'}).setLngLat([s.lon,s.lat]).addTo(m));cells.push({station:s,element});
   }setPortals(cells);
  };
  rebuildRef.current=rebuild;
  try{
   const area=latest.current.frame.field.bounds,initialMin=researchCoverZoom(host.current.clientWidth,host.current.clientHeight,area),initialZoom=Math.max(12.6,initialMin);
   m=new maplibregl.Map({container:host.current,style:createCityMapStyle(geography.collection,boundary as unknown as maplibregl.GeoJSONSourceSpecification['data']),center:researchCenter(host.current.clientWidth,host.current.clientHeight,initialZoom,latest.current.frame.selected,area),zoom:initialZoom,minZoom:initialMin,maxZoom:18.5,maxBounds:[[area[0],area[1]],[area[2],area[3]]],maxPitch:60,attributionControl:false,canvasContextAttributes:{antialias:true},localIdeographFontFamily:'Microsoft YaHei'});
   map.current=m;m.addControl(new maplibregl.AttributionControl({compact:true}),'bottom-right');
   m.on('load',()=>{if(closed||!m)return;try{
    const b=latest.current.frame.field.bounds;m.addSource('world-research-extent',{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]],[b[0],b[1]]]]}}});m.addLayer({id:'world-research-extent',type:'line',source:'world-research-extent',paint:{'line-color':'#557569','line-width':1,'line-opacity':.65,'line-dasharray':[4,3]}});
    const engine=new BreathField(m);field.current=engine;m.addLayer(engine.layer,'road-local-edge');terrain=new AirTerrain(m);m.addLayer(terrain.layer,'road-local-edge');setTerrainInstance(terrain);latest.current.onTerrain?.(terrain);unregister=runtime.scenes.register('world',new WorldScene(engine,terrain));runtime.scenes.setFrame(latest.current.frame,latest.current.state);if(latest.current.state.page==='world')runtime.scenes.setScene('world');
    const names:[string,number,number][]=[['湘江',112.96,28.067],['天心区',113.02,28.11],['洋湖',112.923,28.138],['暮云',113.014,28.005],['东侧周边',113.07,28.113]];
    names.forEach(([text,lon,lat])=>{const el=document.createElement('span');el.className='bv-map-label';el.textContent=text;el.setAttribute('aria-hidden','true');labels.push(new maplibregl.Marker({element:el}).setLngLat([lon,lat]).addTo(m!))});
    setReady(true);rebuild();
   }catch(e){if(runtime.scenes.getScene()==='world')runtime.scenes.setScene(null);unregister?.();unregister=null;field.current?.dispose();terrain?.dispose();latest.current.onTerrain?.(null);setFailed((e as Error).message)}});
   m.on('moveend',()=>{rebuild();if(m&&!closed){const b=m.getBounds();setCameraSnapshot(JSON.stringify({center:m.getCenter().toArray(),zoom:m.getZoom(),minZoom:m.getMinZoom(),pitch:m.getPitch(),bearing:m.getBearing(),bounds:[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]}))}});
   m.on('dragstart',()=>{if(framing.current!=='overview')framing.current='free'});
   const retainLocalGround=()=>{if(m&&!closed&&!imageryActiveRef.current&&framing.current!=='overview')constrainLocal(m)};m.on('pitchend',retainLocalGround);m.on('rotateend',retainLocalGround);
   m.on('move',()=>{if(m&&['network','sensing'].includes(latest.current.state.visualMode))setViewport(v=>({...v,revision:v.revision+1}))});
   m.on('click',e=>{if(!m||(e.originalEvent.target as Element)?.closest('button'))return;const f=m.queryRenderedFeatures(e.point,{layers:['buildings','building-footprints']})[0];if(!f)return;const p=f.properties??{},body=document.createElement('div');body.className='city-building-info';
    for(const [tag,text] of [['small',p.feature_source==='overture_east_asia'?'OVERTURE / 遥感识别轮廓':'OSM / 社区绘制轮廓'],['strong',String(p.name||'城市建筑')],['p',(p.height_method??p.height_source)==='osm_height'?`数据标注高度 ${p.height} m`:(p.height_method??p.height_source)==='levels_times_3m'?`楼层推算高度 ${p.height} m`:'高度缺失 · 8 m 仅为示意体块']]){const el=document.createElement(tag);el.textContent=text;body.append(el)}
    popup.setLngLat(e.lngLat).setDOMContent(body).addTo(m);
   });
   observer=new ResizeObserver(()=>{if(!m||closed||!host.current||latest.current.state.page!=='world'||host.current.clientWidth<=0||host.current.clientHeight<=0)return;m.resize();if(framing.current==='overview')applyOverview(m);else if(!imageryActiveRef.current)constrainLocal(m,framing.current==='neighborhood');else keepSelectedVisible();setViewport(v=>({width:host.current!.clientWidth,height:host.current!.clientHeight,revision:v.revision+1}));runtime.scenes.resize(host.current.clientWidth,host.current.clientHeight,Math.min(2,devicePixelRatio));runtime.animation.invalidate()});observer.observe(host.current);
  }catch(e){setFailed((e as Error).message)}
  const timer=setInterval(()=>{if(field.current&&latest.current.state.page==='world'){const d=field.current.getDiagnostics();setDiagnostics(JSON.stringify(d));if(terrain)setTerrainDiagnostics(JSON.stringify(terrain.getDiagnostics()));if(d.gpu==='error'){setFailed(d.error??'GPU 场渲染失败');if(runtime.scenes.getScene()==='world')runtime.scenes.setScene(null)}}},2000);
  return()=>{closed=true;clearInterval(timer);observer?.disconnect();if(runtime.scenes.getScene()==='world')runtime.scenes.setScene(null);unregister?.();field.current?.dispose();terrain?.dispose();latest.current.onTerrain?.(null);markers.forEach(p=>p.remove());labels.forEach(p=>p.remove());popup.remove();m?.remove();field.current=null;map.current=null;rebuildRef.current=null;setReady(false);setTerrainInstance(null);setPortals([])};
 },[runtime,geography.collection,startReady,mapAttempt]);
 useEffect(()=>{if(!ready||!runtime)return;if(state.page!=='world'){map.current?.stop();if(runtime.scenes.getScene()==='world')runtime.scenes.setScene(null);return}const m=map.current;if(!m||!host.current)return;m.resize();runtime.scenes.setFrame(frame,state);runtime.scenes.setScene('world');runtime.scenes.resize(host.current.clientWidth,host.current.clientHeight,runtime.animation.getBudget().pixelRatio);rebuildRef.current?.();m.triggerRepaint()},[ready,runtime,state.page]);
 useEffect(()=>{if(ready)rebuildRef.current?.()},[ready,coordinateKey,state.selectedStation]);
 useEffect(()=>{if(ready&&state.page==='world')keepSelectedVisible()},[ready,state.selectedStation,coordinateKey]);
 useEffect(()=>{if(!ready)return;for(const p of portals){p.element.setAttribute('aria-pressed',String(p.station.stationId===state.selectedStation));p.element.title=`${frame.stations.find(s=>s.stationId===p.station.stationId)?.value.toFixed(1)} µg/m³`;p.element.classList.toggle('selected',p.station.stationId===state.selectedStation)}},[frame,ready,portals,state.selectedStation]);
 useEffect(()=>{if(state.reducedMotion||state.animationPaused)map.current?.stop()},[state.reducedMotion,state.animationPaused]);
 useEffect(()=>{if(imagery){setBasemap('imagery');setImageryStatus('idle')}else{setBasemap('local');setImageryStatus('idle')}},[imagery]);
 useEffect(()=>{const m=map.current;if(!m||!ready||state.page!=='world'||basemap!=='imagery'||!validImageryConfig(imagery))return;return connectWorldImagery(m,imagery,setImageryStatus)},[ready,state.page,basemap,imagery,imageryRetry]);
 useEffect(()=>{const m=map.current;if(!m||!ready||state.page!=='world')return;const b=frame.field.bounds;(m.getSource('world-research-extent') as GeoJSONSource|undefined)?.setData({type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]],[b[0],b[1]]]]}});if(framing.current==='overview'){applyOverview(m);return}if(imageryActive){m.setMinZoom(9);m.setMaxBounds([[b[0]-.3,b[1]-.3],[b[2]+.3,b[3]+.3]])}else constrainLocal(m)},[ready,state.page,imageryActive,boundsKey]);
 useEffect(()=>{if(!ready||state.page!=='world'||state.visualMode!=='terrain')return;const m=map.current;if(!m)return;framing.current='neighborhood';setFramingMode('neighborhood');if(!imageryActiveRef.current){const box=m.getContainer(),b=latest.current.frame.field.bounds,z=Math.max(m.getZoom(),researchCoverZoom(box.clientWidth,box.clientHeight,b,52,-12));m.setMinZoom(9);m.setMaxBounds([[b[0],b[1]],[b[2],b[3]]]);m.setMinZoom(researchCoverZoom(box.clientWidth,box.clientHeight,b,52,-12));m.easeTo({center:researchCenter(box.clientWidth,box.clientHeight,z,latest.current.frame.selected,b,52,-12),zoom:z,pitch:52,bearing:-12,duration:duration(850)})}else m.easeTo({pitch:52,bearing:-12,duration:duration(850)});setTilt(true)},[ready,state.page,state.visualMode,state.reducedMotion,state.animationPaused]);
 const changeTilt=()=>{const m=map.current;if(!m)return;if(framing.current==='overview')browseLocal();const pitch=tilt?0:45;if(!imageryActiveRef.current){const box=m.getContainer(),b=latest.current.frame.field.bounds,z=Math.max(m.getZoom(),researchCoverZoom(box.clientWidth,box.clientHeight,b,pitch,m.getBearing()));m.setMinZoom(9);m.setMinZoom(researchCoverZoom(box.clientWidth,box.clientHeight,b,pitch,m.getBearing()));m.easeTo({center:researchCenter(box.clientWidth,box.clientHeight,z,{lon:m.getCenter().lng,lat:m.getCenter().lat},b,pitch,m.getBearing()),zoom:z,pitch,duration:duration(600)})}else m.easeTo({pitch,duration:duration(600)});setTilt(!tilt)};
 const inspectSelected=()=>{const m=map.current;if(!m)return;framing.current='neighborhood';setFramingMode('neighborhood');setDetail(true);if(!imageryActiveRef.current){const box=m.getContainer(),b=latest.current.frame.field.bounds,z=Math.max(16,researchCoverZoom(box.clientWidth,box.clientHeight,b,40,0));m.setMinZoom(9);m.setMaxBounds([[b[0],b[1]],[b[2],b[3]]]);m.setMinZoom(researchCoverZoom(box.clientWidth,box.clientHeight,b,40,0));m.easeTo({center:researchCenter(box.clientWidth,box.clientHeight,z,selected,b,40,0),zoom:z,pitch:40,bearing:0,duration:duration(650)})}else m.easeTo({center:[selected.lon,selected.lat],zoom:16,pitch:40,duration:duration(650)});setTilt(true)};
 const chooseImagery=()=>{if(validImageryConfig(imagery)){setBasemap('imagery');setImageryStatus('idle');setImageryRetry(value=>value+1)}else onOpenImagery?.()};
 return <div className="bv-map" data-map-ready={ready} data-map-framing={framingMode} data-map-basemap={imageryActive?'imagery':'local'} data-map-camera={cameraSnapshot} data-imagery-status={imageryStatus} data-geography-status={geography.snapshot.status} data-geography-features={geography.snapshot.featureCount} data-geography-timing={JSON.stringify(geography.snapshot)} data-terrain-diagnostics={terrainDiagnostics} data-map-mode={state.visualMode} data-engine-diagnostics={diagnostics} aria-label="长沙天心全域、洋湖与东侧周边真实城市底图及数据插值呼吸场">
  <div className="bv-map-viewport">
  <div ref={host} className="bv-map-canvas"/>
  {terrainInstance&&<TerrainFallbackCanvas terrain={terrainInstance} active={state.page==='world'&&state.visualMode==='terrain'}/>}
  {ready&&network&&<NetworkOverlay graph={network} width={viewport.width} height={viewport.height} project={p=>map.current?.project([p.lon,p.lat])??{x:0,y:0}} paused={state.animationPaused} reduced={state.reducedMotion} onNode={node=>{if(node.stationId)store.setStation(node.stationId)}}/>}
  {ready&&state.visualMode==='sensing'&&<WorldSensingOverlay width={viewport.width} height={viewport.height} project={p=>map.current?.project([p.lon,p.lat])??{x:0,y:0}}/>}
  {portals.map(p=>createPortal(<><BreathGlyph station={frame.stations.find(s=>s.stationId===p.station.stationId)??p.station} frame={frame} mini/><span>{p.station.name}</span></>,p.element,p.station.stationId))}
  {!ready&&!failed&&!geography.error&&<div className="bv-map-loading"><i/><strong>正在唤醒城市</strong><span>载入真实街区、建筑与统一空气帧</span></div>}
  {(failed||geography.error)&&<div className="bv-map-fallback"><strong>城市地图未能载入</strong><p>{geography.error||failed}</p><p>空气数据与决策计算仍可使用。</p><button type="button" className="bv-button" onClick={()=>{setFailed('');geography.retry();setMapAttempt(value=>value+1)}}>重试城市地图</button></div>}
  </div>
  <div className="bv-map-controls"><div className="bv-map-basemaps" role="group" aria-label="底图来源"><button aria-pressed={basemap==='local'||imageryStatus==='error'} onClick={()=>{setBasemap('local');setImageryStatus('idle')}}><Layers3 size={15}/><span>空间地图</span></button><button aria-pressed={imageryActive} onClick={chooseImagery}><Satellite size={15}/><span>{imagery?.provider==='maptiler'?'授权影像':'天地图'}</span></button>{onOpenImagery&&<button aria-label="设置天地图与授权影像" onClick={onOpenImagery}><Settings2 size={15}/></button>}</div><div className="bv-map-camera-tools"><button aria-label="呼吸地图放大" onClick={()=>map.current?.zoomIn({duration:duration(180)})}><Plus size={16}/></button><button aria-label="呼吸地图缩小" onClick={()=>map.current?.zoomOut({duration:duration(180)})}><Minus size={16}/></button><button aria-label="查看完整研究区域" onClick={fit}><LocateFixed size={16}/></button><button aria-label="呼吸地图正北" onClick={()=>map.current?.easeTo({bearing:0,duration:duration(300)})}><Compass size={16}/></button><button aria-pressed={tilt} aria-label="呼吸地图 2D 3D 切换" onClick={changeTilt}>{tilt?'2D':'3D'}</button><button aria-label="下钻到所选空气节点" onClick={inspectSelected}><Scan size={16}/></button></div></div>
  <div className="bv-map-scope"><span>{framingMode==='overview'?(imageryActive?'全域总览 · 线框为空气研究范围':'全域总览 · 框内为研究范围，区外未加载本地地理'):imageryActive?'授权影像 · 空气模拟仍限于研究区域':'街区浏览 · 已限制在本地研究范围'}</span><button type="button" onClick={framingMode==='overview'?browseLocal:fit}>{framingMode==='overview'?'返回街区':'全域总览'}</button></div>
  {basemap==='imagery'&&<div className="bv-map-imagery-status" role="status">{imageryStatus==='loading'?'正在连接授权影像，空间地图保持可用…':imageryStatus==='error'?<>影像暂不可用，已回退空间地图。<button type="button" onClick={chooseImagery}>重试连接</button><button type="button" onClick={onOpenImagery}>检查 Key</button></>:imageryStatus==='ready'?`${imagery?.provider==='tianditu'?'天地图':'MapTiler'} 影像已连接 · 清晰度与日期以当地覆盖为准`:'等待连接影像服务'}</div>}
  {detail&&<button className="bv-map-return" onClick={fit}><X size={13}/>返回全域</button>}
 </div>
}
