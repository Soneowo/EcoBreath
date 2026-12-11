import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Headphones, Pause, Play, Power, Volume2, VolumeX, X} from 'lucide-react';
import EvidenceBadge from '../core/EvidenceBadge';
import {useVisualEngine} from '../core/VisualState';
import {getPollutant} from '../../data/pollutants';
import {AIR_SOUND_MAPPING, mapAirSound} from './SoundMapping';
import AirSonificationEngine, {type AirSoundSnapshot} from './AirSonification';
import './sound.css';

const idle: AirSoundSnapshot = {status: 'off', authorized: false, contextState: 'not-created', message: '', encoding: null, activeNodes: 0, ownsRaf: false};
const noSubscription = () => () => {}, idleSnapshot = () => idle;
const labels: Record<AirSoundSnapshot['status'], string> = {off: '默认关闭', playing: '空气声音已开启', paused: '已暂停', muted: '已静音', hidden: '后台暂停', ready: '等待音频恢复', error: '声音未能启动'};

/** Mount once in the app shell. Compact closes only the popover; the explicitly enabled audio remains global. */
export default function AirSoundControls({compact = false}: {compact?: boolean}) {
  const {state, frame, store} = useVisualEngine(), [engine, setEngine] = useState<AirSonificationEngine | null>(null), [open, setOpen] = useState(!compact), [pending, setPending] = useState(false);
  const previousVolume = useRef<number>(AIR_SOUND_MAPPING.defaultVolume), explanation = useRef<HTMLDialogElement>(null), mounted = useRef(true), requestGeneration = useRef(0);
  useEffect(() => {mounted.current = true;const current = new AirSonificationEngine();setEngine(current);return () => {mounted.current = false;requestGeneration.current++;current.dispose();};}, []);
  useEffect(() => {engine?.update(frame, state);if (state.soundVolume > 0) previousVolume.current = state.soundVolume;}, [engine, frame, state]);
  const snapshot = useSyncExternalStore(engine?.subscribe ?? noSubscription, engine?.getSnapshot ?? idleSnapshot, idleSnapshot);
  const encoding = snapshot.encoding ?? mapAirSound(frame, state), pollutant = getPollutant(frame.pollutant);
  const enable = async () => {
    if (!engine || pending) return;
    const generation = ++requestGeneration.current, data = state.data;setPending(true);
    store.patch({soundEnabled: true, soundPaused: false});
    const success = await engine.enableFromGesture(frame, store.getSnapshot());
    if (!mounted.current || generation !== requestGeneration.current) return;
    if (store.getSnapshot().data !== data) engine.disable();
    else if (!success && store.getSnapshot().soundEnabled) store.patch({soundEnabled: false});
    setPending(false);
  };
  const disable = () => {requestGeneration.current++;setPending(false);engine?.disable();store.patch({soundEnabled: false, soundPaused: false});};
  const mute = () => {if (state.soundVolume > 0) previousVolume.current = state.soundVolume;store.patch({soundVolume: state.soundVolume > 0 ? 0 : previousVolume.current});};
  const kinds = [...new Set([...frame.metadata.evidence.filter(kind => kind === 'DEMO' || kind === 'MODEL FORECAST' || kind === 'REAL DATA' || kind === 'ILLUSTRATIVE'), 'VISUAL METAPHOR' as const, ...(encoding.pressureTextureAvailable ? ['STRESS TEST' as const] : [])])];
  return <div className={`bv-air-sound${compact ? ' compact' : ''}`} data-sound-status={snapshot.status} data-context-created={snapshot.contextState !== 'not-created'} data-context-state={snapshot.contextState} data-audio-nodes={snapshot.activeNodes}>
    {compact && <button type="button" className="bv-icon-button bv-sound-trigger" aria-label="打开空气声音化" aria-expanded={open} onClick={() => setOpen(!open)}>{state.soundEnabled && state.soundVolume > 0 && !state.soundPaused ? <Volume2 size={16}/> : <Headphones size={16}/>}</button>}
    {open && <section className="bv-sound-panel" aria-label="Hear the City Breathe 空气声音化" data-visual-time={frame.horizon} data-selected-station={state.selectedStation}>
      <header><div><span>AIR SONIFICATION</span><h2>Hear the City Breathe</h2></div>{compact && <button aria-label="收起声音面板" onClick={() => setOpen(false)}><X size={16}/></button>}</header>
      <p className="bv-sound-intro">让同一份空气资料，成为柔和的音高与节律。声音由浏览器合成；开启后跟随全局节点、时间与污染物。</p>
      <EvidenceBadge kinds={kinds} compact/>
      <div className="bv-sound-score"><span>当前听觉编码<strong>{encoding.stationName}</strong><small>{encoding.horizon >= 0 ? '+' : ''}{encoding.horizon}h · {pollutant.label} {encoding.concentration.toFixed(1)} {pollutant.unit}</small></span><b>{encoding.frequency.toFixed(0)}<small>Hz / 人为映射</small></b></div>
      <p className="bv-sound-status" role="status">{labels[snapshot.status]}{snapshot.message && <small>{snapshot.message}</small>}{encoding.lowStimulus && <small>低刺激：静态音色、较低幅度，保留已开启的声音。</small>}</p>
      {!snapshot.authorized || snapshot.status === 'error' ? <button className="bv-button primary bv-sound-enable" disabled={!engine || pending} onClick={enable}><Headphones size={14}/>{pending ? '正在启用…' : 'ENABLE AIR SOUND'}</button> : <div className="bv-sound-actions"><button className="bv-button" aria-pressed={state.soundPaused} aria-label={state.soundPaused ? '继续空气声音' : '暂停空气声音'} onClick={() => store.patch({soundPaused: !state.soundPaused})}>{state.soundPaused ? <Play size={14}/> : <Pause size={14}/>} {state.soundPaused ? '继续' : '暂停'}</button><button className="bv-button" aria-pressed={state.soundVolume === 0} aria-label={state.soundVolume === 0 ? '取消静音' : '静音空气声音'} onClick={mute}>{state.soundVolume === 0 ? <VolumeX size={14}/> : <Volume2 size={14}/>} {state.soundVolume === 0 ? '恢复' : '静音'}</button><button className="bv-button" aria-label="关闭空气声音" onClick={disable}><Power size={14}/>关闭</button></div>}
      <label className="bv-sound-volume">音量 <strong>{Math.round(state.soundVolume * 100)} / 30</strong><input type="range" aria-label="空气声音音量" min={0} max={AIR_SOUND_MAPPING.maximumVolume} step={.01} value={state.soundVolume} onChange={event => store.patch({soundVolume: Number(event.target.value)})}/></label>
      <dl className="bv-sound-mappings"><div><dt>污染数值 → 音高</dt><dd>{encoding.frequency.toFixed(0)} Hz</dd></div><div><dt>|变化率| → 节律</dt><dd>{encoding.lowStimulus ? '低刺激关闭调制' : `${encoding.pulseHz.toFixed(2)} Hz`}</dd></div><div><dt>有效风 → 声像 / 移动</dt><dd>{encoding.windAvailable ? `${encoding.pan < -.02 ? '偏左' : encoding.pan > .02 ? '偏右' : '居中'} · ${encoding.lowStimulus ? '静态' : `${encoding.movementHz.toFixed(2)} Hz`}` : '未提供 · 居中 / 不移动'}</dd></div><div><dt>压力场景 → 纹理</dt><dd>{!encoding.pressureTextureAvailable ? '未启用 / 无代理' : encoding.lowStimulus ? '低刺激已关闭' : 'STRESS TEST 微纹理'}</dd></div><div><dt>下降趋势 → 谐波</dt><dd>{encoding.recovering ? '柔化偏移 / 强度' : '保持当前映射'}</dd></div></dl>
      <button className="bv-sound-explain" onClick={() => explanation.current?.showModal()}>这些声音如何对应数据？</button>
      <p className="bv-sound-boundary">DATA-DRIVEN AUDIO METAPHOR · 非真实空气录音、非报警、非医疗或风险提示。</p>
    </section>}
    <dialog ref={explanation} className="bv-dialog bv-sound-dialog" aria-label="空气声音编码说明"><div className="bv-dialog-head"><span>HEAR THE MAPPING</span><button aria-label="关闭声音编码说明" onClick={() => explanation.current?.close()}><X size={18}/></button></div><h2>每一个声音参数，<br/>都能追溯到当前帧。</h2><ol>{encoding.notes.map(note => <li key={note}>{note}</li>)}</ol><p>{encoding.weatherMethod}</p><p>{encoding.uncertaintyMethod}</p><p>界面音量上限0.3，合成器另留幅度余量；未启用、静音、暂停或后台时不持续合成。关闭 / 卸载释放AudioContext、所有节点与visibility listener。</p><button className="bv-button primary" onClick={() => explanation.current?.close()}>回到当前声音编码</button></dialog>
  </div>;
}
