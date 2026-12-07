// Motion that explains (#398, DESIGN §8): the Svelte side of the motion tokens. CSS keyframes read
// `--k-shift` / `--k-pulses` from <html data-motion>; Svelte transitions (Web Animations, which the
// CSS reduced-motion rules do not reach) ask `motion()` here instead.

import { flip, type AnimationConfig } from 'svelte/animate';
import { cubicOut } from 'svelte/easing';
import { crossfade, type TransitionConfig } from 'svelte/transition';

import type { Animations } from '$lib/gen';

export type Motion = 'on' | 'reduced' | 'off';

/** Mirrors --k-duration-fast / --k-duration / --k-dur-move (ms); cubicOut is --k-ease. */
export const DURATION = { fast: 90, base: 150, move: 160 } as const;

let chosen: Motion = 'on';

/** `app.animations`: auto is on, reduced in safe graphics mode (a slow or broken GPU path). */
export function resolveMotion(setting: Animations | null | undefined, safeGraphics: boolean): Motion {
  if (setting === 'on' || setting === 'reduced' || setting === 'off') return setting;
  return safeGraphics ? 'reduced' : 'on';
}

/** Applies the level to <html data-motion> (the CSS side) and to the transitions below. */
export function setMotion(level: Motion): void {
  chosen = level;
  if (typeof document !== 'undefined') document.documentElement.dataset.motion = level;
}

/** The level now: the OS "reduce motion" preference, or a DOM without Web Animations (jsdom), is off. */
export function motion(): Motion {
  if (typeof matchMedia !== 'function' || typeof Element === 'undefined' || !('animate' in Element.prototype))
    return 'off';
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : chosen;
}

/**
 * In/out transition of floating surfaces, toasts and rows: fades, and moves by `x`/`y` px unless reduced.
 * `translate`, not `transform`, so it composes with a surface's own centring transform.
 */
export function fadeMove(
  _node: Element,
  { x = 0, y = 0 }: { x?: number; y?: number } = {},
): TransitionConfig {
  const m = motion();
  if (m === 'off') return { duration: 0 };
  const k = m === 'on' ? 1 : 0;
  return {
    duration: DURATION.fast,
    easing: cubicOut,
    css: (t, u) => `opacity: ${t}; translate: ${u * x * k}px ${u * y * k}px`,
  };
}

/** FLIP for keyed lists (`animate:glide`): a row that moves slides to its new place; never when reduced. */
export function glide(
  node: Element,
  rects: { from: DOMRect; to: DOMRect },
  { duration = DURATION.base }: { duration?: number } = {},
): AnimationConfig {
  if (motion() !== 'on') return { duration: 0 };
  return flip(node, rects, { duration, easing: cubicOut });
}

const still: TransitionConfig = { duration: 0 };
// No counterpart (first load, a new run, another workflow): the card just shows or goes.
const [sendPair, receivePair] = crossfade({
  duration: DURATION.move,
  easing: cubicOut,
  fallback: () => still,
});

/** A Workflows card leaving its column (`out:moveOut={{ key }}`, #627): it travels to its new column; still when off. Reduced still registers it, so `moveIn` can tell a move from a new card. */
export function moveOut(node: Element, params: { key: string }): TransitionConfig | (() => TransitionConfig) {
  const m = motion();
  if (m === 'off') return still;
  const paired = sendPair(node, params);
  return m === 'on' ? paired : () => (paired(), still);
}

/** The same card arriving in its new column: moves from its old place in 160ms; when reduced, fades in where it lands (90ms, opacity only). */
export function moveIn(node: Element, params: { key: string }): TransitionConfig | (() => TransitionConfig) {
  const m = motion();
  if (m === 'off') return still;
  const paired = receivePair(node, params);
  if (m === 'on') return paired;
  return () =>
    paired().duration
      ? { duration: DURATION.fast, easing: cubicOut, css: (t: number) => `opacity: ${t}` }
      : still;
}
