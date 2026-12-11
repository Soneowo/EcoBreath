/** Rendering cache only: the inverse-distance formula and display scale stay unchanged. */
export interface AirFieldPoint { lon: number; lat: number }
export type AirFieldExtent = readonly [number, number, number, number];
export interface AirFieldGeometry {
  width: number;
  height: number;
  stationCount: number;
  weights: Float64Array;
  denominators: Float64Array;
  alpha: Uint8ClampedArray;
}
const stops = [[55, 167, 132], [111, 180, 103], [171, 184, 90], [211, 166, 75], [224, 125, 88]];

export function airFieldCoordinateKey(points: readonly AirFieldPoint[]) {
  // Order matters because values follow the same station order.
  return points.map(point => `${point.lon},${point.lat}`).join('|');
}

export function createAirFieldGeometry(points: readonly AirFieldPoint[], extent: AirFieldExtent, height = 300): AirFieldGeometry {
  const [west, south, east, north] = extent;
  const width = Math.round(height * (east - west) * .882 / (north - south));
  const stationCount = points.length, pixels = width * height;
  const weights = new Float64Array(pixels * stationCount), denominators = new Float64Array(pixels), alpha = new Uint8ClampedArray(pixels);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const lon = west + (east - west) * x / width, lat = north - (north - south) * y / height;
    const pixel = y * width + x;
    let denominator = 0, near = Infinity;
    for (let station = 0; station < stationCount; station++) {
      const point = points[station];
      const distance = ((lon - point.lon) * .882) ** 2 + (lat - point.lat) ** 2;
      near = Math.min(near, distance);
      const weight = 1 / Math.max(distance, .0000003) ** 1.4;
      weights[pixel * stationCount + station] = weight;
      denominator += weight;
    }
    denominators[pixel] = denominator;
    alpha[pixel] = Math.round(120 * Math.exp(-near / .00007) * Math.min(1, x / 12, (width - x) / 12, y / 15, (height - y) / 15));
  }
  return { width, height, stationCount, weights, denominators, alpha };
}

export function paintAirField(geometry: AirFieldGeometry, values: readonly number[]) {
  const pixels = geometry.width * geometry.height;
  const rgba = new Uint8ClampedArray(pixels * 4);
  for (let pixel = 0; pixel < pixels; pixel++) {
    let numerator = 0;
    for (let station = 0; station < geometry.stationCount; station++) numerator += values[station] * geometry.weights[pixel * geometry.stationCount + station];
    const value = numerator / geometry.denominators[pixel];
    const t = Math.max(0, Math.min(1, (value - 20) / 110)), p = t * 4, j = Math.min(3, Math.floor(p)), a = p - j;
    for (let channel = 0; channel < 3; channel++) rgba[pixel * 4 + channel] = stops[j][channel] * (1 - a) + stops[j + 1][channel] * a;
    rgba[pixel * 4 + 3] = geometry.alpha[pixel];
  }
  return rgba;
}
