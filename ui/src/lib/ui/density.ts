import { MediaQuery } from 'svelte/reactivity';

export const COMPACT = '(max-height: 699px), (max-width: 1099px)';

export const compact: { readonly current: boolean } =
  typeof matchMedia === 'function' ? new MediaQuery(COMPACT) : { current: false };
