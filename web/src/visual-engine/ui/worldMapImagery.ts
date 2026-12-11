import type { Map as GLMap } from 'maplibre-gl';
import { imagerySource, type ImageryConfig } from '../../components/ImagerySettings';

const SOURCE = 'bv-authorized-imagery';
const LAYER = 'bv-authorized-imagery';
const VECTOR_LAYERS = ['landuse', 'green', 'water-edge', 'water', 'waterway', 'road-local-edge', 'road-local', 'road-edge', 'road', 'road-construction', 'path', 'building-footprints', 'building-outline', 'buildings'];
export type WorldImageryStatus = 'idle' | 'loading' | 'ready' | 'error';
export function validImageryConfig(config: ImageryConfig | null | undefined): config is ImageryConfig {
  if (!config) return false;
  return config.provider === 'tianditu' ? /^[a-fA-F0-9]{32}$/.test(config.key) : config.provider === 'maptiler' && /^[A-Za-z0-9_-]{12,256}$/.test(config.key);
}
/** Adds a raster beneath the existing scientific layers. Never calls setStyle. */
export function connectWorldImagery(map: GLMap, config: ImageryConfig, onStatus: (status: WorldImageryStatus) => void) {
  if (!validImageryConfig(config)) { onStatus('error'); return () => {}; }
  let disposed = false, failed = false;
  const visibility = VECTOR_LAYERS.filter(id => map.getLayer(id)).map(id => [id, map.getLayoutProperty(id, 'visibility') ?? 'visible'] as const);
  const removeRaster = () => { if (map.getLayer(LAYER)) map.removeLayer(LAYER); if (map.getSource(SOURCE)) map.removeSource(SOURCE); };
  const restore = () => { for (const [id, value] of visibility) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', value); };
  const fail = () => { if (disposed || failed) return; failed = true; clearTimeout(timer); removeRaster(); restore(); onStatus('error'); };
  const onError = (event: {sourceId?: string}) => { if (event.sourceId === SOURCE) fail(); };
  const onData = (event: {sourceId?: string; isSourceLoaded?: boolean}) => {
    if (disposed || failed || event.sourceId !== SOURCE || !event.isSourceLoaded) return;
    clearTimeout(timer);
    for (const [id] of visibility) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
    onStatus('ready');
  };
  // The only URLs with a user credential are generated here, after explicit
  // connection. No token is placed in DOM diagnostics, export, or storage.
  const timer = setTimeout(fail, 15000);
  onStatus('loading'); map.on('error', onError); map.on('sourcedata', onData);
  try {
    map.addSource(SOURCE, imagerySource(config));
    map.addLayer({ id: LAYER, type: 'raster', source: SOURCE, paint: { 'raster-opacity': 1, 'raster-fade-duration': 160 } }, 'landuse');
  } catch { fail(); }
  return () => { disposed = true; clearTimeout(timer); map.off('error', onError); map.off('sourcedata', onData); if (map.getStyle()) { removeRaster(); restore(); } };
}
