// session.stop / run.stop (#654): the first press is Ctrl+C (no confirm); a second within 3 s, or Stop and close,
// asks inline then kills the process group.

import type { SessionId, SessionInfo, WorkflowBoardRun } from '$lib/gen';
import { findSession } from '$lib/layout';
import { sessionStop } from '$lib/ipc/commands';
import { t } from '$lib/i18n/index.svelte';
import { layout, sessions, toasts, ui } from '$lib/stores';
import type { MenuItem } from '$lib/ui';

import { askFocused, STOP_EVENT } from '../views/work/ui.svelte';
import { chordFor } from './labels';
import { closePaneAndStop, focusedSession } from './nav';

export type Anchor = { x: number; y: number };

/** A second stop within this window of the first asks to kill (compared by timestamps, no timer). */
export const AGAIN_MS = 3000;

/** Forgets the first stop and any open confirm (tests). */
export function resetStop(): void {
  last = null;
  stopUi.confirm = null;
}

/** The kill path's inline confirm: where it was asked and for which session. */
export const stopUi = $state<{ confirm: (Anchor & { id: SessionId }) | null }>({ confirm: null });

let last: { id: SessionId; at: number; anchor: Anchor } | null = null;

/** A stop happened within AGAIN_MS: the next `⌘.` belongs to that session, not to a row that took its place. */
export const recentStop = (): boolean => !!last && Date.now() - last.at <= AGAIN_MS;

export function anchorOf(el: Element | null | undefined): Anchor {
  const r = el?.getBoundingClientRect();
  return r
    ? { x: r.left + 16, y: r.top + Math.min(r.height, 32) }
    : { x: window.innerWidth / 2 - 120, y: 64 };
}

const fail = (err: unknown): void => void toasts.error(err, t('Stopping the session failed'));

export async function stopSession(id: SessionId, at: Anchor, name?: string): Promise<void> {
  if (stopUi.confirm) return; // only Enter or a click on Stop and close kills
  if (last?.id === id && recentStop()) return askStopAndClose(id, at);
  last = { id, at: Date.now(), anchor: at };
  await sessionStop({ id }).then(() => {
    if (name) toasts.info(t('Stopped “{name}”', { name }));
  }, fail);
}

export function askStopAndClose(id: SessionId, at: Anchor): void {
  last = null;
  stopUi.confirm = { id, ...at };
}

/** Kills the session's process group and closes its pane (the confirm was given). */
export async function confirmStop(): Promise<void> {
  const c = stopUi.confirm;
  stopUi.confirm = null;
  last = null;
  if (!c) return;
  const s = sessions.get(c.id);
  const l = s && layout.get(s.project_id);
  const loc = l ? findSession(l, c.id) : null;
  if (s && loc) await closePaneAndStop(s.project_id, loc.tabId, loc.paneId, true);
  else await sessions.kill(c.id, true).catch(fail);
}

const sessionsOf = (run: Pick<WorkflowBoardRun, 'session_uuid'>): SessionInfo[] =>
  sessions.all.filter((s) => s.claude?.session_uuid === run.session_uuid);

/** The live Kelta session a run belongs to, by its Claude session uuid: the only one `session_stop` can reach. */
export const runSession = (run: Pick<WorkflowBoardRun, 'session_uuid'>): SessionInfo | null =>
  sessionsOf(run).find((s) => s.lifecycle === 'live') ?? null;

export const runStopReason = (run: Pick<WorkflowBoardRun, 'session_uuid'>): string | null =>
  runSession(run)
    ? null
    : sessionsOf(run).length
      ? t("This run's session is not running")
      : t('This run belongs to a session Kelta did not start');

export async function stopRun(
  run: Pick<WorkflowBoardRun, 'session_uuid'>,
  at: Anchor,
  name?: string,
): Promise<void> {
  const s = runSession(run);
  if (!s) return void toasts.info(runStopReason(run)!);
  await stopSession(s.id, at, name);
}

type StopRow = {
  id?: string;
  session?: SessionInfo | null;
  run?: Pick<WorkflowBoardRun, 'run_id' | 'session_uuid' | 'status'> | null;
};

const isRunOf = (r: StopRow): boolean => !!r.run && (r.id === undefined || r.id === r.run.run_id);

export const canStopRow = (r: StopRow): boolean =>
  isRunOf(r) ? r.run!.status == null : r.session?.lifecycle === 'live';

/** Stops a list row's session or running run; false when there is nothing to stop. */
export function stopRow(r: StopRow, at: Anchor, name?: string): boolean {
  if (!canStopRow(r)) return false;
  if (isRunOf(r)) void stopRun(r.run!, at, name);
  else void stopSession(r.session!.id, at, name);
  return true;
}

/** Menu entries of a session on every surface: Stop (Ctrl+C) and Stop and close (asks).
 *  `withKey` false when `⌘.` would go to the session's terminal instead of stopping it. */
export function stopItems(s: SessionInfo | null | undefined, separator = false, withKey = true): MenuItem[] {
  if (s?.lifecycle !== 'live') return [];
  return [
    {
      id: 'stop',
      label: t('Stop'),
      icon: 'square',
      kbd: withKey ? chordFor('session.stop') : undefined,
      separator,
    },
    { id: 'stop_close', label: t('Stop and close'), icon: 'x', danger: true },
  ];
}

/** Stop of a running run: listed under "Not available now" with the reason when Kelta cannot stop it. */
export function runStopItems(run: Pick<WorkflowBoardRun, 'session_uuid' | 'status'>): MenuItem[] {
  return run.status != null
    ? []
    : [{ id: 'stop', label: t('Stop'), icon: 'square', reason: runStopReason(run) }];
}

/** Runs a `stopItems` entry; false for any other id. */
export function runStopItem(id: string, sessionId: SessionId, at: Anchor): boolean {
  if (id === 'stop') void stopSession(sessionId, at);
  else if (id === 'stop_close') askStopAndClose(sessionId, at);
  else return false;
  return true;
}

/** `session.stop`: a named session, a list's selection, the focused pane's, else the one just stopped. */
export async function stopAction(): Promise<void> {
  if (stopUi.confirm) return;
  if (askFocused(STOP_EVENT)) return;
  // In a global view the focused pane belongs to a hidden project (commandCtx in palette/sources.ts).
  const s = ui.view ? null : focusedSession();
  if (s?.lifecycle === 'live')
    return stopSession(s.id, anchorOf(document.querySelector('[data-testid="pane"][data-focused="true"]')));
  // Nothing live is selected: the first stop's row may have folded into Finished, a second press goes on with it.
  if (last && recentStop()) return stopSession(last.id, last.anchor);
  toasts.info(t('Focus a running session to stop it'));
}
