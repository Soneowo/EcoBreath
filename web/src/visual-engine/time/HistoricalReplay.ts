import type { VisualState } from '../types/visual.types';

export const REPLAY_STEP_HOURS = .5;
export const REPLAY_STEP_SECONDS = 1.25;
export interface ReplayGate { available: boolean; reason: string }
export interface ReplayEvent { id: string; kind: 'accumulating'|'peak'|'recovering'; label: string; hour: number; sourceHour: number; timestamp: string; pm25: number; delta: number; method: string }

/** Negative DEMO time is a disclosed remapping of the one forecast, never historical observation. */
export function replayGate(state: Pick<VisualState, 'data'|'demoChannels'>): ReplayGate {
  if (state.data.meta.source_kind !== 'DEMO') return { available: false, reason: '当前导入没有历史观测序列。历史回放不可用，预测范围仍为 +0…24h。' };
  if (!state.demoChannels) return { available: false, reason: '示例补充通道已关闭。没有历史观测可替代样例回放。' };
  return { available: true, reason: 'DEMO 样例回放：−24…0h 复用同一示例序列的 +0…24h；没有真实历史观测、事件或回测。' };
}

export function validateReplayTime(state: Pick<VisualState, 'data'|'demoChannels'>, hour: number) {
  if (!Number.isFinite(hour) || hour < -24 || hour > 24) throw new RangeError('浏览时刻须在 −24…+24h。');
  if (hour < 0 && !replayGate(state).available) throw new RangeError(replayGate(state).reason);
  return hour;
}

/** The captions describe measured changes in canonical sample values, not invented historical incidents. */
export function deriveReplayEvents(state: Pick<VisualState, 'data'|'demoChannels'|'selectedStation'>): ReplayEvent[] {
  if (!replayGate(state).available) return [];
  const points = state.data.forecast.filter(point => point.station_id === state.selectedStation).sort((a,b) => a.horizon_h-b.horizon_h);
  if (points.length !== 25) return [];
  // 0h is the actual publication frame, not remapped source +24h. Past event markers stay strictly negative.
  points.pop();
  const peak = points.reduce((best, point) => point.pollutants.pm25 > best.pollutants.pm25 ? point : best, points[0]);
  const changes = points.slice(1).map((point,index) => ({point,delta:point.pollutants.pm25-points[index].pollutants.pm25}));
  const rising = changes.filter(change => change.delta > 0).sort((a,b)=>b.delta-a.delta || a.point.horizon_h-b.point.horizon_h)[0];
  const falling = changes.filter(change => change.delta < 0).sort((a,b)=>a.delta-b.delta || a.point.horizon_h-b.point.horizon_h)[0];
  const records: Array<{kind:ReplayEvent['kind'];label:string;point:typeof peak;delta:number}> = [];
  if (rising) records.push({kind:'accumulating',label:'样例累积段',point:rising.point,delta:rising.delta});
  records.push({kind:'peak',label:'样例序列峰点',point:peak,delta:peak.horizon_h ? peak.pollutants.pm25-points[peak.horizon_h-1].pollutants.pm25 : 0});
  if (falling) records.push({kind:'recovering',label:'样例恢复段',point:falling.point,delta:falling.delta});
  const seen = new Set<number>();
  return records.filter(record=>{if (seen.has(record.point.horizon_h)) return false;seen.add(record.point.horizon_h);return true;}).map(record=>({
    id:`${state.selectedStation}/${record.kind}/${record.point.horizon_h}`,kind:record.kind,label:record.label,
    hour:record.point.horizon_h-24,sourceHour:record.point.horizon_h,
    timestamp:new Date(Date.parse(state.data.meta.forecast_start)+(record.point.horizon_h-24)*3_600_000).toISOString(),
    pm25:record.point.pollutants.pm25,delta:record.delta,
    method:record.kind==='peak'?'本站 canonical 示例序列 +0…23h 最大值映射到负时间；只标记样例曲线峰点。':'本站 canonical 示例序列 +0…23h 相邻整点变化绝对值最大的对应方向段；只描述数值变化。',
  })).sort((a,b)=>a.hour-b.hour);
}

/** Semantic navigation changes the browse clock only. The committed action anchor remains independent. */
export function timeSelectionPatch(state:VisualState,hour:number,enterFuture=false):Partial<VisualState> {
  validateReplayTime(state,hour);
  if(enterFuture&&![6,12,24].includes(hour))throw new RangeError('未来入口仅提供 +6 / +12 / +24h；其他时刻仍可浏览。');
  return {selectedTime:hour,timeReplayRunning:false,...(enterFuture?{page:'futures' as const}:{})};
}
export function startReplayPatch(state:VisualState):Partial<VisualState> {
  const gate=replayGate(state);if(!gate.available)throw new RangeError(gate.reason);
  if(state.animationPaused||state.reducedMotion)throw new RangeError('回放已暂停：请先恢复动画并关闭减少动态，或手动选择截面。');
  return {selectedTime:state.selectedTime<0?state.selectedTime:-24,timeReplayRunning:true};
}

export interface ReplayCallbacks { setTime(hour:number):void; stop():void }
export interface ReplayConditions { hour:number; running:boolean; available:boolean; active:boolean; paused:boolean; reduced:boolean; hidden:boolean }

/** Progress is supplied only by the shared EngineScene RAF delta; no timer, RAF or second data clock. */
export class HistoricalReplay {
  private accumulated = 0;
  private observedHour: number | null = null;
  private issuedHour: number | null = null;
  private wasRunning = false;
  private disposed = false;
  constructor(private readonly callbacks:ReplayCallbacks, readonly secondsPerStep = REPLAY_STEP_SECONDS) {
    if (!Number.isFinite(secondsPerStep) || secondsPerStep<=0) throw new RangeError('回放步进时长必须大于零。');
  }
  sync(hour:number,running:boolean) {
    if (this.disposed) return;
    if (!running || !this.wasRunning || (this.observedHour!==null && hour!==this.observedHour && hour!==this.issuedHour)) this.accumulated=0;
    this.observedHour=hour; this.wasRunning=running;
  }
  tick(delta:number,condition:ReplayConditions) {
    if (this.disposed) return;
    this.sync(condition.hour,condition.running);
    if (!condition.running) return;
    if (!condition.available || !condition.active || condition.hour>=0 || condition.hour<-24) { this.accumulated=0;this.callbacks.stop();return; }
    if (condition.paused || condition.reduced || condition.hidden || !Number.isFinite(delta) || delta<=0) return;
    this.accumulated+=Math.min(.1,delta);
    if (this.accumulated+1e-9<this.secondsPerStep) return;
    this.accumulated=Math.max(0,this.accumulated-this.secondsPerStep);
    // Use the shared selectedTime inspected this tick; cached progress never owns the actual browse clock.
    const next=Math.min(0,Math.round((condition.hour+REPLAY_STEP_HOURS)*2)/2);
    this.issuedHour=next;this.callbacks.setTime(next);
    if (next===0) { this.accumulated=0;this.callbacks.stop(); }
  }
  reset(){this.accumulated=0;this.observedHour=null;this.issuedHour=null;this.wasRunning=false;}
  dispose(){if(this.disposed)return;this.disposed=true;this.reset();}
}
