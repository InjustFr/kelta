import { MediaQuery } from 'svelte/reactivity';

export const COMPACT_WIDTH = '(max-width: 1099px)';
export const COMPACT_HEIGHT = '(max-height: 699px)';
export const COMPACT = `${COMPACT_HEIGHT}, ${COMPACT_WIDTH}`;

const query = (q: string): { readonly current: boolean } =>
  typeof matchMedia === 'function' ? new MediaQuery(q) : { current: false };

export const compact = query(COMPACT);
export const narrow = query(COMPACT_WIDTH);
