import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TransitionConfig } from 'svelte/transition';

import { fadeMove, motion, movePair, resolveMotion, setMotion } from './motion';

describe('motion (#398)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setMotion('on');
  });

  it('auto is on, reduced under safe graphics; an explicit choice wins', () => {
    expect(resolveMotion('auto', false)).toBe('on');
    expect(resolveMotion(undefined, false)).toBe('on');
    expect(resolveMotion('auto', true)).toBe('reduced');
    expect(resolveMotion('on', true)).toBe('on');
    expect(resolveMotion('off', false)).toBe('off');
  });

  it('writes the level on <html> for the CSS side', () => {
    setMotion('reduced');
    expect(document.documentElement.dataset.motion).toBe('reduced');
  });

  it('the OS reduce-motion preference turns everything off', () => {
    const proto = Element.prototype as { animate?: unknown };
    const had = 'animate' in proto;
    proto.animate ??= () => {};
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
    setMotion('on');
    expect(motion()).toBe('off');
    expect(fadeMove(document.body).duration).toBe(0);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(motion()).toBe('on');
    setMotion('reduced');
    expect(fadeMove(document.body, { y: 8 }).css?.(0.5, 0.5)).toBe('opacity: 0.5; translate: 0px 0px');
    if (!had) delete proto.animate;
  });

  it('a card changing column: still when off, fades in place when reduced, flies a copy in 160ms when on; a new card never flies', () => {
    const proto = Element.prototype as { animate?: unknown };
    const had = 'animate' in proto;
    const animate = vi.fn(() => ({}) as Animation);
    proto.animate = animate;
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const cfg = (c: TransitionConfig | (() => TransitionConfig)) => (typeof c === 'function' ? c() : c);
    const { moveOut, moveIn } = movePair();
    const a = document.createElement('div');
    const b = document.createElement('div');
    document.body.append(a, b);
    // Both sides register before either resolves, as Svelte does.
    const pair = (key: string) => {
      const o = moveOut(a, { key });
      const i = moveIn(b, { key });
      return [cfg(o), cfg(i)] as const;
    };
    setMotion('off');
    expect(pair('f').map((c) => c.duration)).toEqual([0, 0]);
    setMotion('reduced');
    const [ro, ri] = pair('r');
    expect([ro.duration, ri.duration]).toEqual([0, 90]);
    expect(ri.css!(0.5, 0.5)).toBe('opacity: 0.5');
    expect(document.querySelector('[data-travel]')).toBeNull();
    setMotion('on');
    b.dataset.run = 'x';
    b.className = 'selected';
    expect(pair('o').map((c) => c.duration)).toEqual([0, 0]);
    const ghost = document.querySelector('[data-travel]')!;
    expect(document.querySelectorAll('[data-travel]')).toHaveLength(1);
    expect(ghost.getAttribute('aria-hidden')).toBe('true');
    expect(ghost.hasAttribute('data-run')).toBe(false);
    expect(ghost.classList.contains('selected')).toBe(false);
    expect(animate).toHaveBeenCalledWith(expect.any(Array), {
      duration: 160,
      easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)',
    });
    expect(b.style.opacity).toBe('0');
    const flight = animate.mock.results[0]!.value as Animation;
    flight.onfinish!(new Event('finish') as AnimationPlaybackEvent);
    expect(document.querySelector('[data-travel]')).toBeNull();
    expect(b.style.opacity).toBe('');
    expect(cfg(moveIn(b, { key: 'new' })).duration).toBe(0);
    expect(document.querySelector('[data-travel]')).toBeNull();
    if (!had) delete proto.animate;
  });

  it('dispose lands the copy of a move in flight and shows the card (#638)', () => {
    const proto = Element.prototype as { animate?: unknown };
    const had = 'animate' in proto;
    proto.animate = () => ({}) as Animation;
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    setMotion('on');
    const cfg = (c: TransitionConfig | (() => TransitionConfig)) => (typeof c === 'function' ? c() : c);
    const { moveOut, moveIn, dispose } = movePair();
    const a = document.createElement('div');
    const b = document.createElement('div');
    document.body.append(a, b);
    const o = moveOut(a, { key: 'd' });
    const i = moveIn(b, { key: 'd' });
    cfg(o);
    cfg(i);
    expect(document.querySelector('[data-travel]')).not.toBeNull();
    dispose();
    expect(document.querySelector('[data-travel]')).toBeNull();
    expect(b.style.opacity).toBe('');
    if (!had) delete proto.animate;
  });

  it("two boards never pair each other's cards (#638)", () => {
    const proto = Element.prototype as { animate?: unknown };
    const had = 'animate' in proto;
    proto.animate ??= () => {};
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    setMotion('reduced');
    const cfg = (c: TransitionConfig | (() => TransitionConfig)) => (typeof c === 'function' ? c() : c);
    const A = movePair();
    const B = movePair();
    const a = document.createElement('div');
    const b = document.createElement('div');
    const o = A.moveOut(a, { key: 'k' });
    const i = B.moveIn(b, { key: 'k' });
    expect([cfg(o).duration, cfg(i).duration]).toEqual([0, 0]);
    const o2 = A.moveOut(a, { key: 'c' });
    const i2 = A.moveIn(b, { key: 'c' });
    expect([cfg(o2).duration, cfg(i2).duration]).toEqual([0, 90]);
    if (!had) delete proto.animate;
  });
});
