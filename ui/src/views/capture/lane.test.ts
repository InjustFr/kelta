import { afterEach, describe, expect, it } from 'vitest';

import type { ProjectInfo } from '$lib/gen';
import { projects, ui } from '$lib/stores';

import { captureProject, lane } from './lane.svelte';

afterEach(() => {
  projects.list = [];
  lane.project = null;
  ui.captureProject = null;
});

describe('captureProject', () => {
  it("capture.open's project, else the focused lane, else the active project", () => {
    projects.list = [{ id: 'shop', active: true }] as ProjectInfo[];
    expect(captureProject()).toBe('shop');
    lane.project = 'billing';
    expect(captureProject()).toBe('billing');
    ui.captureProject = 'home';
    expect(captureProject()).toBe('home');
  });
});
