import { FIELD_ENCODING, type FieldGrid } from '../field/ConcentrationField';
import { VISUAL_MOTION } from '../core/AnimationController';

export const TERRAIN_ENCODING = Object.freeze({ maximumConcentration: FIELD_ENCODING.maximumConcentration, maximumHeightMetres: 1500, heightLabel: '浓度视觉高度', stride: 9, mobileWidth: 650 });
const clamp = (value: number) => Math.max(0, Math.min(1, value));
export function concentrationHeight(value: number) { return clamp(value / TERRAIN_ENCODING.maximumConcentration) * TERRAIN_ENCODING.maximumHeightMetres; }
export function terrainDimensions(mesh: number, bounds: readonly number[]) {
  const height = Math.max(8, Math.min(80, Math.round(mesh)));
  const aspect = (bounds[2] - bounds[0]) * .882 / (bounds[3] - bounds[1]);
  return { width: Math.max(8, Math.min(80, Math.round(height * aspect))), height };
}
const concentrationAt = (grid: FieldGrid, x: number, y: number) => grid.rgba[(Math.max(0, Math.min(grid.height - 1, y)) * grid.width + Math.max(0, Math.min(grid.width - 1, x))) * 4] / 255;
/** GPU attributes are bounded to one previous/current pair, both on canonical IDW geometry. */
export function terrainVertices(previous: FieldGrid, target: FieldGrid) {
  if (previous.width !== target.width || previous.height !== target.height) throw new RangeError('Terrain morph grids require matching dimensions.');
  const vertices = new Float32Array(target.width * target.height * TERRAIN_ENCODING.stride);
  for (let y = 0; y < target.height; y++) for (let x = 0; x < target.width; x++) {
    const offset = (y * target.width + x) * TERRAIN_ENCODING.stride;
    const gradient = (grid: FieldGrid) => [
      (concentrationAt(grid, x + 1, y) - concentrationAt(grid, x - 1, y)) * (grid.width - 1) / 2,
      (concentrationAt(grid, x, y + 1) - concentrationAt(grid, x, y - 1)) * (grid.height - 1) / 2,
    ];
    vertices.set([x / (target.width - 1), y / (target.height - 1), concentrationAt(previous, x, y), concentrationAt(target, x, y), ...gradient(previous), ...gradient(target), target.flow[(y * target.width + x) * 4] / 255], offset);
  }
  return vertices;
}
export function terrainIndices(width: number, height: number) {
  if (width * height > 65535 || width < 2 || height < 2) throw new RangeError('Terrain mesh exceeds its unsigned-short budget.');
  const indices = new Uint16Array((width - 1) * (height - 1) * 6);
  let offset = 0;
  for (let y = 0; y < height - 1; y++) for (let x = 0; x < width - 1; x++) {
    const a = y * width + x, b = a + 1, c = a + width, d = c + 1;
    indices.set([a, c, b, b, c, d], offset); offset += 6;
  }
  return indices;
}
/** One 850ms scalar morph, interrupted from its currently displayed state. */
export class TerrainModeTransition {
  private previous = 1;
  private target = 1;
  private started = 0;
  value(seconds: number, animated = true) {
    const t = animated ? clamp((seconds - this.started) / (VISUAL_MOTION.world / 1000)) : 1;
    return this.previous + (this.target - this.previous) * t * t * (3 - 2 * t);
  }
  accept(target: number, seconds: number, animated: boolean) { this.previous = animated ? this.value(seconds) : target; this.target = target; this.started = seconds; }
  finish() { this.previous = this.target; }
}
