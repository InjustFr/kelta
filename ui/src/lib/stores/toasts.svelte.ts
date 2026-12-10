// Toast queue (ARCH §12.2). Fed by `toast` UiEvents and by UI code (`toasts.error(err)`).
// Auto-dismiss uses one one-shot timer per toast, armed when it is pushed and re-armed with the time left after a pause.

import { t } from '$lib/i18n/index.svelte';
import { dispatch } from '$lib/actions';
import type { Toast, ToastAction, UiEvent } from '$lib/gen';
import { toIpcError } from '$lib/ipc/transport';

export interface ToastEntry {
  id: number;
  toast: Toast;
  createdAt: number;
  /** The view it was raised in (`viewKey()`); `null` = background work, tied to no view. */
  view: string | null;
}

type PushOpts = { timeoutMs?: number; view?: string | null };

const DEFAULT_TIMEOUT_MS: Record<Toast['level'], number> = { info: 5000, warn: 8000, error: 12000 };
const MAX_TOASTS = 3;
const UNDO_MS = 10_000;

export class ToastsStore {
  list = $state<ToastEntry[]>([]);
  /** The undo toast on screen (#661): one at a time. */
  undoId = $state<number | null>(null);
  #undo: { undo: () => void; commit?: () => unknown } | null = null;
  #nextId = 1;
  /** The view on screen, stamped on each toast (wired by ToastHost: the stores know no layout). */
  where: () => string | null = () => null;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- non-reactive bookkeeping
  #timers = new Map<number, { timer: ReturnType<typeof setTimeout> | null; ms: number; at: number }>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- non-reactive bookkeeping
  #retries = new Map<number, () => void>();

