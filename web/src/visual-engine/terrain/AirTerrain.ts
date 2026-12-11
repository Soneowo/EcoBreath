import { MercatorCoordinate, type Map as GLMap, type CustomLayerInterface, type CustomRenderMethodInput } from 'maplibre-gl';
import type { EngineScene, PerformanceBudget, VisualFrame, VisualState } from '../types/visual.types';
import type { PollutantId } from '../../data/pollutants';
import { ConcentrationField, type FieldGrid } from '../field/ConcentrationField';
import { FieldTransition, blendFieldGrids } from '../field/FieldTransition';
import { TERRAIN_ENCODING, terrainDimensions, terrainIndices, terrainVertices, TerrainModeTransition } from './TerrainSurface';
import { terrainViewStore, type TerrainMode } from './TerrainViewState';
import { TerrainCanvasRenderer } from './TerrainCanvasRenderer';
import vertexSource from '../shaders/terrain.vert?raw';
import fragmentSource from '../shaders/terrain.frag?raw';

type GL = WebGLRenderingContext | WebGL2RenderingContext;
export interface AirTerrainDiagnostics {
  renderer: 'MapLibre shared-context WebGL' | 'Canvas geographic 2.5D';
  gpu: 'waiting' | 'ready' | 'lost' | 'error' | 'disposed';
  mode: TerrainMode; modeAmount: number; mesh: string; vertices: number; triangles: number;
  revision: number; morphProgress: number; morphActive: boolean; retainedGrids: number;
  bufferCount: number; fallback: boolean; fallbackReason: string | null; error: string | null;
  heightScale: number; concentrationScale: number; pollutant: PollutantId;
}
interface Program { program: WebGLProgram; attributes: number[]; uniforms: Record<string, WebGLUniformLocation | null> }
const attributeNames = ['a_uv', 'a_levels', 'a_previous_gradient', 'a_target_gradient', 'a_coverage'];
const uniformNames = ['u_matrix', 'u_extent', 'u_height', 'u_mode', 'u_morph', 'u_mesh'];

function createProgram(gl: GL): Program {
  const webgl2 = String(gl.getParameter(gl.VERSION)).includes('WebGL 2');
  const source = (text: string, vertex: boolean) => !webgl2 ? text : `#version 300 es\n${vertex ? '' : 'precision highp float;\nout vec4 terrainColor;\n'}${text.replace(/\battribute\b/g, 'in').replace(/\bvarying\b/g, vertex ? 'out' : 'in').replace(/\bgl_FragColor\b/g, 'terrainColor')}`;
  const shaders: WebGLShader[] = []; let program: WebGLProgram | null = null;
  try {
    for (const [kind, text] of [[gl.VERTEX_SHADER, source(vertexSource, true)], [gl.FRAGMENT_SHADER, source(fragmentSource, false)]] as const) {
      const shader = gl.createShader(kind); if (!shader) throw new Error('Terrain shader allocation unavailable.');
      shaders.push(shader); gl.shaderSource(shader, text); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Terrain shader compilation failed.');
    }
    program = gl.createProgram(); if (!program) throw new Error('Terrain program allocation unavailable.');
    shaders.forEach(shader => gl.attachShader(program!, shader)); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Terrain shader linking failed.');
    return { program, attributes: attributeNames.map(name => gl.getAttribLocation(program!, name)), uniforms: Object.fromEntries(uniformNames.map(name => [name, gl.getUniformLocation(program!, name)])) };
  } catch (error) { if (program) gl.deleteProgram(program); throw error; }
  finally { shaders.forEach(shader => gl.deleteShader(shader)); }
}

