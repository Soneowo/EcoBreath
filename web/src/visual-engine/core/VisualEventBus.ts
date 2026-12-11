import type { VisualMode, VisualPage } from '../types/visual.types';

export interface VisualEvents {
  'select-station': { stationId: string };
  'time-change': { hour: number };
  'mode-change': { mode: VisualMode };
  'scene-change': { page: VisualPage };
  'enter-microscope': { stationId: string };
  'fork-future': { hour: number; stationId: string };
  'select-future': { futureId: string };
  'request-sensor': { count: 1 | 3 | 5 };
}

/** Semantic events only. Frames/state remain in the shared store and adapter. */
export class VisualEventBus<Events extends object = VisualEvents> {
  private readonly handlers = new Map<keyof Events, Set<(payload: never) => void>>();
  private disposed = false;

  on<Key extends keyof Events>(event: Key, handler: (payload: Events[Key]) => void): () => void {
    if (this.disposed) return () => {};
    let listeners = this.handlers.get(event);
    if (!listeners) { listeners = new Set(); this.handlers.set(event, listeners); }
    const callback = handler as (payload: never) => void;
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
      if (!listeners.size) this.handlers.delete(event);
    };
  }

  emit<Key extends keyof Events>(event: Key, payload: Events[Key]) {
    if (this.disposed) return;
    for (const handler of [...(this.handlers.get(event) ?? [])]) handler(payload as never);
  }

  listenerCount(event?: keyof Events) {
    return event === undefined ? [...this.handlers.values()].reduce((total, listeners) => total + listeners.size, 0) : this.handlers.get(event)?.size ?? 0;
  }

  dispose() { this.disposed = true; this.handlers.clear(); }
}

export default VisualEventBus;
