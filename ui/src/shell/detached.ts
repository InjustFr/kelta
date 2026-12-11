import type { ProjectId, TabId } from '$lib/gen';

export interface DetachedTab {
  project_id: ProjectId;
  tab_id: TabId;
}

export const detached: DetachedTab | null =
  typeof window === 'undefined' ? null : (window.__KELTA_DETACHED__ ?? null);

export function closeDetachedWindow(): void {
  if (import.meta.env.VITE_IPC === 'mock') return;
  void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().destroy());
}
