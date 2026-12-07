import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { RunState } from '$lib/state';

import { stateClock } from './stateClock.svelte';

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

it('keeps ticking with only idle rows and bumps now on a state change', () => {
  let state = $state<RunState>('working');
  const changed: string[] = [];
  let clock!: ReturnType<typeof stateClock>;
  const stop = $effect.root(() => {
    clock = stateClock(
      () => [['a', state, 1_000_000 - 5_000]],
      (id) => changed.push(id),
      60_000,
    );
  });
  flushSync();
  expect(clock.since.get('a')?.at).toBe(995_000);

  vi.advanceTimersByTime(10_000);
  state = 'finished';
  flushSync();
  expect(changed).toEqual(['a']);
  expect(clock.now).toBeGreaterThanOrEqual(clock.since.get('a')!.at);

  const before = clock.now;
  vi.advanceTimersByTime(60_000);
  flushSync();
  expect(clock.now).toBeGreaterThan(before); // idle rows still re-arm
  stop();
});
