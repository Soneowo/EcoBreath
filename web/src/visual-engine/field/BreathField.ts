import { MercatorCoordinate, type Map as GLMap, type CustomLayerInterface, type CustomRenderMethodInput } from 'maplibre-gl';
import type { EngineScene, PerformanceBudget, VisualFrame, VisualState } from '../types/visual.types';
import FieldWorker from '../workers/field.worker.ts?worker&inline';
import fieldVertex from '../shaders/breath-field.vert?raw';
import fieldFragment from '../shaders/breath-field.frag?raw';
import particleVertex from '../shaders/particles.vert?raw';
import particleFragment from '../shaders/particles.frag?raw';
import { ConcentrationField, type FieldGrid, type FieldRequest } from './ConcentrationField';
import { createParticleSeeds } from './ParticleFlow';
import { FieldTransition, smoothVisualRatio } from './FieldTransition';

type GL = WebGLRenderingContext | WebGL2RenderingContext;
interface Program { program: WebGLProgram; position: number; uniforms: Record<string, WebGLUniformLocation | null> }
export interface BreathFieldDiagnostics {
  renderer: 'MapLibre shared-context WebGL'; gpu: 'waiting' | 'ready' | 'lost' | 'error' | 'disposed';
  worker: 'working' | 'ready' | 'sync-fallback' | 'disposed'; mode: string; particles: number;
  resolution: string; revision: number; displayedRevision: number; windAvailable: boolean;
  morphProgress: number; morphActive: boolean; globalLocalDisplayRatio: number; textureCount: number;
  error: string | null; encoding: 'IDW / symbolic wind motion / stress proxy';
}
const UNIFORMS = ['u_matrix', 'u_extent', 'u_field', 'u_flow', 'u_previous_field', 'u_previous_flow', 'u_morph', 'u_time', 'u_breath', 'u_trend', 'u_stress', 'u_opacity', 'u_global_local', 'u_has_components', 'u_mode', 'u_pixel_ratio'];
const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));

function shaderSource(source: string, vertex: boolean, webgl2: boolean) {
  if (!webgl2) return source;
  const converted = source.replace(/\battribute\b/g, 'in').replace(/\bvarying\b/g, vertex ? 'out' : 'in').replace(/\btexture2D\b/g, 'texture').replace(/\bgl_FragColor\b/g, 'fieldColor');
  return `#version 300 es\n${vertex ? '' : 'precision highp float;\nout vec4 fieldColor;\n'}${converted}`;
}

function createProgram(gl: GL, vertex: string, fragment: string, attribute: string): Program {
  const webgl2 = String(gl.getParameter(gl.VERSION)).includes('WebGL 2');
  const shaders: WebGLShader[] = [];
  let program: WebGLProgram | null = null;
  try {
    for (const [kind, source] of [[gl.VERTEX_SHADER, shaderSource(vertex, true, webgl2)], [gl.FRAGMENT_SHADER, shaderSource(fragment, false, webgl2)]] as const) {
      const shader = gl.createShader(kind); if (!shader) throw new Error('WebGL shader allocation unavailable.');
      shaders.push(shader); gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Breath shader compilation failed.');
    }
    program = gl.createProgram(); if (!program) throw new Error('WebGL program allocation unavailable.');
    shaders.forEach(shader => gl.attachShader(program!, shader)); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Breath shader linking failed.');
    return { program, position: gl.getAttribLocation(program, attribute), uniforms: Object.fromEntries(UNIFORMS.map(name => [name, gl.getUniformLocation(program!, name)])) };
  } catch (error) { if (program) gl.deleteProgram(program); throw error; }
  finally { shaders.forEach(shader => gl.deleteShader(shader)); }
}

/** GPU presentation of the one canonical IDW field, owned by the shared scene clock. */
export class BreathField implements EngineScene {
  readonly layer: CustomLayerInterface;
  private gl: GL | null = null;
  private programs: { field: Program; particles: Program } | null = null;
  private quad: WebGLBuffer | null = null;
  private particles: WebGLBuffer | null = null;
  private textures: WebGLTexture[] | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private frame: VisualFrame | null = null;
  private state: VisualState | null = null;
  private worker: Worker | null = null;
  private readonly fallback = new ConcentrationField();
  private pendingRequest: FieldRequest | null = null;
  private busy = false;
  private grid: FieldGrid | null = null;
  private readonly transition = new FieldTransition();
  private textureVersion = 0;
  private uploadedVersion = -1;
  private displayRatio = 0;
  private revision = 0;
  private dataKey = '';
  private resolution = 256;
  private seconds = 0;
  private disposed = false;
  private active = false;
  private budget: PerformanceBudget = { tier: 'MEDIUM', particles: 4096, fieldResolution: 256, terrainMesh: 56, pixelRatio: 1, networkAmount: .65, targetFps: 30 };
  private diagnostic: BreathFieldDiagnostics = { renderer: 'MapLibre shared-context WebGL', gpu: 'waiting', worker: 'ready', mode: 'breath', particles: 0, resolution: 'pending', revision: 0, displayedRevision: -1, windAvailable: false, morphProgress: 1, morphActive: false, globalLocalDisplayRatio: 0, textureCount: 0, error: null, encoding: 'IDW / symbolic wind motion / stress proxy' };

