import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Clock3, GitBranch, History, Pause, Play, RotateCcw } from 'lucide-react';
import { clockText, dateText } from '../../data/adapters';
import { getPollutant } from '../../data/pollutants';
import { useVisualEngine } from '../core/VisualState';
import { useVisualScene, type VisualRuntime } from '../core/VisualRuntime';
import EvidenceBadge from '../core/EvidenceBadge';
import AirTimeTunnel from './AirTimeTunnel';
import { deriveReplayEvents, replayGate, startReplayPatch, timeSelectionPatch } from './HistoricalReplay';
import './time-tunnel.css';

export interface TimeTunnelPanelProps { active?:boolean; onFork?:()=>void }
export default function TimeTunnelPanel({active=true,onFork}:TimeTunnelPanelProps) {
  const {state,frame,store}=useVisualEngine();
  const pollutant=getPollutant(frame.pollutant);
  const canvas=useRef<HTMLCanvasElement>(null),stage=useRef<HTMLDivElement>(null);
  const [error,setError]=useState('');
  const gate=replayGate(state);
  const gateDescription=gate.reason.replace('DEMO 样例回放','模拟回放');
  const events=useMemo(()=>deriveReplayEvents(state),[state.data,state.demoChannels,state.selectedStation]);
  const factory=useCallback((_runtime:VisualRuntime)=>canvas.current?new AirTimeTunnel(canvas.current,{setTime:hour=>store.setTime(hour),stop:()=>store.patch({timeReplayRunning:false}),isHidden:()=>typeof document!=='undefined'&&document.hidden}):null,[store]);
  const runtime=useVisualScene('time-tunnel',factory,active&&state.page==='explore');
  useEffect(()=>{
    if(!runtime||!stage.current||!active)return;
    const resize=()=>{const node=stage.current;if(!node||runtime.scenes.getScene()!=='time-tunnel')return;runtime.scenes.resize(node.clientWidth,node.clientHeight,runtime.animation.getBudget().pixelRatio);};
    resize();const observer=new ResizeObserver(resize);observer.observe(stage.current);return()=>observer.disconnect();
  },[runtime,active]);
  useEffect(()=>{if(!active||state.page!=='explore'||!gate.available)store.patch({timeReplayRunning:false});},[active,state.page,gate.available,store]);
  useEffect(()=>()=>{store.patch({timeReplayRunning:false});},[store]);
  const select=(hour:number,future=false)=>{try{store.patch(timeSelectionPatch(store.getSnapshot(),hour,future));setError('');if(future)onFork?.();}catch(failure){setError((failure as Error).message);}};
  const replay=()=>{try{if(state.timeReplayRunning)store.patch({timeReplayRunning:false});else store.patch(startReplayPatch(store.getSnapshot()));setError('');}catch(failure){setError((failure as Error).message);}};
  const history=state.selectedTime<0;
  const signedHour=state.selectedTime===0?'NOW':`${state.selectedTime>0?'+':''}${state.selectedTime.toFixed(state.selectedTime%1?1:0)}h`;
  const paused=state.reducedMotion||state.animationPaused;
  return <section className={`bt-time-panel ${paused?'bt-still':''}`} aria-label="空气时间隧道" data-time-tunnel={state.selectedTime} data-replay-running={!!state.timeReplayRunning} data-history-available={gate.available}>
    <header className="bt-heading"><div><span>AIR TIME TUNNEL / SHARED ATMOSPHERE</span><h2>沿时间，查看空气截面。</h2><p>浏览同一节点的时间变化，选择截面或进入行动分叉。</p><p className="bt-coverage">数据覆盖 +0…24h；负时间为模拟回放。NOW 是原序列零点。</p></div><div className="bt-current"><span>{history?'模拟回放':state.selectedTime===0?'PUBLICATION / 发布时刻':'FORECAST / 预测截面'}</span><strong>{signedHour}<small>{clockText(state.data,frame.timestamp)}</small></strong><p>{frame.selected.name} · {pollutant.label} {frame.selected.value.toFixed(1)} {pollutant.unit}</p></div></header>
    <div className="bt-stage">
      <div className="bt-stage-caption"><Clock3 size={17}/><span>节点投影 / 时间透视<small>环与天际线是视觉隐喻，柱高编码浓度。</small></span><EvidenceBadge kinds={[frame.metadata.isMock?'DEMO':frame.metadata.sourceType==='MODEL'?'MODEL FORECAST':'REAL DATA','VISUAL METAPHOR']} compact/></div>
      <div className="bt-canvas-viewport" ref={stage}><canvas ref={canvas} className="bt-canvas" role="img" aria-label={`时间截面示意，${history?'模拟回放':'原预测序列'}，当前 ${signedHour}，${frame.selected.name} ${pollutant.label} ${frame.selected.value.toFixed(1)} 微克每立方米`}/></div>
      <div className="bt-readout"><div><span>{history?'SAMPLE MEMORY / 不是历史观测':`${pollutant.label} / 同一预测`}</span><strong>{frame.selected.stateLabel}</strong></div><small>{dateText(state.data,frame.timestamp)} · {clockText(state.data,frame.timestamp)} · {frame.selected.name}</small></div>
    </div>
    <nav className="bt-stage-navigation" aria-label="时间截面与未来入口">
      <div className="bt-past-navigation"><span className="bt-nav-label">示例回放 / PAST</span><button className={`bt-depth bt-past ${history?'active':''}`} aria-label="进入过去样例回放" aria-pressed={history} disabled={!gate.available} onClick={()=>select(-24)}><History size={17}/><span>回放起点<small>−24h / 样例序列</small></span><ArrowUpRight size={16}/></button><div className="bt-past-points">{[-18,-12,-6].map((hour,index)=><button key={hour} className={`bt-section-point bt-past-point bt-point-${index} ${state.selectedTime===hour?'active':''}`} aria-pressed={state.selectedTime===hour} disabled={!gate.available} aria-label={`样例回放 ${hour}小时截面`} onClick={()=>select(hour)}><i/><span>{hour}h</span></button>)}</div></div>
      <div className="bt-now-navigation"><span className="bt-nav-label">原始序列 / ZERO POINT</span><button className={`bt-now ${state.selectedTime===0?'active':''}`} aria-label="返回 NOW 发布时刻" aria-pressed={state.selectedTime===0} onClick={()=>select(0)}><span>NOW</span><small>原始发布帧 · +0h</small></button><p>回到原始数据发布时刻。</p></div>
      <div className="bt-future-portals"><span className="bt-nav-label">查看预测并分叉 / FUTURE</span>{[6,12,24].map(hour=><button key={hour} aria-label={`查看未来 +${hour}小时并进入分叉`} aria-pressed={state.selectedTime===hour} className={state.selectedTime===hour?'active':''} onClick={()=>select(hour,true)}><strong>+{hour}<small>h</small></strong><span>未来截面<small>保留行动锚点</small></span><GitBranch size={17}/></button>)}</div>
    </nav>
    <div className="bt-transport"><div><button className="bt-play" aria-label={state.timeReplayRunning?'暂停样例回放':'播放过去样例序列'} aria-pressed={!!state.timeReplayRunning} disabled={!gate.available||paused} onClick={replay}>{state.timeReplayRunning?<Pause size={15}/>:<Play size={15}/>}<span>{state.timeReplayRunning?'暂停回放':'播放样例'}</span></button><button aria-label="回到样例回放起点" disabled={!gate.available} onClick={()=>select(-24)}><RotateCcw size={13}/>回放起点</button></div><p>{paused?'持续回放已停止；可手动选择截面。':'点击播放后每 1.25 秒推进半小时，抵达 NOW 停止。默认静止。'}</p></div>
    {error&&<p className="bt-error" role="alert">{error}</p>}
    <div className="bt-memory"><header><div><span>CURVE MEMORIES / DERIVED FROM THIS STATION</span><h3>PM2.5 样例曲线片段。</h3></div><label>同一浏览节点<select aria-label="时间隧道空气节点" value={state.selectedStation} onChange={event=>{store.setStation(event.target.value);setError('');}}>{state.data.stations.map(station=><option key={station.id} value={station.id}>{station.name}</option>)}</select></label></header>
      {gate.available?<div className="bt-events">{events.map(event=><button key={event.id} data-time-event={event.kind} data-event-source-hour={event.sourceHour} onClick={()=>select(event.hour)}><span>{event.label}<ArrowUpRight size={13}/></span><strong>{event.pm25.toFixed(1)}<small>µg/m³</small></strong><p>样例 {event.hour}h · {clockText(state.data,event.timestamp)}</p><small>引用原序列 +{event.sourceHour}h{event.kind==='peak'?' · 回放区间峰点':` · 变化 ${event.delta>0?'+':''}${event.delta.toFixed(1)} µg/m³/h`}</small></button>)}</div>:<p className="bt-unavailable"><History size={17}/>{gateDescription}</p>}
    </div>
    <footer className="bt-boundary"><EvidenceBadge kinds={[frame.metadata.isMock?'DEMO':frame.metadata.sourceType==='MODEL'?'MODEL FORECAST':'REAL DATA',...(history?['SIMULATED' as const]:[]),'VISUAL METAPHOR']}/><p>{gateDescription} 负时间的可见区间为 −24…0h（不含 0），从原 +0…24h 映射；NOW 回到原发布帧。累积 / 恢复只描述本站示例曲线的最大上升 / 下降段，不是污染事件或成因。未来入口仅移动浏览时刻；+24h 不可作为不完整活动的新锚点。</p><p>截面节点来自同一 {pollutant.label} 帧，五项共用固定浓度视觉尺度，不表示 AQI；未接入真实风场时不生成传输方向。</p><button onClick={()=>store.patch({page:'world',visualMode:'breath',timeReplayRunning:false})}><ArrowLeft size={13}/>回到此时刻的城市</button></footer>
  </section>;
}
