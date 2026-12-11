import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AnimationController, type AnimationEnvironment, type AnimationTelemetry } from './AnimationController';
import { SceneManager, type ManagedEngineScene } from './SceneManager';
import { ReducedMotionManager, type ReducedMotionSource } from './ReducedMotionManager';
import { VisualEventBus, type VisualEvents } from './VisualEventBus';
import { visualStore } from './VisualState';
import type { PerformanceBudget, VisualFrame, VisualState } from '../types/visual.types';

export interface VisualRuntimeEvents extends VisualEvents {
  frame: { frame: VisualFrame; state: VisualState };
  'runtime-error': { message: string };
}

export interface RuntimeMetrics extends AnimationTelemetry {
  budget: PerformanceBudget;
  sampledAt: string;
  page: VisualState['page'];
  mode: VisualState['visualMode'];
  selectedTime: number;
  reducedPreference: { system: boolean; userOverride: boolean | null; reduced: boolean };
}

export interface RuntimeSampleReport {
  schema: 'ecobreath-breathviz-runtime-samples-1.0';
  generatedAt: string;
  sampleLimit: number;
  metrics: RuntimeMetrics;
  samples: RuntimeMetrics[];
  boundary: string;
}

export interface VisualRuntime {
  animation: AnimationController;
  scenes: SceneManager;
  eventBus: VisualEventBus<VisualRuntimeEvents>;
  reducedMotion: ReducedMotionManager;
  setReducedOverride(value: boolean | null): void;
  getMetrics(): RuntimeMetrics;
  getMetricsSnapshot(): RuntimeMetrics;
  subscribeMetrics(listener: () => void): () => void;
  getSampleReport(): RuntimeSampleReport;
  dispose(): void;
}

export interface RuntimeStore {
  getSnapshot(): VisualState;
  getFrame(): VisualFrame;
  subscribe(listener: () => void): () => void;
  patch(patch: Partial<VisualState>): void;
  setTime(hour: number): void;
  setStation(stationId: string): void;
}

export interface VisualRuntimeOptions {
  store?: RuntimeStore;
  animationEnvironment?: AnimationEnvironment;
  reducedMotionSource?: ReducedMotionSource;
  /** Tests can disable the one-second telemetry sampler; this is not a render loop. */
  sampleMetrics?: boolean;
}

