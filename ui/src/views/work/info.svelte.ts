// The Info drawer's open state per tab (#582), in the webview's storage. Same key as the Story panel's (#423):
// tabs left open there open the drawer.
const KEY = 'kelta.story.v1';

class InfoStore {
  /** shortcut: closed tabs' entries stay in storage (a few bytes each); prune them if it ever grows. */
  #open = $state<Record<string, boolean>>({});

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { open?: unknown } | null;
      if (saved?.open && typeof saved.open === 'object') this.#open = saved.open as Record<string, boolean>;
    } catch {
      // storage unavailable or corrupt: closed everywhere
    }
    // Detached windows (#342) are separate webviews: follow the other window's writes.
    if (typeof window !== 'undefined')
      window.addEventListener('storage', (e) => {
        if (e.key !== KEY) return;
        try {
          const saved = JSON.parse(e.newValue ?? 'null') as { open?: unknown } | null;
          this.#open =
            saved?.open && typeof saved.open === 'object' ? (saved.open as Record<string, boolean>) : {};
        } catch {
          // corrupt: keep ours
        }
      });
  }

  isOpen(tabId: string): boolean {
    return this.#open[tabId] ?? false;
  }

  setOpen(tabId: string, open: boolean): void {
    this.#open = { ...this.#open, [tabId]: open };
    try {
      localStorage.setItem(KEY, JSON.stringify({ open: this.#open }));
    } catch {
      // storage unavailable: the state lives for this window only
    }
  }

  toggle(tabId: string): void {
    this.setOpen(tabId, !this.isOpen(tabId));
  }
}

export const info = new InfoStore();
