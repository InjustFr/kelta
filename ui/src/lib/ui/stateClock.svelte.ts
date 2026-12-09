import { SvelteMap } from 'svelte/reactivity';

import type { RunState } from '$lib/state';

type Entry = readonly [id: string, state: RunState | null, first?: number];

/**
 * When this window saw each id enter its state, and a `now` that follows the clock. Call during component init.
 * First sight takes the row's own time (SessionInfo.status_at_ms, a run's end or start), later changes count from when this window saw them.
 * `first` is the time of first sight (default: now). `idleMs` re-arms `now` while only non-working rows exist; without it nothing runs then.
 */
export function stateClock(
  source: () => Iterable<Entry>,
  onChange?: (id: string, state: RunState | null) => void,
  idleMs?: number,
) {
  const since = new SvelteMap<string, { state: RunState | null; at: number }>();
  let now = $state(Date.now());
  const entries = $derived([...source()]);

  $effect(() => {
    for (const [id, state, first] of entries) {
      const was = since.get(id);
      if (was?.state === state) continue;
      const at = !was && first !== undefined ? first : Date.now();
      if (at > now) now = at; // a row that just changed state never reads a stale `now`
      since.set(id, { state, at });
      if (was) onChange?.(id, state);
    }
  });

  // Re-armed one-shot (no intervals, ARCHITECTURE §13): nothing runs at idle.
  $effect(() => {
    void now;
    const live = entries.some(([, s]) => s === 'working' || s === 'needs');
    if (!live && !(idleMs && entries.length > 0)) return;
    const timer = setTimeout(() => (now = Date.now()), live ? 30_000 : idleMs);
    return () => clearTimeout(timer);
  });

  return {
    since,
    get now() {
      return now;
    },
  };
}
