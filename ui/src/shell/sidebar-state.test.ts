import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('sidebar', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
  });

  it('toggle hides and shows it and saves; width clamps to 200-360; the default is 264', async () => {
    const { sidebar } = await import('./sidebar-state.svelte');
    expect(sidebar.width).toBe(264);

    vi.resetModules();
    localStorage.setItem('kelta.sidebar.v1', JSON.stringify({ width: 500, collapsed: false }));
    const { sidebar: saved } = await import('./sidebar-state.svelte');
    expect(saved.width).toBe(360);
    saved.toggle();
    expect(saved.collapsed).toBe(true);
    expect(JSON.parse(localStorage.getItem('kelta.sidebar.v1')!)).toEqual({ width: 360, collapsed: true });
    saved.toggle();
    expect(saved.collapsed).toBe(false);
    saved.resize(100);
    expect(saved.width).toBe(200);
  });

  it('a saved width of 240 (the old default) loads as 264; any other saved width stays (#626)', async () => {
    localStorage.setItem('kelta.sidebar.v1', JSON.stringify({ width: 240, collapsed: true }));
    const { sidebar } = await import('./sidebar-state.svelte');
    expect(sidebar.width).toBe(264);
    expect(sidebar.collapsed).toBe(true);

    vi.resetModules();
    localStorage.setItem('kelta.sidebar.v1', JSON.stringify({ width: 250, collapsed: false }));
    const { sidebar: other } = await import('./sidebar-state.svelte');
    expect(other.width).toBe(250);
  });

  it('beside a page: a narrow window opens the unsaved overlay, a wide one saves collapsed', async () => {
    const { ui } = await import('$lib/stores');
    const { viewport } = await import('$lib/ui/viewport.svelte');
    const { sidebar } = await import('./sidebar-state.svelte');
    ui.view = 'overview';
    ui.page = { id: 'x', title: 'x' };
    viewport.width = 1299;
    expect(sidebar.shown).toBe(false);
    sidebar.toggle();
    expect(sidebar.overlay).toBe(true);
    expect(sidebar.shown).toBe(true);
    sidebar.toggle();
    expect(sidebar.overlay).toBe(false);
    expect(sidebar.collapsed).toBe(false);
    expect(localStorage.getItem('kelta.sidebar.v1')).toBeNull();

    viewport.width = 1300;
    expect(sidebar.shown).toBe(true);
    sidebar.toggle();
    expect(sidebar.collapsed).toBe(true);
    expect(JSON.parse(localStorage.getItem('kelta.sidebar.v1')!)).toMatchObject({ collapsed: true });
    expect(sidebar.shown).toBe(false);
  });

  it('the page keeps 1100px: the column takes at most the window minus 1100', async () => {
    const { ui } = await import('$lib/stores');
    const { viewport } = await import('$lib/ui/viewport.svelte');
    const { sidebar } = await import('./sidebar-state.svelte');
    ui.view = 'overview';
    ui.page = { id: 'x', title: 'x' };
    viewport.width = 1440;
    expect(sidebar.pageWidth).toBe(1440 - 264);
    sidebar.resize(360);
    expect(sidebar.pageWidth).toBe(1100);
    viewport.width = 1500;
    expect(sidebar.pageWidth).toBe(1500 - 360);
    viewport.width = 1350;
    expect(sidebar.pageWidth).toBe(1100);
    ui.page = null;
    expect(sidebar.pageWidth).toBe(1350);
  });
});
