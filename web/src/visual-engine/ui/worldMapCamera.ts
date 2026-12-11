/** Camera mathematics for the finite, supplied research area (Web Mercator). */
export type ResearchBounds = readonly [number, number, number, number];
const TILE_SIZE = 512;
const radians = (angle: number) => angle * Math.PI / 180;
const mercatorY = (latitude: number) => (1 - Math.asinh(Math.tan(radians(latitude))) / Math.PI) / 2;
const latitudeAt = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
function dimensions(width: number, height: number, pitch = 0, bearing = 0) {
  const a = radians(bearing), p = radians(Math.max(0, Math.min(60, pitch)));
  // MapLibre's standard 36.87° vertical field of view. At pitch, reserve the
  // far edge of the ground plane, not just its unpitched screen rectangle.
  const perspective = 1 / Math.max(.15, Math.cos(p) - Math.sin(p) / 3);
  return {
    width: (Math.abs(width * Math.cos(a)) + Math.abs(height * Math.sin(a))) * perspective,
    height: (Math.abs(height * Math.cos(a)) + Math.abs(width * Math.sin(a))) * perspective,
  };
}
export function researchCoverZoom(width: number, height: number, bounds: ResearchBounds, pitch = 0, bearing = 0) {
  const view = dimensions(Math.max(1, width), Math.max(1, height), pitch, bearing);
  const spanX = (bounds[2] - bounds[0]) / 360, spanY = mercatorY(bounds[1]) - mercatorY(bounds[3]);
  return Math.max(Math.log2(view.width / (TILE_SIZE * spanX)), Math.log2(view.height / (TILE_SIZE * spanY))) + .04;
}
export function researchCenter(width: number, height: number, zoom: number, station: {lon: number; lat: number}, bounds: ResearchBounds, pitch = 0, bearing = 0): [number, number] {
  const view = dimensions(width, height, pitch, bearing), scale = TILE_SIZE * 2 ** zoom;
  const clamp = (value: number, low: number, high: number, half: number) => high - low > half * 2 ? Math.max(low + half, Math.min(high - half, value)) : (low + high) / 2;
  const x = clamp((station.lon + 180) / 360, (bounds[0] + 180) / 360, (bounds[2] + 180) / 360, view.width / (2 * scale));
  const y = clamp(mercatorY(station.lat), mercatorY(bounds[3]), mercatorY(bounds[1]), view.height / (2 * scale));
  return [x * 360 - 180, latitudeAt(y)];
}
/** Fixed overview envelope: a resize recomputes this around the area, never a selected node. */
export function researchOverview(width: number, height: number, bounds: ResearchBounds, padding = 24) {
  const centerX = (bounds[0] + bounds[2] + 360) / 720, north = mercatorY(bounds[3]), south = mercatorY(bounds[1]), centerY = (north + south) / 2;
  const zoom = Math.min(Math.log2(Math.max(1, width - padding * 2) / (TILE_SIZE * ((bounds[2] - bounds[0]) / 360))), Math.log2(Math.max(1, height - padding * 2) / (TILE_SIZE * (south - north))));
  const halfX = width / (2 * TILE_SIZE * 2 ** zoom), halfY = height / (2 * TILE_SIZE * 2 ** zoom);
  return {
    center: [centerX * 360 - 180, latitudeAt(centerY)] as [number, number], zoom,
    envelope: [(centerX - halfX) * 360 - 180, latitudeAt(centerY + halfY), (centerX + halfX) * 360 - 180, latitudeAt(centerY - halfY)] as ResearchBounds,
  };
}
