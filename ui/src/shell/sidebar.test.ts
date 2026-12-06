import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('sidebar bands', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.setItem('kelta.rail.v1', JSON.stringify({ width: 300, collapsed: false }));
  });

  it('a narrow window toggles the overlay and never saves', async () => {
    const before = localStorage.getItem('kelta.rail.v1');
    const { sidebar } = await import('./sidebar.svelte');
    sidebar.narrow = true;
    sidebar.toggle();
    expect([sidebar.overlay, sidebar.compact, sidebar.collapsed]).toEqual([true, false, false]);
    expect(localStorage.getItem('kelta.rail.v1')).toBe(before);
    sidebar.toggle();
    expect([sidebar.overlay, sidebar.compact]).toEqual([false, true]);

    sidebar.narrow = false;
    sidebar.toggle();
    expect([sidebar.collapsed, sidebar.compact]).toEqual([true, true]);
    expect(JSON.parse(localStorage.getItem('kelta.rail.v1')!)).toEqual({ width: 300, collapsed: true });
  });
});
