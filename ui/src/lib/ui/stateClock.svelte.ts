import { SvelteMap } from 'svelte/reactivity';

import type { RunState } from '$lib/state';

type Entry = readonly [id: string, state: RunState | null, first?: number];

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
      if (at > now) now = at;
      since.set(id, { state, at });
      if (was) onChange?.(id, state);
    }
  });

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
