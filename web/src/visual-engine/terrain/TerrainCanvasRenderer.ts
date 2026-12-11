import type { Map as GLMap } from 'maplibre-gl';
import type { FieldGrid } from '../field/ConcentrationField';

/** Geographic 2.5D fallback: polygons keep their basemap anchors, height is a screen metaphor. */
export class TerrainCanvasRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;
  private width = 1;
  private height = 1;
  private ratio = 1;
  private projection: { x: number; y: number }[] = [];
  private projectionKey = '';
  private paintedPrevious: FieldGrid | null = null;
  private paintedTarget: FieldGrid | null = null;
  private paintedProgress = -1;
  private paintedMode = -1;
  private dirty = true;
  constructor(private readonly map: GLMap) {}
  attach(canvas: HTMLCanvasElement | null) {
    if (this.canvas && this.canvas !== canvas) { this.context?.clearRect(0, 0, this.width, this.height); this.canvas.hidden = true; }
    this.canvas = canvas; this.context = canvas?.getContext('2d') ?? null; this.resize(this.width, this.height, this.ratio);
  }
  resize(width: number, height: number, ratio: number) {
    this.width = Math.max(1, width); this.height = Math.max(1, height); this.ratio = Math.max(1, Math.min(1.5, ratio));
    if (this.canvas) { this.canvas.width = Math.round(this.width * this.ratio); this.canvas.height = Math.round(this.height * this.ratio); this.context?.setTransform(this.ratio, 0, 0, this.ratio, 0, 0); }
    this.invalidateProjection();
  }
  invalidateProjection() { this.projectionKey = ''; this.dirty = true; }
  setVisible(visible: boolean) { if (this.canvas) this.canvas.hidden = !visible; }
  draw(previous: FieldGrid, target: FieldGrid, progress: number, mode: number) {
    const context = this.context;
    if (!context || !this.canvas || this.canvas.hidden) return;
    // Canvas retains its bitmap. Re-rasterize only data/morph/camera/size changes;
    // a static low-performance terrain does not need 1,364 triangle gradients per tick.
    if (!this.dirty && previous===this.paintedPrevious && target===this.paintedTarget && progress===this.paintedProgress && mode===this.paintedMode) return;
    context.clearRect(0, 0, this.width, this.height);
    const key = `${target.width}/${target.height}/${target.bounds.join(',')}`;
    if (this.projectionKey !== key) {
      const [west, south, east, north] = target.bounds;
      this.projection = Array.from({ length: target.width * target.height }, (_, index) => {
        const lon = west + (east - west) * (index % target.width) / (target.width - 1);
        const lat = north - (north - south) * Math.floor(index / target.width) / (target.height - 1);
        const point = this.map.project([lon, lat]); return { x: point.x, y: point.y };
      });
      this.projectionKey = key;
    }
    const levels = new Float32Array(target.width * target.height);
    for (let index = 0; index < levels.length; index++) levels[index] = (previous.rgba[index * 4] * (1 - progress) + target.rgba[index * 4] * progress) / 255;
    const projected = (index: number) => ({ x: this.projection[index].x, y: this.projection[index].y - levels[index] * Math.min(260, this.height * .4) * mode });
    const color = (level: number) => {
      const blend = Math.min(1, level * 1.8), warm = Math.max(0, (level - .43) / .47);
      const channels = [214 + (122 - 214) * blend, 227 + (153 - 227) * blend, 186 + (100 - 186) * blend];
      const ochre = [173, 135, 82]; return channels.map((channel, index) => Math.round(channel * (1 - warm) + ochre[index] * warm));
    };
    const contourSegments: { x: number; y: number }[][] = [];
    // Vertex gradients create continuous triangular slopes; no decorative checkerboard grid.
    for (let y = 0; y < target.height - 1; y++) for (let x = 0; x < target.width - 1; x++) {
      const a = y * target.width + x, b = a + 1, c = a + target.width, d = c + 1;
      for (const corners of [[a, c, b], [b, c, d]]) {
        const coverage = corners.reduce((sum, index) => sum + target.flow[index * 4] / 255, 0) / 3;
        if (coverage < .015) continue;
        const low = corners.reduce((left, right) => levels[left] < levels[right] ? left : right), high = corners.reduce((left, right) => levels[left] > levels[right] ? left : right);
        const minimum = levels[low], maximum = levels[high], start = projected(low), end = projected(high);
        const slope = (levels[b] - levels[a]) * target.width * -.32 + (levels[c] - levels[a]) * target.height * -.25;
        const shade = Math.max(.77, Math.min(1.06, .94 + slope * mode));
        const paintColor = (level: number) => { const channels = color(level).map(channel => Math.round(channel * shade)); return `rgba(${channels.join(',')},${(.21 + .50 * mode) * Math.min(1, coverage / .23)})`; };
        const gradient = context.createLinearGradient(start.x, start.y, end.x === start.x && end.y === start.y ? end.x + 1 : end.x, end.y);
        gradient.addColorStop(0, paintColor(minimum)); gradient.addColorStop(1, paintColor(maximum));
        context.beginPath(); corners.forEach((index, corner) => { const point = projected(index); if (corner) context.lineTo(point.x, point.y); else context.moveTo(point.x, point.y); }); context.closePath();
        context.fillStyle = gradient; context.fill();
        // A subpixel same-color overlap hides antialiasing seams without showing mesh cells.
        context.strokeStyle = gradient; context.lineWidth = .35; context.stroke();
        if (coverage > .28) for (let contour = Math.ceil(minimum * 18) / 18; contour < maximum; contour += 1 / 18) {
          const intersections: { x: number; y: number }[] = [];
          for (let edge = 0; edge < 3; edge++) {
            const first = corners[edge], second = corners[(edge + 1) % 3], from = levels[first], to = levels[second];
            if ((contour >= from && contour < to) || (contour >= to && contour < from)) {
              const amount = (contour - from) / (to - from), p = projected(first), q = projected(second);
              intersections.push({ x: p.x + (q.x - p.x) * amount, y: p.y + (q.y - p.y) * amount });
            }
          }
          if (intersections.length === 2) contourSegments.push(intersections);
        }
      }
    }
    context.beginPath(); contourSegments.forEach(([from, to]) => { context.moveTo(from.x, from.y); context.lineTo(to.x, to.y); });
    context.strokeStyle = `rgba(80,105,56,${.16 + .17 * mode})`; context.lineWidth = .7; context.stroke();
    this.paintedPrevious=previous; this.paintedTarget=target; this.paintedProgress=progress; this.paintedMode=mode; this.dirty=false;
  }
  dispose() { this.context?.clearRect(0, 0, this.width, this.height); this.setVisible(false); this.canvas = null; this.context = null; this.projection = []; this.projectionKey = ''; this.paintedPrevious=null; this.paintedTarget=null; this.dirty=true; }
}
