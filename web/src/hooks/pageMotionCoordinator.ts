/** A single transition clock for the whole workspace, including interrupted clicks. */
export const PAGE_MOTION = {
  exitDuration: 110,
  enterDuration: 340,
  easing: 'cubic-bezier(.22,1,.36,1)',
} as const;

type MotionPhase = 'idle' | 'exiting' | 'awaiting-layout' | 'entering';
export type MotionFrame = { opacity: string | number; transform: string };
export type PageAnimation = Pick<Animation, 'finished' | 'cancel'>;

export interface PageMotionEnvironment<Page extends string> {
  animate: (frames: MotionFrame[], options: KeyframeAnimationOptions) => PageAnimation | null;
  readFrame: () => MotionFrame;
  onRequested: (page: Page) => void;
  onCommit: (page: Page) => void;
  onNavigating: (navigating: boolean) => void;
  scrollTop: () => void;
}

/**
 * `didCommit` must be called after React commits the selected pane to the DOM.
 * The finished exit remains filled until that commit, then the entering
 * animation replaces it in the same layout effect. No timers or rAF are used.
 */
export class PageMotionCoordinator<Page extends string> {
  private displayed: Page;
  private requested: Page;
  private phase: MotionPhase = 'idle';
  private animation: PageAnimation | null = null;
  private animationToken = 0;
  private mounted = false;
  private reduced: boolean;

  constructor(initialPage: Page, reduced: boolean, private readonly environment: PageMotionEnvironment<Page>) {
    this.displayed = initialPage;
    this.requested = initialPage;
    this.reduced = reduced;
  }

  activate() {
    this.mounted = true;
  }

  dispose() {
    this.mounted = false;
    this.stopAnimation();
    this.phase = 'idle';
    this.requested = this.displayed;
  }

  go = (page: Page) => {
    if (!this.mounted) return;
    if (page === this.requested) return;
    this.requested = page;
    this.environment.onRequested(page);

    if (this.reduced) {
      this.commitImmediately();
      return;
    }

    // Returning to the visible pane cancels the pending destination. Recover
    // from its current opacity/position without moving the scroll position.
    if (page === this.displayed) {
      if (this.phase === 'exiting') this.startEnter(true);
      return;
    }

    this.environment.onNavigating(true);
    // During the 110 ms exit, only the latest destination is kept. While
    // React is committing, wait for didCommit instead of animating stale DOM.
    if (this.phase === 'exiting' || this.phase === 'awaiting-layout') return;
    this.startExit();
  };

  setReduced(reduced: boolean) {
    if (!this.mounted || this.reduced === reduced) return;
    this.reduced = reduced;
    if (reduced) this.commitImmediately();
  }

  didCommit(page: Page) {
    if (!this.mounted || this.phase !== 'awaiting-layout' || page !== this.displayed) return;
    if (this.reduced) {
      this.settle();
    } else if (this.requested !== this.displayed) {
      // Keep the finished exit invisible while replacing a superseded React
      // commit. The intermediate pane never flashes or starts another exit.
      this.commitRequested();
    } else {
      this.startEnter();
    }
  }

  private stopAnimation() {
    // Invalidate before cancel: Animation.finished rejects asynchronously.
    ++this.animationToken;
    const previous = this.animation;
    this.animation = null;
    previous?.cancel();
  }

  private settle() {
    this.stopAnimation();
    this.phase = 'idle';
    if (this.mounted) this.environment.onNavigating(false);
  }

  private commitImmediately() {
    this.stopAnimation();
    this.phase = 'idle';
    if (this.requested !== this.displayed) {
      this.displayed = this.requested;
      this.environment.onCommit(this.displayed);
      this.environment.scrollTop();
    }
    this.environment.onNavigating(false);
  }

  private commitRequested() {
    if (!this.mounted) return;
    if (this.requested === this.displayed) {
      this.startEnter(true);
      return;
    }
    this.phase = 'awaiting-layout';
    this.displayed = this.requested;
    this.environment.onCommit(this.displayed);
    this.environment.scrollTop();
  }

  private startExit() {
    const interrupted = this.phase === 'entering';
    const from = interrupted ? this.environment.readFrame() : { opacity: 1, transform: 'translateY(0px)' };
    this.stopAnimation();
    this.phase = 'exiting';
    this.runAnimation([from, { opacity: 0, transform: 'translateY(-6px)' }], PAGE_MOTION.exitDuration, () => this.commitRequested());
  }

  private startEnter(recover = false) {
    const from = recover ? this.environment.readFrame() : { opacity: 0, transform: 'translateY(10px)' };
    this.stopAnimation();
    this.phase = 'entering';
    if (this.reduced) {
      this.settle();
      return;
    }
    this.runAnimation([from, { opacity: 1, transform: 'translateY(0px)' }], PAGE_MOTION.enterDuration, () => this.settle());
  }

  private runAnimation(frames: MotionFrame[], duration: number, onFinish: () => void) {
    const token = this.animationToken;
    let animation: PageAnimation | null = null;
    try {
      animation = this.environment.animate(frames, { duration, easing: PAGE_MOTION.easing, fill: 'both' });
    } catch {
      // Animation is cosmetic. Unsupported/restricted WAAPI must not prevent
      // navigation, or leave the application permanently transparent.
    }
    if (!animation) {
      onFinish();
      return;
    }
    this.animation = animation;
    const complete = () => {
      if (this.mounted && token === this.animationToken) onFinish();
    };
    // Cancellation is expected for rapid clicks and unmount. Handling both
    // paths here prevents rejected `finished` promises from escaping.
    void animation.finished.then(complete, complete);
  }
}