  #arm(id: number, ms: number): void {
    this.#timers.set(id, { timer: setTimeout(() => this.dismiss(id), ms), ms, at: Date.now() });
  }

  /**
   * Shows a toast. `timeoutMs: 0` keeps it until dismissed. `view` overrides the view it is tied to
   * (`null`: none, for background work). Returns its id.
   */
  push(toast: Toast, opts: PushOpts = {}): number {
    const view = opts.view === undefined ? this.where() : opts.view;
    const id = this.#nextId++;
    this.list = [...this.list, { id, toast, createdAt: Date.now(), view }];
    const extra = this.list.length - MAX_TOASTS;
    if (extra > 0)
      for (const e of this.list
        .filter((x) => x.id !== this.undoId && this.#timers.get(x.id)?.timer !== null)
        .slice(0, extra))
        this.dismiss(e.id);
    const timeout = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS[toast.level];
    if (timeout > 0) this.#arm(id, timeout);
    return id;
  }

  info(text: string, opts?: PushOpts): number {
    return this.push({ level: 'info', text, action: null }, opts);
  }

  warn(text: string): number {
    return this.push({ level: 'warn', text, action: null });
  }

  /** Toast for a failed operation (any thrown value; IPC errors keep their message). It offers the way forward: the setting it names (#477), Accounts for auth errors, Retry (when given) for network, timeout and rate limits; with one it stays until dismissed. */
  error(err: unknown, context?: string, retry?: () => void): number {
    const e = typeof err === 'string' ? null : toIpcError(context ?? 'ui', err);
    const message = e ? e.message : (err as string);
    const key = (e?.detail as { setting?: unknown } | null | undefined)?.setting;
    const code = e?.code;
    const hint =
      code === 'network' || code === 'timeout'
        ? t('Offline')
        : code === 'rate_limited' && e?.retryAfterMs
          ? t('Retry in {time}', { time: `${Math.ceil(e.retryAfterMs / 1000)} s` })
          : null;
    const retryable = !e || code === 'network' || code === 'timeout' || code === 'rate_limited';
    const action: ToastAction | null =
      typeof key === 'string'
        ? { label: t('Open setting'), command: 'settings.open', args: { key } }
        : code === 'needs_auth' || code === 'permission_denied'
          ? { label: t('Open accounts'), command: 'settings.open', args: { section: 'accounts' } }
          : retryable && retry
            ? { label: t('Retry'), command: 'toast.retry', args: null }
            : null;
    const id = this.push(
      {
        level: 'error',
        text: (context ? `${context}: ${message}` : message) + (hint ? ` · ${hint}` : ''),
        action,
      },
      action ? { timeoutMs: 0 } : {},
    );
    if (retry && action?.command === 'toast.retry') this.#retries.set(id, retry);
    return id;
  }

  /** `text · U <label>` (Undo by default) for 10 s: U or its button runs `undo`; when it ends (timeout, dismiss, the next undo toast) `commit` runs. */
  undoable(text: string, undo: () => void, commit?: () => unknown, label = t('Undo')): number {
    if (this.undoId !== null) this.dismiss(this.undoId);
    const id = this.push(
      { level: 'info', text, action: { label, command: 'page.undo', args: null } },
      { timeoutMs: UNDO_MS, view: null },
    );
    this.undoId = id;
    this.#undo = { undo, commit };
    return id;
  }

  /** Runs the undo of the toast on screen; false when there is none (after 10 s). */
  undo(): boolean {
    const u = this.#undo;
    const id = this.undoId;
    if (!u || id === null) return false;
    this.#undo = null;
    this.undoId = null;
    this.dismiss(id);
    u.undo();
    return true;
  }

  /** Ends the undo toast on screen now and returns the pending commit's promise (quit, reload): runs once. */
  async flushUndo(): Promise<void> {
    const u = this.#undo;
    const id = this.undoId;
    if (!u || id === null) return;
    this.#undo = null;
    this.undoId = null;
    this.dismiss(id);
    await u.commit?.();
  }

  /** The most recent toast still shown that has an action (`toast.run_last`, ⇧⌘O). */
  get lastActionable(): ToastEntry | null {
    return this.list.findLast((t) => t.toast.action) ?? null;
  }

  /** Dismisses a toast and runs its action (or its `secondary` one). */
  async run(id: number, secondary = false): Promise<void> {
    if (!secondary && id === this.undoId) {
      this.undo();
      return;
    }
    const again = secondary ? undefined : this.#retries.get(id);
    if (again) {
      this.dismiss(id);
      again();
      return;
    }
    const toast = this.list.find((t) => t.id === id)?.toast;
    const action = secondary ? toast?.secondary : toast?.action;
    this.dismiss(id);
    if (!action) return;
    const args =
      action.args && typeof action.args === 'object' && !Array.isArray(action.args)
        ? (action.args as Record<string, unknown>)
        : undefined;
    try {
      if (!(await dispatch(action.command, args)))
        this.warn(t('No handler for “{action}”', { action: action.label }));
    } catch (err) {
      this.error(err, action.label);
    }
  }

  /** Holds a toast's auto-dismiss while it is hovered or focused; `resume` re-arms what is left. */
  pause(id: number): void {
    const t = this.#timers.get(id);
    if (!t?.timer) return;
    clearTimeout(t.timer);
    this.#timers.set(id, { timer: null, ms: t.ms - (Date.now() - t.at), at: 0 });
  }

  resume(id: number): void {
    const t = this.#timers.get(id);
    if (t && !t.timer) this.#arm(id, t.ms);
  }

  dismiss(id: number): void {
    const t = this.#timers.get(id);
    if (t?.timer) clearTimeout(t.timer);
    this.#timers.delete(id);
    this.#retries.delete(id);
    this.list = this.list.filter((t) => t.id !== id);
    if (id === this.undoId) {
      const u = this.#undo;
      this.#undo = null;
      this.undoId = null;
      u?.commit?.();
    }
  }

  /** `view` is now on screen: closes the info toasts raised elsewhere. Errors, warnings and toasts with an action stay. */
  leave(view: string): void {
    for (const e of this.list)
      if (e.view !== null && e.view !== view && e.toast.level === 'info' && !e.toast.action)
        this.dismiss(e.id);
  }

  clear(): void {
    for (const { timer } of this.#timers.values()) if (timer) clearTimeout(timer);
    this.#timers.clear();
    this.#retries.clear();
    this.#undo = null;
    this.undoId = null;
    this.list = [];
  }

  apply(ev: UiEvent): void {
    // A toast asking a choice stays until answered.
    if (ev.type === 'toast')
      this.push(ev.toast, { view: null, ...(ev.toast.action && ev.toast.secondary && { timeoutMs: 0 }) });
  }
}
