import type { GeoJSONSourceSpecification } from 'maplibre-gl';
import packedGeography from './tianxin-geography.json.gz.base64?raw';
import packedManifest from './geography-packed-manifest.json';

export type GeographyCollection = Extract<GeoJSONSourceSpecification['data'], { type: 'FeatureCollection' }>;

export type GeographyStatus = 'idle' | 'decoding' | 'decompressing' | 'parsing' | 'ready' | 'error';
export interface GeographySnapshot {
  status: GeographyStatus; error: string | null; attempts: number; featureCount: number;
  sourceBytes: number; compressedBytes: number; sourceSha256: string;
  decodeMs: number; decompressMs: number; parseMs: number; totalMs: number;
  integrity: 'build SHA byte-exact; native gzip CRC; feature-count';
}
export interface GeographyManifest { features: number; sourceBytes: number; compressedBytes: number; sourceSha256: string }
export interface GeographyEnvironment {
  now(): number;
  decode(encoded: string): Uint8Array;
  decompress(bytes: Uint8Array): Promise<string>;
}
export interface GeographyLoader {
  load(): Promise<GeographyCollection>;
  getSnapshot(): GeographySnapshot;
  subscribe(listener: () => void): () => void;
}

/** Chunked conversion avoids one giant binary-string allocation alongside the compressed bytes. */
export function decodeGeographyBase64(encoded: string) {
  if (encoded.length % 4) throw new Error('离线城市资料不完整，请重新打开完整作品文件。');
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array(encoded.length / 4 * 3 - padding);
  let write = 0;
  for (let offset = 0; offset < encoded.length; offset += 65536) {
    const decoded = atob(encoded.slice(offset, offset + 65536));
    for (let index = 0; index < decoded.length; index++) bytes[write++] = decoded.charCodeAt(index);
  }
  return bytes;
}
const environment: GeographyEnvironment = {
  now: () => typeof performance !== 'undefined' ? performance.now() : Date.now(),
  decode: decodeGeographyBase64,
  decompress: async bytes => {
    if (typeof DecompressionStream === 'undefined' || typeof Blob === 'undefined' || typeof Response === 'undefined') throw new Error('当前浏览器无法展开离线城市资料。请使用较新的 Edge 或 Chrome 打开作品；空气数据与方案计算仍可使用。');
    const copy = new Uint8Array(bytes.length); copy.set(bytes);
    return new Response(new Blob([copy]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  },
};

/** One successful parse shared by WorldMap and both retained workbench maps. Failed loads can retry. */
export function createGeographyLoader(resource: string, manifest: GeographyManifest, platform: GeographyEnvironment = environment): GeographyLoader {
  const encoded = resource.trim(), subscribers = new Set<() => void>();
  let result: Promise<GeographyCollection> | null = null;
  let snapshot: GeographySnapshot = { status: 'idle', error: null, attempts: 0, featureCount: 0, sourceBytes: manifest.sourceBytes, compressedBytes: manifest.compressedBytes, sourceSha256: manifest.sourceSha256, decodeMs: 0, decompressMs: 0, parseMs: 0, totalMs: 0, integrity: 'build SHA byte-exact; native gzip CRC; feature-count' };
  const publish = (update: Partial<GeographySnapshot>) => { snapshot = { ...snapshot, ...update }; [...subscribers].forEach(listener => listener()); };
  return {
    getSnapshot: () => snapshot,
    subscribe: listener => { subscribers.add(listener); return () => { subscribers.delete(listener); }; },
    load: () => {
      if (result) return result;
      const started = platform.now();
      publish({ status: 'decoding', attempts: snapshot.attempts + 1, error: null, decodeMs: 0, decompressMs: 0, parseMs: 0, totalMs: 0 });
      // Start in a microtask so synchronous feature-detection/decoding failures also clear the shared promise.
      result = Promise.resolve().then(async () => {
        const decodedAt = platform.now(), bytes = platform.decode(encoded);
        if (bytes.length !== manifest.compressedBytes) throw new Error('离线城市资料字节数不完整，请重新打开完整作品文件。');
        const decompressAt = platform.now(); publish({ status: 'decompressing', decodeMs: decompressAt - decodedAt });
        const text = await platform.decompress(bytes), parseAt = platform.now(); publish({ status: 'parsing', decompressMs: parseAt - decompressAt });
        const collection: unknown = JSON.parse(text);
        if (!collection || typeof collection !== 'object' || !('type' in collection) || collection.type !== 'FeatureCollection' || !('features' in collection) || !Array.isArray(collection.features) || collection.features.length !== manifest.features) throw new Error('城市要素校验未通过，未使用不完整地图。请重新打开完整作品文件。');
        const ended = platform.now(); publish({ status: 'ready', featureCount: collection.features.length, parseMs: ended - parseAt, totalMs: ended - started });
        return collection as GeographyCollection;
      }).catch(error => {
        result = null; const detail = error instanceof Error ? error.message : '';
        const message = /[\u4e00-\u9fff]/.test(detail) ? detail : `离线城市资料未能展开，请重试。${detail ? `（${detail}）` : ''}`;
        publish({ status: 'error', error: message, totalMs: platform.now() - started }); throw new Error(message);
      });
      return result;
    },
  };
}
export const geographyLoader = createGeographyLoader(packedGeography, packedManifest);
export const loadGeography = () => geographyLoader.load();

/** Consumer cancellation does not abort the shared load or allow an inactive map to initialize. */
export function consumeGeography(loader: GeographyLoader, callbacks: { active(): boolean; loaded(collection: GeographyCollection): void; failed(error: Error): void }) {
  let cancelled = false;
  if (callbacks.active()) void loader.load().then(collection => { if (!cancelled && callbacks.active()) callbacks.loaded(collection); }, error => { if (!cancelled && callbacks.active()) callbacks.failed(error instanceof Error ? error : new Error('城市资料载入失败。')); });
  return () => { cancelled = true; };
}
