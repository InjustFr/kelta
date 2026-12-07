import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TransitionConfig } from 'svelte/transition';

import { fadeMove, motion, moveIn, moveOut, resolveMotion, setMotion } from './motion';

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

  it('a card changing column: still when off, fades in place when reduced, moves in 160ms when on; a new card never moves', () => {
    const proto = Element.prototype as { animate?: unknown };
    const had = 'animate' in proto;
    proto.animate ??= () => {};
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const cfg = (c: TransitionConfig | (() => TransitionConfig)) => (typeof c === 'function' ? c() : c);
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
    setMotion('on');
    expect(pair('o').map((c) => c.duration)).toEqual([160, 160]);
    expect(cfg(moveIn(b, { key: 'new' })).duration).toBe(0);
    if (!had) delete proto.animate;
  });
});
