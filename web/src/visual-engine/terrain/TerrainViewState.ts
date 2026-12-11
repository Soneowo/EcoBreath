import { useSyncExternalStore } from 'react';

export type TerrainMode = '2d' | '3d';
let mode: TerrainMode = '3d';
const listeners = new Set<() => void>();
/** Local presentation preference only; air data/time remain in VisualState. */
export const terrainViewStore = {
  getSnapshot: () => mode,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  setMode(next: TerrainMode) { if (mode === next) return; mode = next; listeners.forEach(listener => listener()); },
};
export const useTerrainMode = () => useSyncExternalStore(terrainViewStore.subscribe, terrainViewStore.getSnapshot, terrainViewStore.getSnapshot);
