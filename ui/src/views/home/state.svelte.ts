import { SvelteSet } from 'svelte/reactivity';

import type { Bucket } from './lanes';

export const home = $state<{
  filter: Bucket | null;
  selId: string | null;
  lastIdx: number;
  started: { id: string; open: boolean } | null;
}>({
  filter: null,
  selId: null,
  lastIdx: 0,
  started: null,
});

export const expanded = new SvelteSet<string>();
