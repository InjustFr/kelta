// Home's place outlives the view: GlobalHost remounts HomePane on every visit.
import { SvelteSet } from 'svelte/reactivity';

import type { Bucket } from './lanes';

export const home = $state<{ filter: Bucket | null; selId: string | null; lastIdx: number }>({
  filter: null,
  selId: null,
  lastIdx: 0,
});

export const expanded = new SvelteSet<string>();
