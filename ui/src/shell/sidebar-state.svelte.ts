const KEY = 'kelta.sidebar.v1';
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 360;
export const SIDEBAR_DEFAULT = 264;

const clamp = (w: number): number => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)));

class SidebarStore {
  width = $state(SIDEBAR_DEFAULT);
  collapsed = $state(false);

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

  toggle(): void {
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
