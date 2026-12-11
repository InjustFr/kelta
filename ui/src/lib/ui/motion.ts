// Motion that explains (#398, DESIGN §8): the Svelte side of the motion tokens. CSS keyframes read
// `--k-shift` from <html data-motion>; Svelte transitions (Web Animations, which the
// CSS reduced-motion rules do not reach) ask `motion()` here instead.

import { flip, type AnimationConfig } from 'svelte/animate';
import { cubicOut, expoOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';

import type { Animations } from '$lib/gen';

export type Motion = 'on' | 'reduced' | 'off';

/** ms. fast/base mirror --k-duration-fast/--k-duration, cubicOut is --k-ease; the rest are DESIGN §8's motions. */
export const DURATION = {
  fast: 90,
  base: 150,
  move: 160,
  draw: 420,
  tick: 120,
  amber: 160,
  pulse: 900,
  panel: 220,
  open: 260,
  close: 200,
} as const;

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
/** `--k-ease` (tokens.css) for Web Animations, which take no CSS variable. */
const EASE = 'cubic-bezier(0.215, 0.61, 0.355, 1)';
const DRAW = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

export function advance(
  { trail, mark, ahead }: { trail: Element; mark: Element; ahead?: Element | null },
  { start, from, to, end }: { start: number; from: number; to: number; end: number },
): void {
  if (motion() !== 'on') return;
  const draw = { duration: DURATION.draw, easing: DRAW };
  trail.animate([{ transform: `scaleX(${(from - start) / (to - start)})` }, { transform: 'none' }], draw);
  ahead?.animate([{ transform: `scaleX(${(end - from) / (end - to)})` }, { transform: 'none' }], draw);
  mark.animate([{ transform: `translateX(${from - to}px)` }, { transform: 'none' }], draw);
  mark.animate([{ translate: '0 0' }, { translate: '0 -4px' }, { translate: '0 0' }], {
    duration: DURATION.tick,
    delay: DURATION.draw,
    easing: EASE,
  });
}

export const amber = (_node?: Element): TransitionConfig =>
  motion() === 'on' ? { duration: DURATION.amber, css: (t) => `opacity: ${t}` } : still;

export const pulse = (_node?: Element): TransitionConfig =>
  motion() === 'on'
    ? {
        delay: DURATION.amber,
        duration: DURATION.pulse,
        easing: cubicOut,
        css: (t) => `opacity: ${0.7 * (1 - t)}; scale: ${1 + 1.4 * t}`,
      }
    : still;

export function ping(node: Element | null | undefined): void {
  if (node && motion() === 'on')
    node.animate(
      [
        { opacity: 0.7, scale: '1' },
        { opacity: 0, scale: '2.4' },
      ],
      {
        delay: DURATION.amber,
        duration: DURATION.pulse,
        easing: EASE,
      },
    );
}

export const reveal = (_node?: Element): TransitionConfig =>
  motion() === 'on'
    ? { duration: DURATION.panel, easing: expoOut, css: (t) => `clip-path: inset(0 0 ${100 - 100 * t}% 0)` }
    : still;

type Styled = HTMLElement | SVGElement;

let latest: ViewTransition | undefined;

export function morph(
  from: Styled | null | undefined,
  update: () => Promise<unknown>,
  to: string,
  duration: number,
  before?: () => Promise<unknown>,
): void {
  const page = from?.closest<HTMLElement>('[data-testid="global-host"]');
  if (!from || !page || motion() !== 'on' || !('startViewTransition' in document)) {
    void update();
    return;
  }
  const root = document.documentElement;
  let landed: Styled | null = null;
  from.style.setProperty('view-transition-name', 'k-morph');
  page.style.setProperty('view-transition-name', 'k-page');
  root.style.setProperty('--k-morph', `${duration}ms`);
  const vt = document.startViewTransition(async () => {
    from.style.removeProperty('view-transition-name');
    await before?.();
    await update();
    landed = page.querySelector<Styled>(to);
    landed?.style.setProperty('view-transition-name', 'k-morph');
  });
  latest = vt;
  vt.ready.catch(() => {});
  const clear = () => {
    if (latest !== vt) return;
    landed?.style.removeProperty('view-transition-name');
    page.style.removeProperty('view-transition-name');
    root.style.removeProperty('--k-morph');
  };
  void vt.finished.then(clear, clear);
}
