import type { ManagedEngineScene } from '../core/SceneManager';
import { getPollutant } from '../../data/pollutants';
import type { PerformanceBudget, VisualFrame, VisualState } from '../types/visual.types';
import { encodeMicroscope, microscopeStation, microscopeSites, MICROSCOPE_MAPPING, type MicroscopeDepth, type MicroscopeEncoding } from './MicroscopeEncoder';

interface SymbolicParticle {x: number; y: number; radiusUnit: number}
function particleDistribution(seed: number): SymbolicParticle[] {
  let current = seed;
  const next = () => {current = Math.imul(current ^ (current >>> 15), 2246822519); current = Math.imul(current ^ (current >>> 13), 3266489917); current ^= current >>> 16; return (current >>> 0) / 4_294_967_296;};
  return Array.from({length: MICROSCOPE_MAPPING.particles.HIGH}, () => {const angle = next() * Math.PI * 2, distance = Math.sqrt(next()) * .5;return {x: .5 + Math.cos(angle) * distance, y: .5 + Math.sin(angle) * distance, radiusUnit: next()};});
}
const wrap = (value: number) => ((value % 1) + 1) % 1;

export class BreathParticleMicroscope implements ManagedEngineScene {
  private canvas: HTMLCanvasElement | null;
  private context: CanvasRenderingContext2D | null;
  private frame: VisualFrame | null = null;
  private state: VisualState | null = null;
  private width = 1; private height = 1; private pixelRatio = 1; private active = false; private disposed = false;
  private depth: MicroscopeDepth = 'city'; private encoding: MicroscopeEncoding | null = null;
  private particles: SymbolicParticle[] = []; private seed: number | null = null; private elapsed = 0; private rendered = 0;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas; this.context = canvas.getContext('2d', {alpha: false});
    if (!this.context) throw new Error('当前浏览器没有可用 Canvas2D；可以继续查看编码数值。');
  }
  setDepth(depth: MicroscopeDepth) {this.depth = depth;}
  setActive(active: boolean) {if (!this.disposed) this.active = active;}
  update(frame: VisualFrame, state: VisualState) {if (this.disposed) return; this.frame = frame; this.state = state;}
  resize(width: number, height: number, pixelRatio = 1) {
    if (this.disposed || !this.canvas || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    this.width = width; this.height = height; this.pixelRatio = Number.isFinite(pixelRatio) ? Math.max(1, Math.min(2, pixelRatio)) : 1;
    this.canvas.width = Math.round(width * this.pixelRatio); this.canvas.height = Math.round(height * this.pixelRatio);
  }
  render(_seconds: number, delta: number, budget: PerformanceBudget) {
    const context = this.context, frame = this.frame, state = this.state;
    if (this.disposed || !this.active || !context || !frame || !state) return;
    if (Number.isFinite(budget.pixelRatio) && Math.max(1, Math.min(2, budget.pixelRatio)) !== this.pixelRatio) this.resize(this.width, this.height, budget.pixelRatio);
    const scoped = microscopeStation(frame, this.depth, state.data.stations), encoding = encodeMicroscope(scoped.station, budget, frame.pollutant);
    this.encoding = encoding;
    if (encoding.seed !== this.seed) {this.particles = particleDistribution(encoding.seed); this.seed = encoding.seed;}
    if (!state.animationPaused && !state.reducedMotion) this.elapsed += Math.max(0, Math.min(.1, Number.isFinite(delta) ? delta : 0));
    context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    context.fillStyle = '#eef3e4'; context.fillRect(0, 0, this.width, this.height);
    const metadataHeight = 48, plotHeight = Math.max(1, this.height - metadataHeight);
    const radius = Math.min(this.width * .39, plotHeight * .37), x = this.width * .5, y = metadataHeight + plotHeight * .5;
    const wash = context.createRadialGradient(x, y, radius * .12, x, y, radius * 1.6);
    wash.addColorStop(0, '#fafcf3'); wash.addColorStop(.55, '#e6eed6'); wash.addColorStop(1, '#edf3e3');
    context.fillStyle = wash; context.fillRect(0, 0, this.width, this.height);
    if (encoding.temperatureTint !== null) {context.globalAlpha = encoding.temperatureTint * .035; context.fillStyle = '#c8a77b'; context.fillRect(0, 0, this.width, this.height); context.globalAlpha = 1;}
    if (encoding.humidityOpacity !== null) {
      context.globalAlpha = encoding.humidityOpacity;
      for (let row = 0; row < 7; row++) {context.beginPath(); context.ellipse(x, y + (row - 3) * radius * .17, radius * (1.1 + row * .02), radius * .42, -.12, 0, Math.PI * 2); context.strokeStyle = '#88a481'; context.lineWidth = .75; context.stroke();}
      context.globalAlpha = 1;
    }
    const pulse = 1 + Math.sin(this.elapsed * Math.PI * 2 / encoding.pulsePeriod) * encoding.pulseAmplitude;
    context.beginPath(); context.ellipse(x, y, radius * pulse, radius * .90 * pulse, -.10, 0, Math.PI * 2); context.strokeStyle = '#87a66e'; context.lineWidth = 1.4; context.stroke();
    if (encoding.globalRatio !== null) {context.beginPath(); context.ellipse(x, y, radius * (.59 + encoding.globalRatio * .22), radius * (.51 + encoding.globalRatio * .18), .1, 0, Math.PI * 2); context.strokeStyle = '#91ae83'; context.lineWidth = .85; context.setLineDash([3, 7]); context.stroke(); context.setLineDash([]);}
    if (encoding.signedResidual !== null) {context.beginPath(); context.ellipse(x + encoding.signedResidual * radius * .15, y, radius * .54, radius * .43, -.2, 0, Math.PI * 2); context.strokeStyle = encoding.signedResidual < 0 ? MICROSCOPE_MAPPING.negative : MICROSCOPE_MAPPING.positive; context.globalAlpha = .4 + Math.abs(encoding.signedResidual) * .35; context.lineWidth = 1; context.stroke(); context.globalAlpha = 1;}
    // A concentration signature, deliberately labelled as symbolic rather than a measured particle.
    const signature = radius * encoding.signatureRadius * pulse;
    const signatureWash = context.createRadialGradient(x - signature * .25, y - signature * .28, signature * .04, x, y, signature);
    signatureWash.addColorStop(0, '#f2f8e4'); signatureWash.addColorStop(.54, '#d4e1bc'); signatureWash.addColorStop(1, encoding.color);
    context.beginPath(); context.arc(x, y, signature, 0, Math.PI * 2); context.fillStyle = signatureWash; context.globalAlpha = .8; context.fill(); context.globalAlpha = 1; context.strokeStyle = '#73915f'; context.lineWidth = 1.2; context.stroke();
    context.beginPath(); context.ellipse(x, y, signature * .83, signature * .76, -.12, 0, Math.PI * 2); context.strokeStyle = '#94b078'; context.lineWidth = 1; context.stroke();
    const phaseOffset = this.elapsed * encoding.directionalSpeed;
    const depthScale = this.depth === 'particle' ? 1.34 : this.depth === 'station' ? 1.13 : 1;
    context.fillStyle = encoding.color;
    context.save(); context.beginPath(); context.ellipse(x, y, radius * .96 * pulse, radius * .85 * pulse, 0, 0, Math.PI * 2); context.clip();
    for (let index = 0; index < encoding.particleCount; index++) {
      const particle = this.particles[index], px = wrap(particle.x + phaseOffset * encoding.directionX), py = wrap(particle.y + phaseOffset * encoding.directionY);
      const particleX = x + (px - .5) * radius * 2 * pulse, particleY = y + (py - .5) * radius * 1.76 * pulse;
      const symbolRadius = (encoding.symbolRadiusMin + particle.radiusUnit * (encoding.symbolRadiusMax - encoding.symbolRadiusMin)) * depthScale;
      context.beginPath(); context.arc(particleX, particleY, symbolRadius, 0, Math.PI * 2);
      context.globalAlpha = .3 + py * .25; context.fillStyle = encoding.color; context.fill();
      context.globalAlpha = .67; context.strokeStyle = encoding.color; context.lineWidth = 1.1; context.stroke();
      context.beginPath(); context.ellipse(particleX, particleY, symbolRadius * .72, symbolRadius * .57, -.18, 0, Math.PI * 2); context.strokeStyle = '#688a56'; context.globalAlpha = .5; context.lineWidth = .7; context.stroke();
      context.beginPath(); context.arc(particleX - symbolRadius * .13, particleY - symbolRadius * .16, symbolRadius * .18, 0, Math.PI * 2); context.fillStyle = '#668652'; context.globalAlpha = .6; context.fill();
    }
    context.restore(); context.globalAlpha = 1;
    if (this.depth === 'city' || this.depth === 'district') {
      const sites = microscopeSites(frame, this.depth, state.data.stations);
      const west = Math.min(...sites.map(site => site.lon)), east = Math.max(...sites.map(site => site.lon));
      const south = Math.min(...sites.map(site => site.lat)), north = Math.max(...sites.map(site => site.lat));
      for (const site of sites) {
        const px = x + ((site.lon - west) / Math.max(east - west, .001) - .5) * radius * 1.35;
        const py = y + (.5 - (site.lat - south) / Math.max(north - south, .001)) * radius * 1.25;
        context.beginPath(); context.arc(px, py, 2 + Math.min(1, site.value / 180) * 4, 0, Math.PI * 2); context.strokeStyle = site.stationId === frame.selected.stationId ? '#6b9258' : '#a5bb8d'; context.lineWidth = site.stationId === frame.selected.stationId ? 1.7 : .9; context.fillStyle = '#f4f8ec'; context.fill(); context.stroke();
      }
    }
    if (encoding.windAvailable && encoding.directionalSpeed > 0) {
      const length = 26 + encoding.directionalSpeed / MICROSCOPE_MAPPING.driftMaximum * 32;
      // Centre the unchanged direction/speed vector inside its bottom lane so either wind direction fits.
      const ax = x - radius * .2 - encoding.directionX * length * .5;
      const ay = Math.min(this.height - 36, y + radius * 1.22) - encoding.directionY * length * .5;
      const endX = ax + encoding.directionX * length, endY = ay + encoding.directionY * length;
      context.strokeStyle = '#75935e'; context.lineWidth = 1.8; context.beginPath(); context.moveTo(ax, ay); context.lineTo(endX, endY); context.lineTo(endX - encoding.directionX * 7 - encoding.directionY * 4, endY - encoding.directionY * 7 + encoding.directionX * 4); context.moveTo(endX, endY); context.lineTo(endX - encoding.directionX * 7 + encoding.directionY * 4, endY - encoding.directionY * 7 - encoding.directionX * 4); context.stroke();
    }
    context.fillStyle = '#4c6158'; context.font = '12px Segoe UI, Microsoft YaHei, sans-serif'; context.textAlign = 'center';
    // The footer explanation is in normal-flow HTML; this reserved lane contains only live readouts.
    const pollutant = getPollutant(frame.pollutant);
    context.textAlign = 'left'; context.fillText(`${pollutant.label} · ${scoped.station.value.toFixed(1)} ${pollutant.unit}`, 24, 30);
    context.textAlign = 'right'; context.fillText(`${encoding.particleCount} SYMBOLS / ${budget.tier}`, this.width - 24, 30);
    this.rendered++;
  }
  getDiagnostics() {return {disposed: this.disposed, active: this.active, depth: this.depth, particles: this.encoding?.particleCount ?? 0, seed: this.seed, elapsed: this.elapsed, frames: this.rendered, ownsRaf: false, allocatedParticles: this.particles.length};}
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.active = false; this.frame = null; this.state = null; this.encoding = null; this.particles = []; this.seed = null;
    if (this.canvas) {this.canvas.width = 1; this.canvas.height = 1;}
    this.context = null; this.canvas = null;
  }
}
export default BreathParticleMicroscope;
