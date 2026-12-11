import type { SessionId } from '$lib/gen';

import type { TerminalConfig } from './config';
import type { TerminalViewDeps } from './view';

export { DEFAULT_CONFIG, configFromSettings, type TerminalConfig } from './config';
export { decodeFrame, AckBatcher, FrameHandler } from './frames';
export { frames, FrameScheduler } from './raf';
export type { TerminalViewDeps, TerminalView, ViewState, ViewRequest } from './view';

export interface TerminalViewPoolOptions {
  capacity: number;
  createView?: (sessionId: SessionId) => PoolView | Promise<PoolView>;
}

export interface PoolView {
  readonly id: SessionId;
  mount(container: HTMLElement): void;
  unmount(): void;
  attach(): Promise<void>;
  focus(): void;
  applyConfig?(config: TerminalConfig): void;
  dispose(): void;
}

export const MIN_CAPACITY = 1;
export const MAX_CAPACITY = 12;

export function clampCapacity(n: number): number {
  if (!Number.isFinite(n)) return 4;
  return Math.min(MAX_CAPACITY, Math.max(MIN_CAPACITY, Math.round(n)));
}

export class TerminalViewPool {
  capacity: number;

  #createView: (sessionId: SessionId) => PoolView | Promise<PoolView>;
  #views = new Map<SessionId, PoolView>();
  #creating = new Map<SessionId, Promise<PoolView>>();
  #visible = new Set<SessionId>();
  #hidden: SessionId[] = [];
  #protected = new Set<SessionId>();
  #evictQueued = false;
  #deps: TerminalViewDeps | null = null;
  onEvict: (sessionId: SessionId) => void = () => {};

  constructor(options: TerminalViewPoolOptions) {
    this.capacity = clampCapacity(options.capacity);
    this.#createView = options.createView ?? ((id) => this.#createXtermView(id));
  }

  configure(deps: TerminalViewDeps): void {
    this.#deps = deps;
  }

  async #createXtermView(sessionId: SessionId): Promise<PoolView> {
    const deps = this.#deps;
    if (!deps) throw new Error('TerminalViewPool.configure() was not called');
    const { TerminalView } = await import('./view');
    return new TerminalView(sessionId, deps);
  }

  async show(sessionId: SessionId, container: HTMLElement): Promise<void> {
    this.#visible.add(sessionId);
    this.#protected.delete(sessionId);
    this.#hidden = this.#hidden.filter((id) => id !== sessionId);

    let view = this.#views.get(sessionId);
    if (!view) {
      let pending = this.#creating.get(sessionId);
      if (!pending) {
        pending = Promise.resolve(this.#createView(sessionId));
        this.#creating.set(sessionId, pending);
      }
      try {
        view = await pending;
      } finally {
        this.#creating.delete(sessionId);
      }
      const existing = this.#views.get(sessionId);
      if (existing && existing !== view) {
        view.dispose();
        view = existing;
      } else {
        this.#views.set(sessionId, view);
      }
      if (!this.#visible.has(sessionId)) {
        if (!this.#hidden.includes(sessionId)) {
          this.#views.delete(sessionId);
          view.dispose();
        }
        return;
      }
    }
    view.mount(container);
    await view.attach();
  }

  hide(sessionId: SessionId): void {
    if (!this.#visible.delete(sessionId)) return;
    const view = this.#views.get(sessionId);
    view?.unmount();
    this.#pushHidden(sessionId);
  }

  release(sessionId: SessionId): void {
    this.#visible.delete(sessionId);
    this.#protected.delete(sessionId);
    this.#hidden = this.#hidden.filter((id) => id !== sessionId);
    const view = this.#views.get(sessionId);
    this.#views.delete(sessionId);
    view?.dispose();
  }

  focus(sessionId: SessionId): void {
    this.#views.get(sessionId)?.focus();
  }

  applyConfig(config: TerminalConfig): void {
    for (const view of this.#views.values()) view.applyConfig?.(config);
  }

  setCapacity(capacity: number): void {
    this.capacity = clampCapacity(capacity);
    this.#queueEvict();
  }

  protect(sessionIds: Iterable<SessionId>): void {
    this.#protected = new Set(sessionIds);
  }

  touch(sessionIds: Iterable<SessionId>): void {
    const touched = [...sessionIds].filter((id) => this.#hidden.includes(id));
    if (touched.length === 0) return;
    this.#hidden = [...this.#hidden.filter((id) => !touched.includes(id)), ...touched];
  }

  get<V extends PoolView = PoolView>(sessionId: SessionId): V | null {
    return (this.#views.get(sessionId) as V | undefined) ?? null;
  }

  has(sessionId: SessionId): boolean {
    return this.#views.has(sessionId);
  }

  get liveCount(): number {
    return this.#views.size;
  }

  get visibleCount(): number {
    return this.#visible.size;
  }

  get hiddenOrder(): readonly SessionId[] {
    return this.#hidden;
  }

  evictNow(): void {
    this.#evictQueued = false;
    while (this.#hidden.length > this.capacity) {
      const victim = this.#hidden.find((id) => !this.#protected.has(id));
      if (victim === undefined) break;
      this.#hidden = this.#hidden.filter((id) => id !== victim);
      const view = this.#views.get(victim);
      this.#views.delete(victim);
      view?.dispose();
      this.onEvict(victim);
    }
  }

  #pushHidden(sessionId: SessionId): void {
    this.#hidden = [...this.#hidden.filter((id) => id !== sessionId), sessionId];
    this.#queueEvict();
  }

  #queueEvict(): void {
    if (this.#evictQueued) return;
    this.#evictQueued = true;
    queueMicrotask(() => {
      if (this.#evictQueued) this.evictNow();
    });
  }
}

export const terminalPool = new TerminalViewPool({ capacity: 4 });
