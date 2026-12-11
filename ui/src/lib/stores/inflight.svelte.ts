import { SvelteMap } from 'svelte/reactivity';

const running = new SvelteMap<string, number>();

export const inflight = {
  has: (key: string): boolean => running.has(key),

  async track<T>(key: string, action: () => T | Promise<T>): Promise<T> {
    running.set(key, (running.get(key) ?? 0) + 1);
    try {
      return await action();
    } finally {
      const n = (running.get(key) ?? 1) - 1;
      if (n > 0) running.set(key, n);
      else running.delete(key);
    }
  },
};
