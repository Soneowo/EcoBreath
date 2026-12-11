import type { EngineScene, VisualFrame, VisualState } from '../types/visual.types';
import { AnimationController } from './AnimationController';

export interface ManagedEngineScene extends EngineScene {
  setActive?(active: boolean): void;
}

/** Retains scene resources, updates only the active scene, and shares one clock. */
export class SceneManager {
  private readonly scenes = new Map<string, { scene: ManagedEngineScene; unregister: () => void }>();
  private active: string | null = null;
  private frame: VisualFrame | null = null;
  private state: VisualState | null = null;
  private dimensions = { width: 1, height: 1, pixelRatio: 1 };
  private disposed = false;

  constructor(private readonly animation: AnimationController, private readonly ownsAnimation = false) {}

  register(name: string, scene: ManagedEngineScene): () => void {
    if (this.disposed) throw new Error('Visual scene manager has been disposed');
    if (!name || this.scenes.has(name)) throw new Error(`Visual scene already registered or invalid: ${name}`);
    const unregister = this.animation.register(name, (seconds, delta, budget) => scene.render(seconds, delta, budget));
    this.scenes.set(name, { scene, unregister });
    scene.setActive?.(false);
    let registered = true;
    return () => {
      if (!registered) return;
      registered = false;
      const record = this.scenes.get(name);
      if (!record || record.scene !== scene) return;
      if (this.active === name) this.setScene(null);
      this.scenes.delete(name); record.unregister(); record.scene.dispose();
    };
  }

  setFrame(frame: VisualFrame, state: VisualState) {
    if (this.disposed) return;
    this.frame = frame; this.state = state;
    if (this.active) this.scenes.get(this.active)?.scene.update(frame, state);
    this.animation.invalidate();
  }

  setScene(name: string | null) {
    if (this.disposed || name === this.active) return;
    const next = name === null ? null : this.scenes.get(name);
    if (name !== null && !next) throw new Error(`Visual scene is not registered: ${name}`);
    // Stop the old clock before updating or allocating the next scene.
    this.animation.setActive(null);
    if (this.active) this.scenes.get(this.active)?.scene.setActive?.(false);
    this.active = name;
    if (next) {
      if (this.frame && this.state) next.scene.update(this.frame, this.state);
      next.scene.resize(this.dimensions.width, this.dimensions.height, this.dimensions.pixelRatio);
      next.scene.setActive?.(true);
    }
    this.animation.setActive(name);
  }

  resize(width: number, height: number, pixelRatio = this.animation.getBudget().pixelRatio) {
    if (this.disposed || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    this.dimensions = { width, height, pixelRatio: Number.isFinite(pixelRatio) ? Math.max(1, Math.min(2, pixelRatio)) : 1 };
    if (this.active) this.scenes.get(this.active)?.scene.resize(width, height, this.dimensions.pixelRatio);
    this.animation.invalidate();
  }

  getScene() { return this.active; }

  dispose() {
    if (this.disposed) return;
    this.setScene(null); this.disposed = true;
    for (const record of this.scenes.values()) { record.unregister(); record.scene.dispose(); }
    this.scenes.clear(); this.frame = null; this.state = null;
    if (this.ownsAnimation) this.animation.dispose();
  }
}

export default SceneManager;
