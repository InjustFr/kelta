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
/** `--k-ease` (tokens.css) for Web Animations, which take no CSS variable. */
const EASE = 'cubic-bezier(0.215, 0.61, 0.355, 1)';

type Move = (node: Element, params: { key: string }) => TransitionConfig | (() => TransitionConfig);

/**
 * A Workflows card changing column (#627, #638): `const { moveOut, moveIn } = movePair()` once per board, so two panes never pair
 * each other's cards, then `out:moveOut={{ key }}` / `in:moveIn={{ key }}`. On: a copy flies from the old place to the new one over
 * the board, since the lanes clip their own cards. Reduced: the card fades in where it lands (90ms, opacity only). Off, or no
 * counterpart (first load, a new run, another workflow): it just shows or goes.
 */
export function movePair(): { moveOut: Move; moveIn: Move; dispose: () => void } {
  const [send, receive] = crossfade({ duration: DURATION.move, easing: cubicOut, fallback: () => still });
  // Where each leaving card was, read before Svelte removes it; its arriving counterpart takes it.
  const from = new Map<string, DOMRect>();
  // The flights in the air: `dispose` lands them when the pane goes mid-move.
  const flights = new Set<() => void>();
  return {
    dispose: () => [...flights].forEach((end) => end()),
    moveOut(node, params) {
      const m = motion();
      if (m === 'off') return still;
      // Reduced still registers it, so `moveIn` can tell a move from a new card.
      const paired = send(node, params);
      if (m === 'on') from.set(params.key, node.getBoundingClientRect());
      return () => {
        if (!paired().duration) from.delete(params.key);
        return still;
      };
    },
    moveIn(node, params) {
      const m = motion();
      if (m === 'off') return still;
      const paired = receive(node, params);
      if (m === 'reduced')
        return () =>
          paired().duration
            ? { duration: DURATION.fast, easing: cubicOut, css: (t: number) => `opacity: ${t}` }
            : still;
      return () => {
        const rect = from.get(params.key);
        from.delete(params.key);
        // paired() first: it also clears crossfade's own maps.
        if (paired().duration && rect) travel(rect, node as HTMLElement, flights);
        return still;
      };
    },
  };
}

/**
 * The flight (#638): a copy of the arriving card, in a layer clipped to the `[data-flight-bounds]` ancestor (the board; the viewport
 * if none), from `rect` to where the card landed; the card shows when the copy lands.
 */
function travel(rect: DOMRect, card: HTMLElement, flights: Set<() => void>): void {
  const at = card.getBoundingClientRect();
  const box =
    card.closest('[data-flight-bounds]')?.getBoundingClientRect() ??
    new DOMRect(0, 0, innerWidth, innerHeight);
  const ghost = card.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('data-run');
  ghost.removeAttribute('aria-current');
  ghost.classList.remove('selected');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.dataset.travel = '';
  Object.assign(ghost.style, {
    position: 'absolute',
    left: `${at.left - box.left}px`,
    top: `${at.top - box.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
    margin: '0',
  });
  const layer = document.createElement('div');
  layer.inert = true;
  Object.assign(layer.style, {
    position: 'fixed',
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    overflow: 'hidden',
    zIndex: 'var(--k-z-drawer)',
    pointerEvents: 'none',
  });
  layer.append(ghost);
  // Clone first: the copy must not inherit the hidden card's opacity.
  card.style.opacity = '0';
  document.body.append(layer);
  const end = () => {
    flights.delete(end);
    layer.remove();
    card.style.opacity = '';
  };
  flights.add(end);
  const a = ghost.animate(
    [{ transform: `translate(${rect.left - at.left}px, ${rect.top - at.top}px)` }, { transform: 'none' }],
    { duration: DURATION.move, easing: EASE },
  );
  a.onfinish = a.oncancel = end;
}
