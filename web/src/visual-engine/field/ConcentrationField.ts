import { windVector } from './WindField';

export const FIELD_ENCODING = Object.freeze({ maximumConcentration: 180, maximumResidual: 90, maximumStressHalfWidth: 72, maximumWindSpeed: 8, distanceFloor: .0000003, distanceExponent: 1.4, coverageDecay: .00014 });
export interface FieldSample {
  lon: number; lat: number; value: number; globalComponent: number | null; localComponent: number | null;
  uncertaintyProxy: number; windSpeed: number | null; windDirection: number | null;
}
export interface FieldRequest {
  revision: number; width: number; height: number;
  bounds: readonly [number, number, number, number]; stations: FieldSample[];
}
export interface FieldGrid {
  revision: number; width: number; height: number; bounds: readonly [number, number, number, number];
  /** R concentration/180; G absolute stress half-width/72; B global/180; A signed local/90. */
  rgba: Uint8Array;
  /** R coverage; G wind x; B wind y; A wind speed/8 (zero when missing). */
  flow: Uint8Array;
}
interface FieldGeometry { key: string; weights: Float32Array; denominators: Float64Array; coverage: Uint8Array; pixels: number; stationCount: number }
const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const byte = (value: number) => Math.round(clamp(value) * 255);

/** One bounded geometry cache per worker/fallback; replaced coordinates can be collected. */
export class ConcentrationField {
  private geometry: FieldGeometry | null = null;

  generate(request: FieldRequest): FieldGrid {
    const { width, height, bounds, stations } = request;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2 || width > 512 || height > 512 || !stations.length || stations.length > 256) throw new RangeError('Invalid interpolation dimensions or station count.');
    const [west, south, east, north] = bounds;
    if (!bounds.every(Number.isFinite) || west >= east || south >= north || stations.some(station => ![station.lon, station.lat, station.value, station.uncertaintyProxy].every(Number.isFinite))) throw new RangeError('Interpolation requires finite coordinates and station values.');
    const key = `${bounds.join(',')}/${width},${height}/${stations.map(station => `${station.lon},${station.lat}`).join('|')}`;
    if (this.geometry?.key !== key) this.geometry = this.createGeometry(request, key);
    const geometry = this.geometry;
    const rgba = new Uint8Array(geometry.pixels * 4), flow = new Uint8Array(geometry.pixels * 4);
    const vectors = stations.map(station => windVector(station.windDirection, station.windSpeed));
    for (let pixel = 0; pixel < geometry.pixels; pixel++) {
      let value = 0, global = 0, local = 0, stress = 0, windX = 0, windY = 0, windSpeed = 0, windWeight = 0;
      for (let station = 0; station < geometry.stationCount; station++) {
        const weight = geometry.weights[pixel * geometry.stationCount + station], point = stations[station], vector = vectors[station];
        value += point.value * weight;
        // Missing decomposition does not generate a regional model: rendering falls back to observed.
        global += (point.globalComponent ?? point.value) * weight; local += (point.localComponent ?? 0) * weight;
        // uncertaintyProxy=e/40, so proxy*C/180 is (C*e/100)/72; this is stress, not probability.
        stress += clamp(point.uncertaintyProxy * point.value / FIELD_ENCODING.maximumConcentration) * weight;
        if (vector.available) { windX += vector.x * weight; windY += vector.y * weight; windSpeed += vector.speed * weight; windWeight += weight; }
      }
      const denominator = geometry.denominators[pixel], offset = pixel * 4;
      rgba[offset] = byte(value / denominator / FIELD_ENCODING.maximumConcentration);
      rgba[offset + 1] = byte(stress / denominator);
      rgba[offset + 2] = byte(global / denominator / FIELD_ENCODING.maximumConcentration);
      rgba[offset + 3] = byte(.5 + local / denominator / (2 * FIELD_ENCODING.maximumResidual));
      flow[offset] = geometry.coverage[pixel];
      if (windWeight) {
        const length = Math.hypot(windX, windY);
        flow[offset + 1] = byte(.5 + (length > 1e-9 ? windX / length : 0) * .5);
        flow[offset + 2] = byte(.5 + (length > 1e-9 ? windY / length : 0) * .5);
        flow[offset + 3] = byte(windSpeed / windWeight / FIELD_ENCODING.maximumWindSpeed * clamp(length / windWeight));
      } else { flow[offset + 1] = 128; flow[offset + 2] = 128; flow[offset + 3] = 0; }
    }
    return { revision: request.revision, width, height, bounds, rgba, flow };
  }

  dispose() { this.geometry = null; }
  getCacheBytes() { return this.geometry ? this.geometry.weights.byteLength + this.geometry.denominators.byteLength + this.geometry.coverage.byteLength : 0; }

  private createGeometry(request: FieldRequest, key: string): FieldGeometry {
    const { width, height, bounds: [west, south, east, north], stations } = request;
    const pixels = width * height, stationCount = stations.length;
    const weights = new Float32Array(pixels * stationCount), denominators = new Float64Array(pixels), coverage = new Uint8Array(pixels);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const lon = west + (east - west) * x / (width - 1), lat = north - (north - south) * y / (height - 1), pixel = y * width + x;
      let denominator = 0, nearest = Infinity;
      for (let station = 0; station < stationCount; station++) {
        const point = stations[station], distance = ((lon - point.lon) * .882) ** 2 + (lat - point.lat) ** 2;
        nearest = Math.min(nearest, distance);
        const weight = 1 / Math.max(distance, FIELD_ENCODING.distanceFloor) ** FIELD_ENCODING.distanceExponent;
        weights[pixel * stationCount + station] = weight;
        denominator += weights[pixel * stationCount + station];
      }
      denominators[pixel] = denominator;
      const edge = clamp(Math.min(x / 10, (width - 1 - x) / 10, y / 12, (height - 1 - y) / 12));
      coverage[pixel] = byte(Math.exp(-nearest / FIELD_ENCODING.coverageDecay) * edge);
    }
    return { key, weights, denominators, coverage, pixels, stationCount };
  }
}

export default ConcentrationField;