  constructor(private readonly map: GLMap) {
    this.layer = {
      id: 'breathviz-field', type: 'custom', renderingMode: '2d',
      onAdd: (_map, gl) => this.initialize(gl),
      render: (gl, options) => this.draw(gl, options),
      onRemove: () => this.releaseGL(),
    };
    try {
      this.worker = new FieldWorker();
      this.worker.onmessage = (event: MessageEvent<{ ok: boolean; grid?: FieldGrid; error?: string }>) => {
        if (this.disposed) return;
        this.busy = false;
        if (!event.data.ok || !event.data.grid) { this.enableFallback(event.data.error ?? 'Interpolation worker unavailable.'); return; }
        if (event.data.grid.revision === this.revision) this.acceptGrid(event.data.grid);
        if (this.pendingRequest) { const latest = this.pendingRequest; this.pendingRequest = null; this.post(latest); }
        else this.diagnostic.worker = 'ready';
      };
      this.worker.onerror = () => this.enableFallback('Interpolation worker was blocked; using a smaller synchronous field.');
    } catch { this.diagnostic.worker = 'sync-fallback'; }
    this.map.on('webglcontextlost', this.contextLost);
    this.map.on('webglcontextrestored', this.contextRestored);
  }

  update(frame: VisualFrame, state: VisualState) {
    if (this.disposed) return;
    this.frame = frame; this.state = state; this.diagnostic.mode = state.visualMode;
    if (!this.animating()) { this.displayRatio = state.globalLocalRatio; this.transition.finish(); }
    this.diagnostic.windAvailable = frame.stations.some(station => station.windDirection !== null && station.windSpeed !== null && station.windSpeed > 0);
    this.generateField();
    if (this.active) this.map.triggerRepaint();
  }

  render(seconds: number, delta: number, budget: PerformanceBudget) {
    if (this.disposed) return;
    this.seconds = seconds; this.budget = budget;
    this.displayRatio = smoothVisualRatio(this.displayRatio, this.state?.globalLocalRatio ?? 0, delta, this.animating());
    const progress = this.transition.progress(seconds, this.animating());
    this.diagnostic.morphProgress = progress; this.diagnostic.morphActive = progress < 1;
    this.diagnostic.globalLocalDisplayRatio = this.displayRatio;
    if (progress >= 1) this.transition.finish();
    if (this.resolution !== budget.fieldResolution) { this.resolution = budget.fieldResolution; this.generateField(); }
    this.diagnostic.particles = this.particleCount();
    if (this.active) this.map.triggerRepaint();
  }

  resize(_width: number, _height: number, pixelRatio: number) {
    this.budget = { ...this.budget, pixelRatio: Math.max(1, Math.min(2, pixelRatio)) };
    if (this.active) this.map.triggerRepaint();
  }

