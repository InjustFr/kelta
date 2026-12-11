export type FrameTask = () => void;

export interface FrameDriver {
  request(callback: () => void): unknown;
  cancel(handle: unknown): void;
}

export const FRAME_FALLBACK_MS = 250;

/** rAF raced by a timeout: a frame armed in a page that then hides or is occluded never fires, and acks must not starve. */
export const browserDriver: FrameDriver = {
  request(callback) {
    if (typeof requestAnimationFrame !== 'function' || (typeof document !== 'undefined' && document.hidden)) {
      return { timeout: setTimeout(callback, 16) };
    }
    const handle: { raf?: number; timeout?: ReturnType<typeof setTimeout> } = {};
    const run = (): void => {
      browserDriver.cancel(handle);
      callback();
    };
    handle.raf = requestAnimationFrame(run);
    handle.timeout = setTimeout(run, FRAME_FALLBACK_MS);
    return handle;
  },
  cancel(handle) {
    const h = handle as { raf?: number; timeout?: ReturnType<typeof setTimeout> };
    if (h.raf !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(h.raf);
    if (h.timeout !== undefined) clearTimeout(h.timeout);
  },
};

export class FrameScheduler {
  #driver: FrameDriver;
  #tasks = new Map<unknown, FrameTask>();
  #handle: unknown = null;
  frames = 0;

  constructor(driver: FrameDriver = browserDriver) {
    this.#driver = driver;
  }

  schedule(key: unknown, task: FrameTask): void {
    this.#tasks.set(key, task);
    if (this.#handle === null) this.#handle = this.#driver.request(() => this.#run());
  }

  cancel(key: unknown): void {
    this.#tasks.delete(key);
    if (this.#tasks.size === 0 && this.#handle !== null) {
      this.#driver.cancel(this.#handle);
      this.#handle = null;
    }
  }

  get pending(): number {
    return this.#tasks.size;
  }

  get armed(): boolean {
    return this.#handle !== null;
  }

  flush(): void {
    if (this.#handle !== null) {
      this.#driver.cancel(this.#handle);
      this.#handle = null;
    }
    this.#run();
  }

  #run(): void {
    this.#handle = null;
    this.frames += 1;
    const batch = [...this.#tasks.values()];
    this.#tasks.clear();
    for (const task of batch) {
      try {
        task();
      } catch (err) {
        console.error('[kelta] frame task failed', err);
      }
    }
  }
}

export const frames = new FrameScheduler();

export function measureFps(durationMs: number, onFrame?: (index: number) => void): Promise<number> {
  return new Promise((resolve) => {
    let count = 0;
    let start = 0;
    const step = (now: number): void => {
      if (start === 0) start = now;
      count += 1;
      onFrame?.(count);
      if (now - start >= durationMs) {
        resolve((count * 1000) / Math.max(1, now - start));
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
