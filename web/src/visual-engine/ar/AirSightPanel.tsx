import { useCallback,useEffect,useMemo,useRef,useState } from 'react';
import { ArrowLeft,ArrowUpRight,Camera,Clock3,GitBranch,Layers,MapPin,ShieldCheck,Wind } from 'lucide-react';
import { clockText,dateText } from '../../data/adapters';
import { getPollutant } from '../../data/pollutants';
import { checkStressRobustness } from '../../domain/robustness';
import { useVisualEngine } from '../core/VisualState';
import { useVisualScene,type VisualRuntime } from '../core/VisualRuntime';
import EvidenceBadge from '../core/EvidenceBadge';
import AirSightAR from './AirSightAR';
import CameraSession,{type CameraAccess,type CameraState} from './CameraSession';
import { arProjection } from './ARProjectionLayer';
import { simulationPlace } from './ARFallback';
import './airsight.css';

export function browserCameraAccess():CameraAccess {
  const available=typeof navigator!=='undefined'&&!!navigator.mediaDevices?.getUserMedia;
  return {secure:typeof isSecureContext!=='undefined'&&isSecureContext,available,request:()=>{
    if(!available)return Promise.reject(new Error('Camera API unavailable'));
    return navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
  }};
}
export interface AirSightPanelProps { active?:boolean;onOpenFuture?:()=>void }
export default function AirSightPanel({active=true,onOpenFuture}:AirSightPanelProps) {
  const {state,frame,store}=useVisualEngine();
  const pollutant=getPollutant(frame.pollutant);
  const stage=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),video=useRef<HTMLVideoElement>(null),engine=useRef<AirSightAR|null>(null),session=useRef<CameraSession|null>(null);
  const [camera,setCamera]=useState<CameraState>({mode:'simulation',reason:'AR SIMULATION · 尚未请求相机。'});
  const projection=useMemo(()=>arProjection(frame,state),[frame,state.data]);
  const {place,exact}=simulationPlace(frame.selected);
  const factory=useCallback((_runtime:VisualRuntime)=>{
    if(!canvas.current)return null;const scene=new AirSightAR(canvas.current);engine.current=scene;return scene;
  },[]);
  const runtime=useVisualScene('air-sight',factory,active&&state.page==='airsight');
  useEffect(()=>{
    if(!runtime||!stage.current||!active)return;
    const resize=()=>{const node=stage.current;if(node&&runtime.scenes.getScene()==='air-sight')runtime.scenes.resize(node.clientWidth,node.clientHeight,runtime.animation.getBudget().pixelRatio);};
    resize();const observer=new ResizeObserver(resize);observer.observe(stage.current);return()=>observer.disconnect();
  },[runtime,active]);
  useEffect(()=>{
    const manager=new CameraSession({
      state:next=>{setCamera(next);store.patch({arEnabled:next.mode==='camera'});},
      stream:stream=>{
        engine.current?.setCamera(!!stream);runtime?.animation.invalidate();
        const element=video.current;if(!element)return;element.pause();element.srcObject=stream as MediaStream|null;
        if(stream)void element.play().catch(()=>manager.suspend('相机画面无法播放，已回到 AR SIMULATION。'));
      },
    });
    session.current=manager;
    const visibility=()=>{if(document.hidden)manager.suspend('页面已隐藏；相机已停止，返回后继续使用 AR SIMULATION。');};
    document.addEventListener('visibilitychange',visibility);
    return()=>{document.removeEventListener('visibilitychange',visibility);manager.dispose();if(session.current===manager)session.current=null;store.patch({arEnabled:false});};
  },[runtime,store]);
  useEffect(()=>{session.current?.syncHost({data:state.data,active:active&&state.page==='airsight',enabled:state.arEnabled});},[runtime,active,state.page,state.data,state.arEnabled,camera.mode]);
  const requestCamera=()=>{if(!active||state.page!=='airsight')return;void session.current?.open(browserCameraAccess());};
  const openFuture=()=>{store.patch({page:'futures'});onOpenFuture?.();};
  const selected=state.selectedFuture,validSelected=selected&&selected.datasetVersion.generatedAt===state.data.meta.generated_at&&selected.datasetVersion.label===state.data.meta.dataset_label?selected:null;
  const selectedCheck=validSelected?.parentId?checkStressRobustness(validSelected.evaluation.relativeLoad,validSelected.parentEvaluation.relativeLoad,state.stressPercent,1,state.data.meta.source):null;
  const time=state.selectedTime===0?'NOW':`${state.selectedTime>0?'+':''}${state.selectedTime.toFixed(state.selectedTime%1?1:0)}h`;
  return <section className="as-panel" aria-label="AirSight 未来空气叠加" data-airsight-mode={camera.mode} data-airsight-station={state.selectedStation} data-airsight-time={state.selectedTime}>
    <header className="as-heading"><div><span>AIRSIGHT / LOOK A FEW HOURS AHEAD</span><h2>透过屏幕，<br/><em>看见空气的未来。</em></h2><p>Look through the screen and see the air a few hours ahead.</p></div><div className="as-mode-control" role="group" aria-label="AirSight 画面来源"><button className={camera.mode!=='camera'?'active':''} aria-pressed={camera.mode!=='camera'} onClick={()=>session.current?.suspend()}><Layers size={14}/><span>SIMULATION<small>离线城市示例</small></span></button><button className={camera.mode==='camera'?'active':''} aria-pressed={camera.mode==='camera'} aria-label="显式开启 CAMERA 相机" disabled={camera.mode==='pending'} onClick={requestCamera}><Camera size={15}/><span>CAMERA<small>{camera.mode==='pending'?'等待授权':'点击后请求相机'}</small></span></button></div></header>
    <div className={`as-viewfinder ${camera.mode==='camera'?'camera':''}`}>
      <div className="as-view-top"><span><i/>{camera.mode==='camera'?'CAMERA OVERLAY':'AR SIMULATION'}</span><EvidenceBadge kinds={[frame.metadata.isMock?'DEMO':frame.metadata.sourceType==='MODEL'?'MODEL FORECAST':'REAL DATA','VISUAL METAPHOR']} compact/></div>
      <div className="as-frame-meta">
      <div className="as-location"><MapPin size={13}/><div><span>所选数据节点 · 不是相机定位</span><strong>{frame.selected.name}</strong><small>{frame.selected.lat.toFixed(4)}°N / {frame.selected.lon.toFixed(4)}°E</small></div></div>
      <div className="as-time"><span>BROWSE FRAME</span><strong>{time}<small>{clockText(state.data,frame.timestamp)}</small></strong><p>{dateText(state.data,frame.timestamp)}{state.selectedTime<0?' · 样例回放':''}</p></div>
      <div className="as-air-reading"><span>{pollutant.label} · 同一预测</span><strong>{projection.value.toFixed(1)}<small>µg/m³</small></strong><p>{frame.selected.stateLabel}<small>{frame.selected.state}</small></p></div>
      </div>
      <div className="as-visual-viewport" ref={stage} aria-label="空气视觉膜与同一数据序列的示意趋势舞台">
        <video ref={video} className="as-video" muted autoPlay playsInline aria-label="用户授权的本地相机画面" hidden={camera.mode!=='camera'}/>
        <canvas ref={canvas} className="as-canvas" aria-hidden="true"/>
      </div>
      <div className="as-view-bottom"><div><span>同一数据的 24h 趋势</span><small>变化率 {projection.delta>0?'+':''}{projection.delta.toFixed(1)} µg/m³/h</small></div><div data-wind-source={projection.windSource}><Wind size={13}/><span>{projection.windDirection===null?'风向未提供':`${projection.windDirection.toFixed(0)}°${projection.windSource==='illustrative'?' · 示例风向':' · 导入声明'}`}</span></div></div>
      <div className="as-background-credit">{camera.mode==='camera'?'相机画面未进行位置识别或空气测量':`${place.name} · 项目简化地理背景${exact?'':' / 不匹配所选节点位置'}`}<small>屏幕空气膜不代表物理空间配准或真实三维污染云</small></div>
    </div>
    <p className={`as-camera-status ${camera.mode==='pending'?'pending':''}`} role="status"><ShieldCheck size={13}/>{camera.reason}</p>
    <div className="as-context"><div><span>READ ONE DATA FRAME</span><h3>画面换了，依据仍然一致。</h3><p>相机只是背景。所选站点、时刻与空气值来自全局数据；叠加不会从视频推断污染，也不自动请求定位。</p><label>数据节点<select aria-label="AirSight 数据节点" value={state.selectedStation} onChange={event=>store.setStation(event.target.value)}>{state.data.stations.map(station=><option key={station.id} value={station.id}>{station.name}</option>)}</select></label></div><div className="as-action"><span>ACTION FUTURE / 保留锚点</span>{validSelected?<><h3>{clockText(state.data,validSelected.evaluation.input.startTime)}<small>– {clockText(state.data,validSelected.evaluation.endTime)}</small></h3><p>{state.data.stations.find(station=>station.id===validSelected.evaluation.input.stationId)?.name} · 已选 {validSelected.label}</p><small>{validSelected.parentId?selectedCheck?.passed?`当前 ±${state.stressPercent}% 检查保留优势；不代表医学风险。`:'当前压力下优势不足；此处保留你的选择，不推荐调整。':'原计划是比较对照，不作为改善推荐。'}</small></>:<><h3>先比较，再选择。</h3><p>尚未选择可追溯的行动未来。</p><small>这里不会用浓度最低的一个整点，代替完整活动的积分计算。</small></>}<button onClick={openFuture}>比较完整活动安排 <GitBranch size={13}/><ArrowUpRight size={12}/></button></div></div>
    <footer className="as-boundary"><EvidenceBadge kinds={[...frame.metadata.evidence,'VISUAL METAPHOR',...(camera.mode!=='camera'?['SIMULATED' as const]:[])]}/><p>Camera Overlay / AR Simulation 为屏幕视觉表达，没有 SLAM、WebXR 空间配准、定位或相机空气测量。五项共用固定视觉尺度，空气状态不是 AQI 或医学风险；示例风向不是真实风。正式数据没有风字段时保持空缺。</p><p>模拟背景由原项目 OpenStreetMap / Overture 地理资料简化，房屋阴影与透视为示意，未使用实测建筑高度。© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noreferrer">Overture Maps Foundation</a> · <a href="https://doi.org/10.5281/zenodo.8174931" target="_blank" rel="noreferrer">Qian Shi et al. (2023)</a></p><button onClick={()=>{session.current?.suspend();store.patch({page:'world',visualMode:'breath'});}}><ArrowLeft size={13}/>回到此时刻的城市</button></footer>
  </section>;
}