/** Resources are created in the provider effect, so StrictMode creates a fresh runtime after cleanup. */
export function createVisualRuntime(options: VisualRuntimeOptions = {}): VisualRuntime {
  const store = options.store ?? visualStore;
  const eventBus = new VisualEventBus<VisualRuntimeEvents>();
  const reducedMotion = new ReducedMotionManager(options.reducedMotionSource);
  const subscribers = new Set<() => void>();
  const samples: RuntimeMetrics[] = [];
  const sampleLimit = 600;
  let disposed = false;
  let publish = () => {};
  const animation = new AnimationController({
    environment: options.animationEnvironment,
    onTelemetry: () => publish(),
    onError: error => eventBus.emit('runtime-error', { message: error instanceof Error ? error.message : 'Visual scene render failed.' }),
  });
  const scenes = new SceneManager(animation);
  const getMetrics = (): RuntimeMetrics => {
    const state = store.getSnapshot();
    return {
      ...animation.getTelemetry(), budget: animation.getBudget(), sampledAt: new Date().toISOString(),
      page: state.page, mode: state.visualMode, selectedTime: state.selectedTime,
      reducedPreference: reducedMotion.getState(),
    };
  };
  let snapshot = getMetrics();
  publish = () => {
    if (disposed) return;
    snapshot = getMetrics();
    // Bounded diagnostic samples contain timings and selection labels, never a second data payload.
    samples.push(snapshot);
    if (samples.length > sampleLimit) samples.shift();
    for (const subscriber of [...subscribers]) subscriber();
  };
  const update = () => {
    if (disposed) return;
    const state = store.getSnapshot();
    animation.setPaused(state.animationPaused);
    animation.setReduced(state.reducedMotion);
    const frame = store.getFrame();
    scenes.setFrame(frame, state);
    eventBus.emit('frame', { frame, state });
    publish();
  };
  const unsubscribeStore = store.subscribe(update);
  const unsubscribeMotion = reducedMotion.subscribe(reduced => store.patch({ reducedMotion: reduced }));
  const unsubscribeEvents = [
    eventBus.on('select-station', event => store.setStation(event.stationId)),
    eventBus.on('time-change', event => store.setTime(event.hour)),
    eventBus.on('mode-change', event => store.patch({ visualMode: event.mode })),
    eventBus.on('scene-change', event => store.patch({ page: event.page })),
  ];
  update();
  // Refresh idle/paused/hidden metrics too. Rendering is owned exclusively by AnimationController.
  const timer = options.sampleMetrics === false ? null : setInterval(publish, 1000);
  return {
    animation, scenes, eventBus, reducedMotion,
    setReducedOverride: value => {
      if (disposed) return;
      reducedMotion.setUserOverride(value);
      // An unchanged effective preference can still change the override label.
      store.patch({ reducedMotion: reducedMotion.getValue() });
      publish();
    },
    getMetrics,
    getMetricsSnapshot: () => snapshot,
    subscribeMetrics: listener => {
      if (disposed) return () => {};
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
    getSampleReport: () => ({
      schema: 'ecobreath-breathviz-runtime-samples-1.0', generatedAt: new Date().toISOString(),
      sampleLimit, metrics: getMetrics(), samples: [...samples],
      boundary: 'Application RAF cadence and synchronous scene-render CPU callback timing only. Not GPU execution time, MapLibre internal render FPS, screen presentation FPS, or a complete device benchmark.',
    }),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (timer !== null) clearInterval(timer);
      unsubscribeStore(); unsubscribeMotion();
      for (const unsubscribe of unsubscribeEvents) unsubscribe();
      scenes.dispose(); animation.dispose(); reducedMotion.dispose(); eventBus.dispose();
      subscribers.clear(); samples.length = 0;
    },
  };
}

const RuntimeContext = createContext<VisualRuntime | null>(null);

export function VisualRuntimeProvider({ children }: { children: ReactNode }) {
  const [runtime, setRuntime] = useState<VisualRuntime | null>(null);
  useEffect(() => {
    const current = createVisualRuntime();
    setRuntime(current);
    return () => current.dispose();
  }, []);
  return <RuntimeContext.Provider value={runtime}>{children}</RuntimeContext.Provider>;
}

export function useVisualRuntime() { return useContext(RuntimeContext); }

const noSubscription = () => () => {};
const noMetrics = () => null;
export function useVisualTelemetry(): RuntimeMetrics | null {
  const runtime = useVisualRuntime();
  return useSyncExternalStore(runtime?.subscribeMetrics ?? noSubscription, runtime?.getMetricsSnapshot ?? noMetrics, noMetrics);
}

/** Factory must be stable (useCallback); scene activation stays with its owning page, not the provider. */
export function useVisualScene(id: string, factory: (runtime: VisualRuntime) => ManagedEngineScene | null, active = true) {
  const runtime = useVisualRuntime();
  const registered = useRef<{ runtime: VisualRuntime; id: string } | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    if (!runtime) return;
    const scene = factory(runtime);
    if (!scene) return;
    const unregister = runtime.scenes.register(id, scene);
    registered.current = { runtime, id };
    if (activeRef.current) runtime.scenes.setScene(id);
    return () => {
      unregister();
      if (registered.current?.runtime === runtime && registered.current.id === id) registered.current = null;
    };
  }, [runtime, id, factory]);
  useEffect(() => {
    if (!runtime || registered.current?.runtime !== runtime || registered.current.id !== id) return;
    if (active) runtime.scenes.setScene(id);
    else if (runtime.scenes.getScene() === id) runtime.scenes.setScene(null);
  }, [runtime, id, active]);
  return runtime;
}

export default VisualRuntimeProvider;