/** The selected pollutant's concentration mesh; all animation uses the shared scene clock. */
export class AirTerrain implements EngineScene {
  readonly layer: CustomLayerInterface;
  private gl: GL | null = null;
  private program: Program | null = null;
  private vertices: WebGLBuffer | null = null;
  private indices: WebGLBuffer | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private readonly field = new ConcentrationField();
  private readonly transition = new FieldTransition();
  private readonly modeTransition = new TerrainModeTransition();
  private readonly canvas: TerrainCanvasRenderer;
  private readonly unsubscribeView: () => void;
  private frame: VisualFrame | null = null;
  private state: VisualState | null = null;
  private grid: FieldGrid | null = null;
  private active = false;
  private disposed = false;
  private mode: TerrainMode = terrainViewStore.getSnapshot();
  private width = 1024;
  private height = 768;
  private seconds = 0;
  private dataKey = '';
  private revision = 0;
  private geometryVersion = 0;
  private uploadedVersion = -1;
  private budget: PerformanceBudget = { tier: 'MEDIUM', particles: 4096, fieldResolution: 256, terrainMesh: 56, pixelRatio: 1, networkAmount: .65, targetFps: 30 };
  private diagnostic: AirTerrainDiagnostics = { renderer: 'MapLibre shared-context WebGL', gpu: 'waiting', mode: this.mode, modeAmount: 1, mesh: 'pending', vertices: 0, triangles: 0, revision: 0, morphProgress: 1, morphActive: false, retainedGrids: 0, bufferCount: 0, fallback: false, fallbackReason: null, error: null, heightScale: TERRAIN_ENCODING.maximumHeightMetres, concentrationScale: TERRAIN_ENCODING.maximumConcentration, pollutant: 'pm25' };

