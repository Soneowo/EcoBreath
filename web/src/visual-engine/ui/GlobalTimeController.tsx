import { Clock3, Pause, Play } from 'lucide-react';
import { useVisualEngine } from '../core/VisualState';

export function visualClock(timestamp:string){return new Date(timestamp).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai',hour12:false})}
export default function GlobalTimeController(){
 const {state,frame,store}=useVisualEngine();
 const minimum=state.data.meta.source_kind==='DEMO'&&state.demoChannels?-24:0;
 const ticks=minimum<0?[-24,0,6,12,24]:[0,6,12,24];
 return <div className="bv-global-time" data-global-time={state.selectedTime}>
  <div className="bv-time-readout"><Clock3 size={15}/><span>{frame.metadata.temporalMode==='history'?'模拟回放':state.selectedTime===0?'发布时刻':`未来 +${state.selectedTime.toFixed(state.selectedTime%1?1:0)}H`}<strong>{visualClock(frame.timestamp)}</strong></span></div>
  <div className="bv-time-track"><input type="range" aria-label="全局空气时间" aria-valuetext={`${state.selectedTime<0?'模拟回放':'发布时刻后'} ${state.selectedTime} 小时，${visualClock(frame.timestamp)}`} min={minimum} max={24} step={0.5} value={state.selectedTime} onChange={e=>store.setTime(Number(e.target.value))}/><div>{ticks.map(h=><button key={h} aria-label={`全局时间 ${h===0?'NOW':`${h>0?'+':''}${h}H`}`} aria-pressed={state.selectedTime===h} style={{left:`${(h-minimum)/(24-minimum)*100}%`,transform:h===minimum?'none':h===24?'translateX(-100%)':'translateX(-50%)'}} className={state.selectedTime===h?'active':''} onClick={()=>store.setTime(h)}>{h===0?'NOW':h<0?'−24H':`+${h}H`}</button>)}</div></div>
  <button className="bv-time-play" title="暂停或恢复视觉动画；拖动时间轴选择数据时刻" aria-pressed={!state.animationPaused} aria-label={state.animationPaused?'恢复呼吸动画':'暂停呼吸动画'} onClick={()=>store.patch({animationPaused:!state.animationPaused})}>{state.animationPaused?<Play size={16}/>:<Pause size={16}/>}</button>
 </div>;
}
