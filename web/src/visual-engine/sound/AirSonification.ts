import {AIR_SOUND_MAPPING, createSoundTexture, mapAirSound, type AirSoundEncoding} from './SoundMapping';
import type {VisualFrame, VisualState} from '../types/visual.types';

export interface AirAudioEnvironment {
  createContext(): AudioContext;
  isHidden(): boolean;
  subscribeVisibility(listener: () => void): () => void;
}
export type AirSoundStatus = 'off'|'playing'|'paused'|'muted'|'hidden'|'ready'|'error';
export interface AirSoundSnapshot {
  status: AirSoundStatus; authorized: boolean; contextState: string; message: string;
  encoding: AirSoundEncoding | null; activeNodes: number; ownsRaf: false;
}
interface AudioGraph {
  tone: OscillatorNode; harmonic: OscillatorNode; pulse: OscillatorNode; movement: OscillatorNode;
  noise: AudioBufferSourceNode; toneGain: GainNode; harmonicGain: GainNode; pulseGain: GainNode;
  movementGain: GainNode; noiseGain: GainNode; filter: BiquadFilterNode; panner: StereoPannerNode; master: GainNode;
}
function browserAudioEnvironment(): AirAudioEnvironment {
  return {createContext: () => {
    if (typeof AudioContext === 'undefined') throw new Error('当前浏览器未提供Web Audio API。可继续查看声音编码说明。');
    return new AudioContext({latencyHint: 'playback'});
  }, isHidden: () => typeof document !== 'undefined' && document.hidden,
  subscribeVisibility: listener => {if (typeof document === 'undefined') return () => {};document.addEventListener('visibilitychange', listener);return () => document.removeEventListener('visibilitychange', listener);}};
}

