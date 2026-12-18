import { ui } from '$lib/stores';
import { viewport } from '$lib/ui/viewport.svelte';

import { detached } from './detached';

const KEY = 'kelta.sidebar.v1';
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 360;
export const SIDEBAR_DEFAULT = 264;
export const PAGE_MIN = 1100;
export const PAGE_THREE_COLUMNS = 1280;

export const focusPage = (): void =>
  document.querySelector<HTMLElement>('[data-testid="session-page"]')?.focus({ preventScroll: true });

const clamp = (w: number): number => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)));

class SidebarStore {
  width = $state(SIDEBAR_DEFAULT);
  collapsed = $state(false);
  overlay = $state(false);

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as {
        width?: unknown;
        collapsed?: unknown;
      } | null;
      if (typeof saved?.width === 'number' && saved.width !== 240) this.width = clamp(saved.width);
      if (typeof saved?.collapsed === 'boolean') this.collapsed = saved.collapsed;
    } catch {}
  }

  get onPage(): boolean {
    return !detached && ui.view === 'overview' && !!ui.page && !ui.settings;
  }

  get wide(): boolean {
    return viewport.width >= SIDEBAR_MIN + PAGE_MIN;
  }

  get shown(): boolean {
    if (this.onPage) return this.wide ? !this.collapsed : this.overlay;
    return !detached && !ui.view && !ui.settings && !this.collapsed;
  }

  get pageWidth(): number {
    const vw = viewport.width;
    return this.onPage && this.wide && !this.collapsed
      ? vw - Math.min(this.width, vw * 0.3, vw - PAGE_MIN)
      : vw;
  }

  toggle(): void {
    if (
      this.onPage &&
      this.shown &&
      document.querySelector('[data-testid="sidebar"]')?.contains(document.activeElement)
    )
      focusPage();
    if (this.onPage && !this.wide) {
      this.overlay = !this.overlay;
      return;
    }
    this.collapsed = !this.collapsed;
    this.#save();
  }

  resize(width: number, persist = true): void {
    this.width = clamp(width);
    if (persist) this.#save();
  }

  #save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ width: this.width, collapsed: this.collapsed }));
    } catch {}
  }
}

export const sidebar = new SidebarStore();
