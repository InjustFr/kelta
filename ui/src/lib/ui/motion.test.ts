import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TransitionConfig } from 'svelte/transition';

import {
  advance,
  amber,
  fadeMove,
  morph,
  motion,
  movePair,
  ping,
  pulse,
  resolveMotion,
  reveal,
  setMotion,
} from './motion';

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

  it('the OS reduce-motion preference makes every motion instant (#398, #662)', () => {
    const proto = Element.prototype as { animate?: unknown };
    const had = 'animate' in proto;
    const orig = proto.animate;
    const animate = vi.fn();
    proto.animate = animate;
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
    setMotion('on');
    expect(motion()).toBe('off');
    expect(fadeMove(document.body).duration).toBe(0);
    expect([amber(), pulse(), reveal()].map((c) => c.duration)).toEqual([0, 0, 0]);
    advance({ trail: document.body, mark: document.body }, { start: 0, from: 1, to: 2, end: 4 });
    ping(document.body);
    expect(animate).not.toHaveBeenCalled();
    const update = vi.fn(() => Promise.resolve());
    const before = vi.fn(() => new Promise<void>(() => {}));
    morph(document.body, update, 'x', 260, before);
    expect(update).toHaveBeenCalledOnce();
    expect(before).not.toHaveBeenCalled();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(motion()).toBe('on');
    setMotion('reduced');
    expect(fadeMove(document.body, { y: 8 }).css?.(0.5, 0.5)).toBe('opacity: 0.5; translate: 0px 0px');
    if (!had) delete proto.animate;
    else proto.animate = orig;
  });

  it('motion on: the line, the dashes and the disc draw together 420ms, then a 120ms tick; one 900ms pulse after 160ms; a 220ms reveal; a lane opens through one view transition (#662, #734)', async () => {
    const proto = Element.prototype as { animate?: unknown };
    const had = 'animate' in proto;
    const orig = proto.animate;
    const animate = vi.fn();
    proto.animate = animate;
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    setMotion('on');
    const a = document.createElement('div');
    const b = document.createElement('div');
    const c = document.createElement('div');
    advance({ trail: a, mark: b, ahead: c }, { start: 0, from: 10, to: 20, end: 40 });
    const draw = { duration: 420, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
    expect(animate.mock.instances).toEqual([a, c, b, b]);
    expect(animate.mock.calls).toEqual([
      [[{ transform: 'scaleX(0.5)' }, { transform: 'none' }], draw],
      [[{ transform: 'scaleX(1.5)' }, { transform: 'none' }], draw],
      [[{ transform: 'translateX(-10px)' }, { transform: 'none' }], draw],
      [
        [{ translate: '0 0' }, { translate: '0 -4px' }, { translate: '0 0' }],
        { duration: 120, delay: 420, easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)' },
      ],
    ]);
    animate.mockClear();
    ping(a);
    ping(null);
    expect(animate.mock.calls).toEqual([
      [
        [
          { opacity: 0.7, scale: '1' },
          { opacity: 0, scale: '2.4' },
        ],
        { delay: 160, duration: 900, easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)' },
      ],
    ]);
    expect(pulse()).toMatchObject({ delay: 160, duration: 900 });
    expect(pulse().css!(1, 0)).toBe('opacity: 0; scale: 2.4');
    expect(amber().duration).toBe(160);
    expect(reveal().duration).toBe(220);
    expect(reveal().css!(0, 1)).toBe('clip-path: inset(0 0 100% 0)');

    const host = document.createElement('div');
    host.dataset.testid = 'global-host';
    const from = document.createElement('div');
    host.append(from);
    document.body.append(host);
    let run: () => Promise<unknown> = () => Promise.resolve();
    const ends: Array<() => void> = [];
    const start = vi.fn((cb: () => Promise<unknown>) => {
      run = cb;
      return { ready: Promise.resolve(), finished: new Promise<void>((r) => ends.push(r)) };
    });
    Object.assign(document, { startViewTransition: start });
    const update = vi.fn(async () => {
      const to = document.createElement('div');
      to.className = 'to';
      host.append(to);
    });
    morph(from, update, '.to', 260);
    expect(start).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
    expect(document.documentElement.style.getPropertyValue('--k-morph')).toBe('260ms');
    await run();
    expect(update).toHaveBeenCalledOnce();

    let release: () => void = () => {};
    const gate = vi.fn(() => new Promise<void>((r) => (release = r)));
    update.mockClear();
    morph(from, update, '.to', 200, gate);
    const pending = run();
    await Promise.resolve();
    expect(gate).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
    release();
    await pending;
    expect(update).toHaveBeenCalledOnce();

    ends[0]!();
    await Promise.resolve();
    expect(host.style.getPropertyValue('view-transition-name')).toBe('k-page');
    expect(document.documentElement.style.getPropertyValue('--k-morph')).toBe('200ms');
    ends[1]!();
    await Promise.resolve();
    expect(host.style.getPropertyValue('view-transition-name')).toBe('');

    delete (document as { startViewTransition?: unknown }).startViewTransition;
    document.documentElement.style.removeProperty('--k-morph');
    host.remove();
    if (!had) delete proto.animate;
    else proto.animate = orig;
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
