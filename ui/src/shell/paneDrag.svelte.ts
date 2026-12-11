import type { PaneId, ProjectId } from '$lib/gen';
import { movePane, type DropZone, type PaneDrop, type PaneLocation, type Rect } from '$lib/layout';
import { layout } from '$lib/stores';

class PaneDragStore {
  current = $state<(PaneLocation & { projectId: ProjectId }) | null>(null);
  over = $state<{ paneId: PaneId; zone: DropZone; area: Rect } | null>(null);

  start(projectId: ProjectId, from: PaneLocation): void {
    this.current = { projectId, ...from };
    this.over = null;
  }

  end(): void {
    this.current = null;
    this.over = null;
  }

  drop(projectId: ProjectId, to: PaneDrop): void {
    const from = this.current;
    this.end();
    if (from?.projectId === projectId) layout.update(projectId, (l) => movePane(l, from, to));
  }
}

export const paneDrag = new PaneDragStore();

export function droppedOutside(e: DragEvent): boolean {
  return e.clientX < 0 || e.clientY < 0 || e.clientX > window.innerWidth || e.clientY > window.innerHeight;
}
