import type { AnyComponent, LazyComponent } from '$app/registry';

interface Entry {
  component: AnyComponent | null;
  error: Error | null;
}

class LazyComponents {
  #entries = $state<Record<string, Entry>>({});
  #started = new Map<string, Promise<void>>();

  get(key: string): Entry {
    return this.#entries[key] ?? { component: null, error: null };
  }

  ensure(key: string, loader: LazyComponent): Promise<void> {
    const started = this.#started.get(key);
    if (started) return started;
    const load = loader().then(
      (m) => {
        this.#entries[key] = { component: m.default, error: null };
      },
      (err: unknown) => {
        this.#started.delete(key);
        this.#entries[key] = { component: null, error: err instanceof Error ? err : new Error(String(err)) };
      },
    );
    this.#started.set(key, load);
    return load;
  }

  reset(key: string): void {
    this.#started.delete(key);
    delete this.#entries[key];
  }
}

export const lazyComponents = new LazyComponents();