  setActive(active: boolean) { this.active = active; if (active && !this.disposed) this.map.triggerRepaint(); }
  getDiagnostics() { return { ...this.diagnostic }; }
  /** The texture encoding is documented in ConcentrationField, never a CFD/mesh result. */
  getFieldGrid(): FieldGrid | null { return this.grid; }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.active = false;
    this.map.off('webglcontextlost', this.contextLost); this.map.off('webglcontextrestored', this.contextRestored);
    if (this.map.getLayer(this.layer.id)) this.map.removeLayer(this.layer.id);
    this.releaseGL(); this.gl = null; this.worker?.terminate(); this.worker = null;
    this.fallback.dispose(); this.transition.dispose(); this.pendingRequest = null; this.grid = null; this.frame = null; this.state = null;
    this.diagnostic.gpu = 'disposed'; this.diagnostic.worker = 'disposed'; this.diagnostic.particles = 0;
  }

  private generateField() {
    if (!this.frame || this.disposed) return;
    const height = this.diagnostic.worker === 'sync-fallback' ? Math.min(128, this.resolution) : this.resolution;
    const [west, south, east, north] = this.frame.field.bounds;
    const width = Math.max(48, Math.round(height * (east - west) * .882 / (north - south)));
    const stations = this.frame.stations.map(({ lon, lat, value, globalComponent, localComponent, uncertaintyProxy, windDirection, windSpeed }) => ({ lon, lat, value, globalComponent, localComponent, uncertaintyProxy, windDirection, windSpeed }));
    const key = `${width}/${height}/${this.frame.field.bounds.join(',')}/${stations.map(station => Object.values(station).join(',')).join('|')}`;
    if (this.dataKey === key) return;
    this.dataKey = key;
    const request: FieldRequest = { revision: ++this.revision, width, height, bounds: this.frame.field.bounds, stations };
    this.diagnostic.revision = this.revision;
    if (this.worker) { if (this.busy) this.pendingRequest = request; else this.post(request); }
    else { this.diagnostic.worker = 'sync-fallback'; this.acceptGrid(this.fallback.generate(request)); }
  }

  private post(request: FieldRequest) {
    if (this.disposed || !this.worker) return;
    this.busy = true; this.diagnostic.worker = 'working';
    try { this.worker.postMessage(request); }
    catch { this.pendingRequest = request; this.enableFallback('Interpolation worker could not receive the frame.'); }
  }

  private enableFallback(reason: string) {
    if (this.disposed) return;
    this.worker?.terminate(); this.worker = null; this.busy = false; this.pendingRequest = null;
    this.diagnostic.worker = 'sync-fallback'; this.diagnostic.error = reason; this.dataKey = '';
    this.generateField();
  }

  private acceptGrid(grid: FieldGrid) {
    this.transition.accept(grid, this.seconds, this.animating() && this.active);
    ++this.textureVersion;
    this.grid = grid; this.diagnostic.displayedRevision = grid.revision;
    this.diagnostic.morphProgress = this.transition.progress(this.seconds, this.animating());
    this.diagnostic.morphActive = this.diagnostic.morphProgress < 1;
    this.diagnostic.resolution = `${grid.width}×${grid.height}`;
    if (this.active) this.map.triggerRepaint();
  }

  private initialize(gl: GL) {
    if (this.disposed) return;
    this.releaseGL(); this.gl = gl;
    try {
      const field = createProgram(gl, fieldVertex, fieldFragment, 'a_uv');
      try { this.programs = { field, particles: createProgram(gl, particleVertex, particleFragment, 'a_seed') }; }
      catch (error) { gl.deleteProgram(field.program); throw error; }
      this.quad = gl.createBuffer(); this.particles = gl.createBuffer();
      const allocatedTextures = Array.from({ length: 4 }, () => gl.createTexture());
      if (!this.quad || !this.particles || allocatedTextures.some(texture => !texture)) {
        allocatedTextures.forEach(texture => { if (texture) gl.deleteTexture(texture); });
        throw new Error('WebGL field allocation unavailable.');
      }
      this.textures = allocatedTextures as WebGLTexture[]; this.diagnostic.textureCount = this.textures.length;
      const previousBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particles); gl.bufferData(gl.ARRAY_BUFFER, createParticleSeeds(8192), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, previousBuffer);
      if ('createVertexArray' in gl) this.vao = gl.createVertexArray();
      this.uploadedVersion = -1; this.diagnostic.gpu = 'ready';
    } catch (error) { this.releaseGL(); this.gl = gl; this.diagnostic.gpu = 'error'; this.diagnostic.error = error instanceof Error ? error.message : String(error); }
  }

  private draw(gl: GL, options: CustomRenderMethodInput) {
    if (this.disposed || !this.active || !this.frame || !this.state || !this.grid || !this.programs || !this.textures || !this.quad || !this.particles || this.diagnostic.gpu !== 'ready') return;
    const previousProgram = gl.getParameter(gl.CURRENT_PROGRAM), previousBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING), previousActiveTexture = gl.getParameter(gl.ACTIVE_TEXTURE);
    const depth = gl.isEnabled(gl.DEPTH_TEST), stencil = gl.isEnabled(gl.STENCIL_TEST), cull = gl.isEnabled(gl.CULL_FACE);
    const gl2 = 'bindVertexArray' in gl ? gl as WebGL2RenderingContext : null;
    const previousVao = gl2?.getParameter(gl2.VERTEX_ARRAY_BINDING);
    const previousTextures = Array.from({ length: 4 }, (_, index) => { gl.activeTexture(gl.TEXTURE0 + index); return gl.getParameter(gl.TEXTURE_BINDING_2D); });
    try {
      gl2?.bindVertexArray(this.vao); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const pair = this.transition.getPair()!;
      this.textures.forEach((texture, index) => {
        gl.activeTexture(gl.TEXTURE0 + index); gl.bindTexture(gl.TEXTURE_2D, texture);
        if (this.uploadedVersion !== this.textureVersion) {
          const dataGrid = index < 2 ? pair.target : pair.previous;
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, dataGrid.width, dataGrid.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, index % 2 ? dataGrid.flow : dataGrid.rgba);
        }
      });
      this.uploadedVersion = this.textureVersion;
      const [west, south, east, north] = this.grid.bounds;
      const topLeft = MercatorCoordinate.fromLngLat([west, north]), bottomRight = MercatorCoordinate.fromLngLat([east, south]);
      const extent = [topLeft.x, topLeft.y, bottomRight.x, bottomRight.y];
      const matrix = options.defaultProjectionData.mainMatrix;
      const paint = (program: Program, buffer: WebGLBuffer, size: number) => {
        gl.useProgram(program.program); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.enableVertexAttribArray(program.position);
        gl.vertexAttribPointer(program.position, size, gl.FLOAT, false, 0, 0);
        gl.uniformMatrix4fv(program.uniforms.u_matrix, false, matrix); gl.uniform4fv(program.uniforms.u_extent, extent);
        gl.uniform1i(program.uniforms.u_field, 0); gl.uniform1i(program.uniforms.u_flow, 1); gl.uniform1f(program.uniforms.u_time, this.seconds);
        gl.uniform1i(program.uniforms.u_previous_field, 2); gl.uniform1i(program.uniforms.u_previous_flow, 3);
        gl.uniform1f(program.uniforms.u_morph, this.transition.progress(this.seconds, this.animating()));
        gl.uniform1f(program.uniforms.u_pixel_ratio, this.budget.pixelRatio);
      };
      const field = this.programs.field;
      paint(field, this.quad, 2);
      gl.uniform1f(field.uniforms.u_breath, Math.PI * 2 / (8 - clamp(Math.abs(this.frame.field.trend) / 12) * 4));
      gl.uniform1f(field.uniforms.u_trend, clamp(this.frame.field.trend / 10, -1, 1));
      gl.uniform1f(field.uniforms.u_stress, this.state.uncertaintyMode === 'stress' ? 1 : 0);
      gl.uniform1f(field.uniforms.u_opacity, ['network', 'sensing', 'dna'].includes(this.state.visualMode) ? .62 : 1);
      gl.uniform1f(field.uniforms.u_global_local, this.displayRatio);
      gl.uniform1f(field.uniforms.u_has_components, this.frame.metadata.missingChannels.includes('globalLocal') ? 0 : 1);
      gl.uniform1f(field.uniforms.u_mode, this.state.visualMode === 'global-local' && !this.frame.metadata.missingChannels.includes('globalLocal') ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disableVertexAttribArray(field.position);
      const count = this.particleCount();
      if (count && Number(gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS)) >= 4) {
        paint(this.programs.particles, this.particles, 3); gl.drawArrays(gl.POINTS, 0, count); gl.disableVertexAttribArray(this.programs.particles.position);
      }
    } finally {
      gl2?.bindVertexArray(previousVao ?? null); gl.useProgram(previousProgram); gl.bindBuffer(gl.ARRAY_BUFFER, previousBuffer);
      previousTextures.forEach((texture, index) => { gl.activeTexture(gl.TEXTURE0 + index); gl.bindTexture(gl.TEXTURE_2D, texture); }); gl.activeTexture(previousActiveTexture);
      if (depth) gl.enable(gl.DEPTH_TEST); if (stencil) gl.enable(gl.STENCIL_TEST); if (cull) gl.enable(gl.CULL_FACE);
    }
  }

  private particleCount() {
    if (!this.frame || !this.state || !this.diagnostic.windAvailable || !['breath', 'uncertainty', 'global-local'].includes(this.state.visualMode)) return 0;
    return Math.min(8192, Math.round(this.budget.particles * clamp(this.frame.field.mean / 100, .25, 1)));
  }

  private releaseGL() {
    const gl = this.gl;
    if (gl) {
      if (this.programs) { gl.deleteProgram(this.programs.field.program); gl.deleteProgram(this.programs.particles.program); }
      if (this.quad) gl.deleteBuffer(this.quad); if (this.particles) gl.deleteBuffer(this.particles);
      this.textures?.forEach(texture => gl.deleteTexture(texture));
      if (this.vao && 'deleteVertexArray' in gl) gl.deleteVertexArray(this.vao);
    }
    this.programs = null; this.quad = null; this.particles = null; this.textures = null; this.vao = null; this.uploadedVersion = -1; this.diagnostic.textureCount = 0;
  }

  private animating() { return !!this.state && !this.state.animationPaused && !this.state.reducedMotion; }

  private contextLost = () => { if (!this.disposed) { this.releaseGL(); this.diagnostic.gpu = 'lost'; } };
  private contextRestored = () => { if (!this.disposed && this.gl) { this.initialize(this.gl); if (this.active) this.map.triggerRepaint(); } };
}

export default BreathField;
