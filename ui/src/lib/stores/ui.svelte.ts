import type { CtlCommand, ProjectId, UiEvent } from '$lib/gen';

export type SheetKey =
  | 'start_work'
  | 'start_batch'
  | 'make_work'
  | 'link_ticket'
  | 'create_ticket'
  | 'project_new'
  | 'plugin_install'
  | 'tool_picker'
  | 'ship'
  | 'finish'
  | 'finish_merged'
  | 'merge'
  | 'fix'
  | 'work_dialog'
  | 'tracker.source_picker'
  | 'tickets.move'
  | 'tickets.step'
  | 'tickets.comment'
  | 'reviews.comment'
  | 'workflow_run'
  | 'groom';
export type OverlayKey = 'palette' | 'switcher' | 'capture';
export type GlobalView = 'tickets' | 'now' | 'reviews' | 'overview';
export const GLOBAL = 'global';

export interface SheetEntry {
  key: SheetKey;
  props: Record<string, unknown>;
}

export class UiStore {
  overlay = $state<OverlayKey | null>(null);
  paletteQuery = $state('');
  sheets = $state<SheetEntry[]>([]);
  pick = $state<{ placeholder: string; resolve: (id: string | null) => void } | null>(null);
  focused = $state(true);
  view = $state<GlobalView>('overview');
  settings = $state<{ section: string | null } | null>(null);
  select = $state<{ view: GlobalView; key: string } | null>(null);
  page = $state<{ id: string; title: string } | null>(null);
  pageTerm = $state(false);
  pagePanes = $state(false);
  pageRow = $state<string | null>(null);
  follow = $state<ProjectId | null>(null);
  captureProject = $state<ProjectId | null>(null);

  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- non-reactive listener list
  #ctlListeners = new Set<(cmd: CtlCommand) => void>();

  get sheet(): SheetEntry | null {
    return this.sheets[this.sheets.length - 1] ?? null;
  }

  openOverlay(key: OverlayKey, query = ''): void {
    this.#settlePick(null);
    this.overlay = key;
    this.paletteQuery = query;
  }

  closeOverlay(): void {
    this.#settlePick(null);
    this.overlay = null;
    this.paletteQuery = '';
    this.captureProject = null;
  }

  pickProject(placeholder: string): Promise<string | null> {
    this.openOverlay('switcher');
    return new Promise((resolve) => (this.pick = { placeholder, resolve }));
  }

  resolvePick(id: string): void {
    this.#settlePick(id);
    this.closeOverlay();
  }

  #settlePick(id: string | null): void {
    const p = this.pick;
    this.pick = null;
    p?.resolve(id);
  }

  toggleOverlay(key: OverlayKey): void {
    if (this.overlay === key) this.closeOverlay();
    else this.openOverlay(key);
  }

  openSheet(key: SheetKey, props: Record<string, unknown> = {}): void {
    this.sheets = [...this.sheets, { key, props }];
  }

  closeSheet(key?: SheetKey): void {
    if (!key) {
      this.sheets = this.sheets.slice(0, -1);
      return;
    }
    const i = this.sheets.map((s) => s.key).lastIndexOf(key);
    if (i >= 0) this.sheets = this.sheets.filter((_, j) => j !== i);
  }

  onCtl(listener: (cmd: CtlCommand) => void): () => void {
    this.#ctlListeners.add(listener);
    return () => this.#ctlListeners.delete(listener);
  }

  apply(ev: UiEvent): void {
    if (ev.type !== 'ctl.command') return;
    if (ev.cmd.cmd === 'palette') this.openOverlay('palette');
    else if (ev.cmd.cmd === 'plugin_install') this.openSheet('plugin_install', { source: ev.cmd.source });
    for (const l of [...this.#ctlListeners]) l(ev.cmd);
  }
}
