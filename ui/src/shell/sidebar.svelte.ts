// The rail's width and collapsed state (#362), kept in the webview's storage like the jumplist.
// Three width bands (#552): >= 1100 the labelled sidebar is docked (collapsible, saved); 800-1099 it is the
// icon column; < 800 it takes no width. In both narrow bands the labelled sidebar opens as an overlay
// (`overlay`, never saved). The 30%-of-window cap and the W-120 clamp live in ProjectRail's CSS, so the
// saved width is never touched.

import { focus } from './focus.svelte';

const KEY = 'kelta.rail.v1';
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 480;
export const SIDEBAR_DEFAULT = 272;
/** Below this window width the rail is the icon column and the labelled sidebar is an overlay. */
const NARROW = '(max-width: 1099px)';
/** Below this one it takes no width: the top bar's sidebar button opens the overlay. */
const HIDDEN = '(max-width: 799px)';

const clamp = (w: number): number => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)));

class SidebarStore {
  width = $state(SIDEBAR_DEFAULT);
  collapsed = $state(false);
  narrow = $state(false);
  hidden = $state(false);
  /** The labelled sidebar drawn over the content (narrow bands only, never saved). */
  overlay = $state(false);

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as {
        width?: unknown;
        collapsed?: unknown;
      } | null;
      if (typeof saved?.width === 'number') this.width = clamp(saved.width);
      if (typeof saved?.collapsed === 'boolean') this.collapsed = saved.collapsed;
    } catch {
      // storage unavailable or corrupt: defaults
    }
    const narrow = typeof matchMedia === 'function' ? matchMedia(NARROW) : null;
    const hidden = typeof matchMedia === 'function' ? matchMedia(HIDDEN) : null;
    this.narrow = narrow?.matches ?? false;
    this.hidden = hidden?.matches ?? false;
    narrow?.addEventListener('change', (e) => {
      this.narrow = e.matches;
      if (!e.matches) this.overlay = false; // the window grew: the docked sidebar takes over
    });
    hidden?.addEventListener('change', (e) => (this.hidden = e.matches));
  }

  get compact(): boolean {
    return this.narrow ? !this.overlay : this.collapsed;
  }

  toggle(): void {
    if (this.narrow) {
      if (focus.on) return; // the rail is unmounted in focus mode: an overlay opened now would pop up on leaving
      this.overlay = !this.overlay;
      return;
    }
    this.collapsed = !this.collapsed;
    this.#save();
  }

  /** `persist = false` while a drag is under way: it saves once, on release. */
  resize(width: number, persist = true): void {
    this.width = clamp(width);
    if (persist) this.#save();
  }

  #save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ width: this.width, collapsed: this.collapsed }));
    } catch {
      // storage unavailable: the state lives for this window only
    }
  }
}

export const sidebar = new SidebarStore();