  constructor(private readonly map: GLMap) {
    this.canvas = new TerrainCanvasRenderer(map);
    this.layer = { id: 'breathviz-terrain', type: 'custom', renderingMode: '3d', onAdd: (_map, gl) => this.initialize(gl), render: (gl, options) => this.draw(gl, options), onRemove: () => this.releaseGL() };
    this.map.on('webglcontextlost', this.contextLost); this.map.on('webglcontextrestored', this.contextRestored); this.map.on('move', this.mapMoved);
    this.unsubscribeView = terrainViewStore.subscribe(() => this.setMode(terrainViewStore.getSnapshot()));
    this.modeTransition.accept(this.mode === '3d' ? 1 : 0, 0, false);
  }
  update(frame: VisualFrame, state: VisualState) {
    if (this.disposed) return;
    this.frame = frame; this.state = state; this.diagnostic.pollutant = frame.pollutant;
    if (!this.animating()) { this.transition.finish(); this.modeTransition.finish(); }
    this.generate(); this.refreshPresentation(); this.paint();
  }
  render(seconds: number, _delta: number, budget: PerformanceBudget) {
    if (this.disposed) return;
    this.seconds = seconds; this.budget = budget; this.generate();
    if (!this.animating()) { this.transition.finish(); this.modeTransition.finish(); }
    this.refreshPresentation(); this.paint();
  }
  resize(width: number, height: number, ratio: number) {
    this.width = Math.max(1, width); this.height = Math.max(1, height);
    this.budget = { ...this.budget, pixelRatio: ratio }; this.canvas.resize(this.width, this.height, ratio);
    this.refreshPresentation(); this.paint();
  }
  setActive(active: boolean) { if (this.disposed) return; this.active = active; this.refreshPresentation(); this.paint(); }
  setMode(mode: TerrainMode) {
    if (this.disposed || this.mode === mode) return;
    this.mode = mode; this.modeTransition.accept(mode === '3d' ? 1 : 0, this.seconds, this.animating() && this.active);
    if (terrainViewStore.getSnapshot() !== mode) terrainViewStore.setMode(mode);
    this.refreshPresentation(); this.paint();
  }
  setFallbackCanvas(canvas: HTMLCanvasElement | null) { if (this.disposed) return; this.canvas.attach(canvas); this.refreshPresentation(); this.paint(); }
  getDiagnostics(): AirTerrainDiagnostics { this.refreshPresentation(); return { ...this.diagnostic }; }
  getFieldGrid(): FieldGrid | null { return this.grid; }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.active = false; this.unsubscribeView();
    this.map.off('webglcontextlost', this.contextLost); this.map.off('webglcontextrestored', this.contextRestored); this.map.off('move', this.mapMoved);
    if (this.map.getLayer(this.layer.id)) this.map.removeLayer(this.layer.id);
    this.releaseGL(); this.gl = null; this.canvas.dispose(); this.field.dispose(); this.transition.dispose(); this.grid = null; this.frame = null; this.state = null;
    this.diagnostic.gpu = 'disposed'; this.diagnostic.bufferCount = 0; this.diagnostic.retainedGrids = 0; this.diagnostic.morphActive = false;
  }
  private generate() {
    if (!this.frame || !this.frame.stations.length || this.disposed) return;
    const meshBudget = this.width < TERRAIN_ENCODING.mobileWidth ? Math.min(32, this.budget.terrainMesh) : this.budget.terrainMesh;
    const { width, height } = terrainDimensions(meshBudget, this.frame.field.bounds);
    const stations = this.frame.stations.map(({ lon, lat, value, globalComponent, localComponent, uncertaintyProxy, windSpeed, windDirection }) => ({ lon, lat, value, globalComponent, localComponent, uncertaintyProxy, windSpeed, windDirection }));
    const key = `${this.frame.pollutant}/${width}/${height}/${this.frame.field.bounds.join(',')}/${stations.map(point => `${point.lon},${point.lat},${point.value}`).join('|')}`;
    if (key === this.dataKey) return;
    this.dataKey = key;
    const grid = this.field.generate({ revision: ++this.revision, width, height, bounds: this.frame.field.bounds, stations });
    const previous = this.transition.getPair();
    // Resolution changes snapshot/resample once rather than retaining another mesh queue.
    if (previous && (previous.target.width !== width || previous.target.height !== height) && previous.target.bounds.every((value, index) => value === grid.bounds[index])) {
      const displayed = blendFieldGrids(previous.previous, previous.target, this.transition.progress(this.seconds, this.animating()));
      this.transition.accept(blendFieldGrids(displayed, grid, 0), this.seconds, false);
    }
    this.transition.accept(grid, this.seconds, this.animating() && this.active); this.grid = grid; ++this.geometryVersion;
    this.diagnostic.mesh = `${width}×${height}`; this.diagnostic.vertices = width * height; this.diagnostic.triangles = (width - 1) * (height - 1) * 2; this.diagnostic.revision = grid.revision;
    this.canvas.invalidateProjection();
  }
  private refreshPresentation() {
    const fallbackReason = this.budget.tier === 'LOW' ? 'LOW 性能预算' : this.width < TERRAIN_ENCODING.mobileWidth ? '窄屏 2.5D' : this.diagnostic.gpu !== 'ready' ? `WebGL ${this.diagnostic.gpu}` : null;
    this.diagnostic.fallback = fallbackReason !== null; this.diagnostic.fallbackReason = fallbackReason;
    this.diagnostic.renderer = fallbackReason ? 'Canvas geographic 2.5D' : 'MapLibre shared-context WebGL';
    this.diagnostic.mode = this.mode; this.diagnostic.modeAmount = this.modeTransition.value(this.seconds, this.animating());
    this.diagnostic.morphProgress = this.transition.progress(this.seconds, this.animating());
    this.diagnostic.morphActive = this.diagnostic.morphProgress < 1 || Math.abs(this.diagnostic.modeAmount - (this.mode === '3d' ? 1 : 0)) > .0001;
    if (this.diagnostic.morphProgress >= 1) this.transition.finish();
    this.diagnostic.retainedGrids = this.transition.getRetainedGrids(); this.canvas.setVisible(this.active && !!fallbackReason);
  }
  private paint() {
    if (this.disposed || !this.active) return;
    const pair = this.transition.getPair();
    if (this.diagnostic.fallback && pair) this.canvas.draw(pair.previous, pair.target, this.diagnostic.morphProgress, this.diagnostic.modeAmount);
    this.map.triggerRepaint();
  }
  private initialize(gl: GL) {
    if (this.disposed) return;
    this.releaseGL(); this.gl = gl;
    try {
      this.program = createProgram(gl); this.vertices = gl.createBuffer(); this.indices = gl.createBuffer();
      if (!this.vertices || !this.indices) throw new Error('Terrain buffer allocation unavailable.');
      if ('createVertexArray' in gl) this.vao = gl.createVertexArray();
      this.diagnostic.gpu = 'ready'; this.diagnostic.error = null; this.diagnostic.bufferCount = 2;
    } catch (error) { this.releaseGL(); this.gl = gl; this.diagnostic.gpu = 'error'; this.diagnostic.error = error instanceof Error ? error.message : String(error); }
    this.refreshPresentation(); this.paint();
  }
  private draw(gl: GL, options: CustomRenderMethodInput) {
    if (this.disposed || !this.active || this.diagnostic.fallback || !this.grid || !this.program || !this.vertices || !this.indices) return;
    const previousProgram = gl.getParameter(gl.CURRENT_PROGRAM), previousBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING), previousIndices = gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING);
    const depth = gl.isEnabled(gl.DEPTH_TEST), stencil = gl.isEnabled(gl.STENCIL_TEST), cull = gl.isEnabled(gl.CULL_FACE), blend = gl.isEnabled(gl.BLEND);
    const depthMask = gl.getParameter(gl.DEPTH_WRITEMASK), blendSource = gl.getParameter(gl.BLEND_SRC_RGB), blendTarget = gl.getParameter(gl.BLEND_DST_RGB), blendAlphaSource = gl.getParameter(gl.BLEND_SRC_ALPHA), blendAlphaTarget = gl.getParameter(gl.BLEND_DST_ALPHA);
    const gl2 = 'bindVertexArray' in gl ? gl as WebGL2RenderingContext : null, previousVao = gl2?.getParameter(gl2.VERTEX_ARRAY_BINDING);
    try {
      gl2?.bindVertexArray(this.vao); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const pair = this.transition.getPair()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vertices); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
      if (this.uploadedVersion !== this.geometryVersion) {
        gl.bufferData(gl.ARRAY_BUFFER, terrainVertices(pair.previous, pair.target), gl.DYNAMIC_DRAW); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, terrainIndices(this.grid.width, this.grid.height), gl.STATIC_DRAW); this.uploadedVersion = this.geometryVersion;
      }
      gl.useProgram(this.program.program);
      const sizes = [2, 2, 2, 2, 1], offsets = [0, 2, 4, 6, 8];
      this.program.attributes.forEach((location, index) => { if (location < 0) return; gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, sizes[index], gl.FLOAT, false, TERRAIN_ENCODING.stride * 4, offsets[index] * 4); });
      const [west, south, east, north] = this.grid.bounds, topLeft = MercatorCoordinate.fromLngLat([west, north]), bottomRight = MercatorCoordinate.fromLngLat([east, south]);
      const mercatorHeight = MercatorCoordinate.fromLngLat([(west + east) / 2, (south + north) / 2]).meterInMercatorCoordinateUnits() * TERRAIN_ENCODING.maximumHeightMetres;
      gl.uniformMatrix4fv(this.program.uniforms.u_matrix, false, options.defaultProjectionData.mainMatrix);
      gl.uniform4fv(this.program.uniforms.u_extent, [topLeft.x, topLeft.y, bottomRight.x, bottomRight.y]); gl.uniform1f(this.program.uniforms.u_height, mercatorHeight);
      gl.uniform1f(this.program.uniforms.u_mode, this.diagnostic.modeAmount); gl.uniform1f(this.program.uniforms.u_morph, this.diagnostic.morphProgress); gl.uniform2fv(this.program.uniforms.u_mesh, [this.grid.width, this.grid.height]);
      gl.drawElements(gl.TRIANGLES, this.diagnostic.triangles * 3, gl.UNSIGNED_SHORT, 0);
      this.program.attributes.forEach(location => { if (location >= 0) gl.disableVertexAttribArray(location); });
    } finally {
      gl2?.bindVertexArray(previousVao ?? null); gl.useProgram(previousProgram); gl.bindBuffer(gl.ARRAY_BUFFER, previousBuffer); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, previousIndices);
      gl.depthMask(depthMask); gl.blendFuncSeparate(blendSource, blendTarget, blendAlphaSource, blendAlphaTarget);
      if (depth) gl.enable(gl.DEPTH_TEST); if (stencil) gl.enable(gl.STENCIL_TEST); if (cull) gl.enable(gl.CULL_FACE); if (!blend) gl.disable(gl.BLEND);
    }
  }
  private releaseGL() {
    if (this.gl) { if (this.program) this.gl.deleteProgram(this.program.program); if (this.vertices) this.gl.deleteBuffer(this.vertices); if (this.indices) this.gl.deleteBuffer(this.indices); if (this.vao && 'deleteVertexArray' in this.gl) this.gl.deleteVertexArray(this.vao); }
    this.program = null; this.vertices = null; this.indices = null; this.vao = null; this.uploadedVersion = -1; this.diagnostic.bufferCount = 0;
  }
  private animating() { return !!this.state && !this.state.animationPaused && !this.state.reducedMotion; }
  private contextLost = () => { if (!this.disposed) { this.releaseGL(); this.diagnostic.gpu = 'lost'; this.refreshPresentation(); this.paint(); } };
  private contextRestored = () => { if (!this.disposed && this.gl) this.initialize(this.gl); };
  private mapMoved = () => { if (!this.disposed) { this.canvas.invalidateProjection(); this.paint(); } };
}

export default AirTerrain;