/** AudioContext is created/resumed only after explicit enableFromGesture; update never authorizes playback. */
export class AirSonificationEngine {
  private context: AudioContext | null = null; private graph: AudioGraph | null = null;
  private frame: VisualFrame | null = null; private state: VisualState | null = null;
  private authorized = false; private disposed = false; private enabled = false;
  private generation = 0;
  private gate: Promise<void> = Promise.resolve(); private message = '';
  private readonly listeners = new Set<() => void>();
  private snapshot: AirSoundSnapshot = {status: 'off', authorized: false, contextState: 'not-created', message: '', encoding: null, activeNodes: 0, ownsRaf: false};
  private readonly unsubscribeVisibility: () => void;
  constructor(private readonly environment: AirAudioEnvironment = browserAudioEnvironment()) {
    this.unsubscribeVisibility = environment.subscribeVisibility(() => {this.applyParameters();this.requestGate();});
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {if (this.disposed) return () => {};this.listeners.add(listener);return () => {this.listeners.delete(listener);};};
  update(frame: VisualFrame, state: VisualState) {
    if (this.disposed) return;
    const replacedData = this.state !== null && this.state.data !== state.data;
    this.frame = frame;this.state = state;
    if ((!state.soundEnabled || replacedData) && this.authorized) {this.disable();return;}
    this.applyParameters();this.requestGate();
  }
  async enableFromGesture(frame: VisualFrame, state: VisualState): Promise<boolean> {
    if (this.disposed) return false;
    if (this.environment.isHidden()) {this.message = '请回到可见窗口，主动点击启用声音。';this.publish();return false;}
    this.generation++;
    this.frame = frame;this.state = {...state, soundEnabled: true, soundPaused: false};
    this.enabled = true;this.authorized = true;this.message = '';
    try {
      if (!this.context) {this.context = this.environment.createContext();this.graph = this.createGraph(this.context);}
      this.applyParameters();
      // Call resume directly inside the click turn, before awaiting any operation.
      const context = this.context, generation = this.generation;
      this.gate = context.resume().then(() => {if (this.ownsContext(context, generation)) {this.publish();this.requestGate();}}).catch(error => {if (this.ownsContext(context, generation)) {this.message = error instanceof Error ? error.message : '音频未能恢复，请再次点击启用。';this.enabled = false;this.authorized = false;this.releaseGraph();this.publish();}});
      await this.gate;
      return this.ownsContext(context, generation) && this.authorized && !this.message;
    } catch (error) {
      this.message = error instanceof Error ? error.message : '声音合成未能启动。';this.releaseGraph();this.authorized = false;this.enabled = false;this.publish();return false;
    }
  }
  disable() {this.enabled = false;this.authorized = false;this.message = '';this.releaseGraph();this.publish();}
  dispose() {if (this.disposed) return;this.disposed = true;this.enabled = false;this.authorized = false;this.releaseGraph();this.unsubscribeVisibility();this.publish();this.listeners.clear();this.frame = null;this.state = null;}
  private canPlay() {return this.enabled && this.authorized && this.state?.soundEnabled && !this.state.soundPaused && !this.state.animationPaused && this.state.soundVolume > 0 && !this.environment.isHidden();}
  private ownsContext(context: AudioContext, generation: number) {return !this.disposed && this.context === context && this.generation === generation;}
  private parameter(parameter: AudioParam, value: number) {
    const now = this.context?.currentTime ?? 0;parameter.cancelScheduledValues(now);parameter.setTargetAtTime(value, now, AIR_SOUND_MAPPING.transitionSeconds);
  }
  private applyParameters() {
    const graph = this.graph, frame = this.frame, state = this.state;
    if (graph && frame && state && this.context) {
      const encoding = mapAirSound(frame, state);
      this.parameter(graph.tone.frequency, encoding.frequency);this.parameter(graph.harmonic.frequency, encoding.harmonicFrequency);
      this.parameter(graph.toneGain.gain, encoding.toneGain);this.parameter(graph.harmonicGain.gain, encoding.harmonicGain);
      this.parameter(graph.pulse.frequency, encoding.pulseHz);this.parameter(graph.pulseGain.gain, encoding.pulseDepth);
      this.parameter(graph.panner.pan, encoding.pan);this.parameter(graph.movement.frequency, encoding.movementHz);
      this.parameter(graph.movementGain.gain, encoding.movementDepth);this.parameter(graph.noiseGain.gain, encoding.noiseGain);
      this.parameter(graph.filter.frequency, encoding.lowpassHz);
      this.parameter(graph.master.gain, this.canPlay() ? encoding.masterGain : 0);
    }
    this.publish();
  }
  private requestGate() {
    const context = this.context, generation = this.generation;
    if (!context || this.disposed) return;
    this.gate = this.gate.then(async () => {
      if (!this.ownsContext(context, generation)) return;
      if (this.canPlay()) {if (context.state !== 'running') await context.resume();}
      else if (context.state === 'running') await context.suspend();
      if (this.ownsContext(context, generation)) this.publish();
    }).catch(error => {if (this.ownsContext(context, generation)) {this.message = error instanceof Error ? error.message : '声音状态未能切换。';this.publish();}});
  }
  private createGraph(context: AudioContext): AudioGraph {
    const tone = context.createOscillator(), harmonic = context.createOscillator(), pulse = context.createOscillator(), movement = context.createOscillator(), noise = context.createBufferSource();
    const toneGain = context.createGain(), harmonicGain = context.createGain(), pulseGain = context.createGain(), movementGain = context.createGain(), noiseGain = context.createGain(), master = context.createGain();
    const filter = context.createBiquadFilter(), panner = context.createStereoPanner();
    master.gain.value = 0;toneGain.gain.value = 0;harmonicGain.gain.value = 0;pulseGain.gain.value = 0;movementGain.gain.value = 0;noiseGain.gain.value = 0;
    tone.type = harmonic.type = pulse.type = movement.type = 'sine';filter.type = 'lowpass';filter.frequency.value = 900;filter.Q.value = .35;
    const buffer = context.createBuffer(1, context.sampleRate * AIR_SOUND_MAPPING.noiseSeconds, context.sampleRate);
    buffer.getChannelData(0).set(createSoundTexture(buffer.length));noise.buffer = buffer;noise.loop = true;
    tone.connect(toneGain);harmonic.connect(harmonicGain);toneGain.connect(filter);harmonicGain.connect(filter);
    pulse.connect(pulseGain);pulseGain.connect(toneGain.gain);movement.connect(movementGain);movementGain.connect(panner.pan);
    noise.connect(noiseGain);noiseGain.connect(filter);filter.connect(panner);panner.connect(master);master.connect(context.destination);
    tone.start();harmonic.start();pulse.start();movement.start();noise.start();
    return {tone, harmonic, pulse, movement, noise, toneGain, harmonicGain, pulseGain, movementGain, noiseGain, filter, panner, master};
  }
  private releaseGraph() {
    const graph = this.graph, context = this.context;this.graph = null;this.context = null;this.generation++;
    if (graph) {graph.master.gain.value = 0;for (const source of [graph.tone, graph.harmonic, graph.pulse, graph.movement, graph.noise]) {try {source.stop();} catch { /* Already stopped/closed. */ }}for (const node of Object.values(graph)) node.disconnect();}
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  }
  private publish() {
    const state = this.state;
    const status: AirSoundStatus = this.message ? 'error' : !this.enabled || !this.authorized ? 'off' : this.environment.isHidden() ? 'hidden' : state?.soundVolume === 0 ? 'muted' : state?.soundPaused || state?.animationPaused ? 'paused' : this.context?.state === 'running' ? 'playing' : 'ready';
    this.snapshot = {status, authorized: this.authorized, contextState: this.context?.state ?? 'not-created', message: this.message,
      encoding: this.frame && state ? mapAirSound(this.frame, state) : null, activeNodes: this.graph ? Object.keys(this.graph).length : 0, ownsRaf: false};
    for (const listener of this.listeners) listener();
  }
}
export default AirSonificationEngine;
