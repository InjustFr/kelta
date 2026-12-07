// The sidebar's width and hidden state (#573), kept in the webview's storage. ⌘B hides it entirely; no icon
// column, no width bands.

const KEY = 'kelta.sidebar.v1';
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 360;
export const SIDEBAR_DEFAULT = 264;

const clamp = (w: number): number => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)));

class SidebarStore {
  width = $state(SIDEBAR_DEFAULT);
  /** Hidden by ⌘B, saved. */
  collapsed = $state(false);
  /** Project groups folded by their caption; not saved. */
  folded = $state<Record<string, boolean>>({});

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as {
        width?: unknown;
        collapsed?: unknown;
      } | null;
      // 240 was the old default, saved by the first ⌘B without a resize: it reads as the new default (#626).
      if (typeof saved?.width === 'number' && saved.width !== 240) this.width = clamp(saved.width);
      if (typeof saved?.collapsed === 'boolean') this.collapsed = saved.collapsed;
    } catch {
      // storage unavailable or corrupt: defaults
    }
  }

  toggle(): void {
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

  // shortcut: the unmounted ProjectRail (deleted in #588) still reads the old bands; drop these with it.
  readonly narrow = false;
  readonly hidden = false;
  overlay = false;
  get compact(): boolean {
    return this.collapsed;
  }
}

export const sidebar = new SidebarStore();
