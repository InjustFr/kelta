import { flushSync } from 'svelte';
import { afterEach, expect, it } from 'vitest';

import { lane, projectPick } from './lane.svelte';

afterEach(() => {
  lane.project = null;
});

it("the panel's project follows the focused lane's and holds a hand pick until it changes", () => {
  let pick!: ReturnType<typeof projectPick>;
  const stop = $effect.root(() => {
    pick = projectPick('shop', (id) => id !== 'closed', true);
  });
  flushSync();
  expect(pick.id).toBe('shop');
  lane.project = 'billing';
  flushSync();
  expect(pick.id).toBe('billing');
  pick.id = 'ops';
  flushSync();
  expect(pick.id).toBe('ops');
  lane.project = null;
  flushSync();
  expect(pick.id).toBe('ops');
  lane.project = 'closed';
  flushSync();
  expect(pick.id).toBe('ops');
  lane.project = 'docs';
  flushSync();
  expect(pick.id).toBe('docs');
  stop();
});

it("the sheet's project does not follow the lane", () => {
  let pick!: ReturnType<typeof projectPick>;
  const stop = $effect.root(() => {
    pick = projectPick('shop', () => true, false);
  });
  lane.project = 'billing';
  flushSync();
  expect(pick.id).toBe('shop');
  stop();
});
