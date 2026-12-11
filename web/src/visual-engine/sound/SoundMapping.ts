import {windVector} from '../field/WindField';
import {getPollutant} from '../../data/pollutants';
import {stationFogStrength} from '../uncertainty/UncertaintyFog';
import type {VisualFrame, VisualState} from '../types/visual.types';

export const AIR_SOUND_MAPPING = Object.freeze({
  concentrationMaximum: 180, changeMaximum: 20, windMaximum: 8,
  frequency: [110, 220] as const, harmonicRatio: [1.5, 1.555] as const,
  pulseRate: [.08, .55] as const, movementRate: [.035, .215] as const,
  lowpass: [850, 1100] as const,
  maximumVolume: .3, defaultVolume: .12, masterHeadroom: .5, reducedHeadroom: .35,
  transitionSeconds: .09, maximumNoiseGain: .025, noiseSeconds: 1,
});
const clamp = (value: number) => Math.max(0, Math.min(1, value));
export interface AirSoundEncoding {
  stationId: string; stationName: string; timestamp: string; horizon: number;
  concentration: number; changePerHour: number; frequency: number; harmonicFrequency: number;
  harmonicGain: number; pulseHz: number; pulseDepth: number; toneGain: number;
  pan: number; movementHz: number; movementDepth: number; noiseGain: number; masterGain: number; lowpassHz: number;
  windAvailable: boolean; pressureTextureAvailable: boolean; recovering: boolean; lowStimulus: boolean;
  weatherMethod: string; uncertaintyMethod: string; notes: string[];
}

/** Data sonification. Oscillator frequencies represent readings, not acoustic measurements. */
export function mapAirSound(frame: VisualFrame, state: Pick<VisualState, 'soundVolume'|'reducedMotion'|'uncertaintyMode'>): AirSoundEncoding {
  const site = frame.selected;
  if (!Number.isFinite(site.value) || site.value < 0 || !Number.isFinite(site.deltaPerHour) || !Number.isFinite(state.soundVolume) || state.soundVolume < 0 || state.soundVolume > AIR_SOUND_MAPPING.maximumVolume) throw new RangeError('声音编码需要有效浓度、变化率和0–0.3音量。');
  const level = clamp(site.value / AIR_SOUND_MAPPING.concentrationMaximum), trend = clamp(Math.abs(site.deltaPerHour) / AIR_SOUND_MAPPING.changeMaximum);
  const vector = windVector(site.windDirection, site.windSpeed), wind = vector.available ? clamp(vector.speed / AIR_SOUND_MAPPING.windMaximum) : 0;
  const recovering = site.state === 'RECOVERING', recovery = recovering ? trend : 0;
  const frequency = AIR_SOUND_MAPPING.frequency[0] + level * (AIR_SOUND_MAPPING.frequency[1] - AIR_SOUND_MAPPING.frequency[0]);
  const ratio = AIR_SOUND_MAPPING.harmonicRatio[0] + level * (AIR_SOUND_MAPPING.harmonicRatio[1] - AIR_SOUND_MAPPING.harmonicRatio[0]) * (1 - recovery * .6);
  const pressureTextureAvailable = state.uncertaintyMode === 'stress' && Number.isFinite(site.uncertaintyProxy) && site.uncertaintyProxy > 0;
  return {stationId: site.stationId, stationName: site.name, timestamp: frame.timestamp, horizon: frame.horizon,
    concentration: site.value, changePerHour: site.deltaPerHour, frequency, harmonicFrequency: frequency * ratio,
    harmonicGain: (.04 + level * .03) * (1 - recovery * .5), toneGain: .09 + level * .035,
    pulseHz: AIR_SOUND_MAPPING.pulseRate[0] + trend * (AIR_SOUND_MAPPING.pulseRate[1] - AIR_SOUND_MAPPING.pulseRate[0]),
    pulseDepth: state.reducedMotion ? 0 : .012 + trend * .016,
    pan: vector.available ? vector.x * .6 : 0,
    movementHz: vector.available ? AIR_SOUND_MAPPING.movementRate[0] + wind * (AIR_SOUND_MAPPING.movementRate[1] - AIR_SOUND_MAPPING.movementRate[0]) : 0,
    movementDepth: state.reducedMotion || !vector.available ? 0 : wind * .12,
    noiseGain: pressureTextureAvailable && !state.reducedMotion ? stationFogStrength(site) * AIR_SOUND_MAPPING.maximumNoiseGain : 0,
    masterGain: state.soundVolume * (state.reducedMotion ? AIR_SOUND_MAPPING.reducedHeadroom : AIR_SOUND_MAPPING.masterHeadroom),
    lowpassHz: AIR_SOUND_MAPPING.lowpass[0] + level * (AIR_SOUND_MAPPING.lowpass[1] - AIR_SOUND_MAPPING.lowpass[0]),
    windAvailable: vector.available, pressureTextureAvailable, recovering, lowStimulus: state.reducedMotion,
    weatherMethod: frame.metadata.weatherMethod, uncertaintyMethod: frame.metadata.uncertaintyMethod,
    notes: ['声音由当前所选节点与共享时间帧实时合成，不加载音乐或环境录音。',
      `${getPollutant(frame.pollutant).label} 0–180 µg/m³ 映射 110–220 Hz 柔和音高；五项共用固定听觉尺度，非 AQI，谐波关系是人为编码，不是污染真实发声。`,
      '变化率绝对值映射慢速振幅节律；集中RECOVERING状态降低谐波偏移与强度，只表达数值恢复趋势。',
      '有效风的来向转为去向；东西分量映射左右声像，风速映射轻微移动频率。缺风居中且停止移动。',
      '压力纹理只在STRESS TEST开启时来自C×相对扰动代理，不是概率、校准预测误差或真实噪声。',
      'prefers-reduced-motion保留主动开启的声音，关闭节律/风调制和压力纹理，并降低幅度。',
      '所有映射是Data-driven visual/audio metaphor，不能替代监测、医疗或风险提示。'],
  };
}

/** A synthetic noise waveform, explicitly not a sampled environmental channel or mock forecast. */
export function createSoundTexture(length: number): Float32Array {
  if (!Number.isSafeInteger(length) || length < 1 || length > 192000) throw new RangeError('声音纹理长度超出本地合成上限。');
  const data = new Float32Array(length); let seed = 0x45d9f3b;
  for (let index = 0; index < data.length; index++) {seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);data[index] = ((seed >>> 0) / 4_294_967_296 * 2 - 1) * .4;}
  return data;
}
