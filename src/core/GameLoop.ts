export interface LoopCallbacks {
  onFixedUpdate: (fixedDt: number) => void;
  onRender: (frameDt: number, alpha: number) => void;
}

export class GameLoop {
  readonly fixedTimestep = 1 / 120;
  private accumulator = 0;
  private lastTime = 0;
  private rafId: number | null = null;
  private paused = false;
  private callbacks: LoopCallbacks;

  constructor(callbacks: LoopCallbacks) {
    this.callbacks = callbacks;
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.accumulator = 0;
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      const rawDt = Math.max(0, (now - this.lastTime) / 1000);
      this.lastTime = now;

      // Bounded frame delta & catch-up cap to prevent spiral of death on low FPS / tab resume
      const frameDt = Math.min(rawDt, 0.05);

      if (!this.paused) {
        this.accumulator = Math.min(this.accumulator + frameDt, this.fixedTimestep * 6);
        while (this.accumulator >= this.fixedTimestep) {
          this.callbacks.onFixedUpdate(this.fixedTimestep);
          this.accumulator -= this.fixedTimestep;
        }
      }

      const alpha = this.paused ? 1 : this.accumulator / this.fixedTimestep;
      this.callbacks.onRender(frameDt, alpha);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.accumulator = 0;
    this.lastTime = performance.now();
  }

  resetAccumulator(): void {
    this.accumulator = 0;
    this.lastTime = performance.now();
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
