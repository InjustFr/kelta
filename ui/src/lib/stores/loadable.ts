import type { KeltaError } from '$lib/gen';
import { toIpcError } from '$lib/ipc/transport';

export interface Loadable<T> {
  data: T | null;
  loading: boolean;
  error: KeltaError | null;
  stale: boolean;
  fetchedAt: number | null;
  invalidated: boolean;
}

export function idle<T>(): Loadable<T> {
  return { data: null, loading: false, error: null, stale: false, fetchedAt: null, invalidated: false };
}

export function toKeltaError(err: unknown, command = 'ui'): KeltaError {
  return toIpcError(command, err).toKeltaError();
}

export function capDetails<T>(map: Record<string, Loadable<T>>, max = 200): Record<string, Loadable<T>> {
  const keys = Object.keys(map);
  if (keys.length <= max) return map;
  const age = (k: string): number => map[k]?.fetchedAt ?? Infinity;
  const keep = new Set(keys.sort((a, b) => age(b) - age(a)).slice(0, max));
  return Object.fromEntries(Object.entries(map).filter(([k]) => keep.has(k)));
}

export async function settle<T>(
  prev: Loadable<T>,
  fetch: () => Promise<T>,
  opts: { stale?: (data: T) => boolean } = {},
): Promise<Loadable<T>> {
  try {
    const data = await fetch();
    return {
      data,
      loading: false,
      error: null,
      stale: opts.stale ? opts.stale(data) : false,
      fetchedAt: Date.now(),
      invalidated: false,
    };
  } catch (err) {
    return {
      ...prev,
      loading: false,
      error: toKeltaError(err),
      stale: prev.data !== null,
      invalidated: false,
    };
  }
}
