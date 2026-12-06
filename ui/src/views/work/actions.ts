// Work actions (FLOW §2.5): one registry for the work menu (⌘.), the work bar's primary button,
// Now's row keys and the palette's "Work: …" commands. Actions another lane builds (push, fix,
// rebase, link…) are listed with `run: null` and show disabled with "not available yet".
// Also owns `work.start`.

import { msg, t } from '$lib/i18n/index.svelte';
import { registerAction } from '$lib/actions';
import type { ReviewRef, TicketRef, WorkItem } from '$lib/gen';
import type { MenuItem } from '$lib/ui';
import {
  openExternal,
  workDiff,
  workDisarmMerge,
  workMarkReviewed,
  workPark,
  workQueueFront,
  workRetryStep,
  workSetNote,
  workStartClaude,
  workStartNow,
} from '$lib/ipc/commands';
import { layout, projects, sessions, tickets, toasts, ui, work } from '$lib/stores';
import { reviewKey } from '$lib/stores/reducers';

import { prompts } from '../../shell/confirm.svelte';
import { currentTab, focusedSession, revealSession } from '../../shell/nav';
import {
  askClaudeToResolve,
  fixChecks,
  fixItem,
  forcePushItem,
  openConflicts,
  pushItem,
  rebase,
  rebaseStep,
} from './fixloop.svelte';
import { workActionDisabled } from './common';
import { batch } from './batch.svelte';
import { askerOf, canMakeWorkItem, claudeOf, phaseNow, prOf } from './live';
import { draftBlocked, draftLabel, toggleDraft } from '../reviews/draft';
import { goToWork, openReview, showZoomedInWorkTab } from './nav';
import type { Phase, WorkActionId } from './phase';
import { selection } from './selection.svelte';
import { startAnotherPr, startWorkOnTicket } from './startWork';
import { moveStep, pickStep } from '../tickets/step';
import { story } from './story/panel.svelte';
import { focus } from '../../shell/focus.svelte';
import { ACTIONS_EVENT, askFocused, workUi } from './ui.svelte';

export const NOT_YET = msg('not available yet');

interface Ctx {
  item: WorkItem;
  phase: Phase;
}

export interface WorkAction {
  id: WorkActionId;
  /** Letter in the work menu and on Now rows (`F` = Shift+F). Null: primary-only. */
  key: string | null;
  label: (c: Ctx) => string;
  /** Why it cannot run now, or null. */
  blocked: (c: Ctx) => string | null;
  /** Null until the owning lane wires it. */
  run: ((c: Ctx) => Promise<void>) | null;
  /** What it acts on: the menu groups by it (#405). */
  group: WorkGroup;
  /** Blocked, it can still run soon in this phase (#439): the menu lists it under "Not available now".
   *  Any other blocked action is ruled out for the phase (Claude already running, no PR…) and left out. */
  soon?: true;
}

/** The work menu's groups, in order (#405, #439). */
type WorkGroup = 'work' | 'ticket' | 'branch' | 'pr';

// A rebase is stopped while git has it open, also after Claude staged the last conflict.
const stopped = (c: Ctx) =>
  c.item.rebase && c.item.rebase.total > 0 ? null : t('Only while a rebase is stopped');
const queuedOnly = (c: Ctx) => (c.item.state.kind === 'queued' ? null : t('Not queued'));
const hasPr = (c: Ctx) => c.item.pr_url !== null || prOf(c.item) !== null;

async function step(c: Ctx, step: string): Promise<void> {
  work.upsert(await workRetryStep({ id: c.item.id, step }));
}

async function goClaude({ item }: Ctx): Promise<void> {
  const claude = askerOf(item) ?? claudeOf(item);
  // An adopted run's Claude moves into the item's tab when that tab first opens (#491): open it, not the
  // run's tab. An MCP claim from another session does not adopt: its asker stays where it is.
  const tabless =
    !!claude &&
    item.session_ids.includes(claude.id) &&
    !layout.get(item.project_id)?.tabs.some((t) => t.work_item_id === item.id);
  // A live or dormant Claude is shown (attaching resumes a dormant one); a dead one is respawned.
  if (claude && claude.lifecycle !== 'exited' && !tabless && (await revealSession(claude.id))) return;
  await goToWork(item);
}

async function reviewDiff(
  { item }: Ctx,
  args: { delta?: boolean; from?: string | null; path?: string } = {},
): Promise<void> {
  await goToWork(item);
  const s = sessions.upsert(await workDiff({ id: item.id, ...args }));
  showZoomedInWorkTab(item, s);
}

/** A Story › Changes row: the delta since the last look, at `path`. */
export const reviewDeltaFile = (item: WorkItem, path: string): Promise<void> =>
  reviewDiff({ item, phase: phaseNow(item) }, { delta: true, path });

/** `v`: own items since the last review; a review item since the PR head I reviewed. */
const reviewDelta = (c: Ctx): Promise<void> =>
  reviewDiff(c, c.item.kind === 'review' ? { from: prOf(c.item)?.reviewed_head ?? null } : { delta: true });

async function editNote({ item }: Ctx): Promise<void> {
  const note = await prompts.ask({
    title: t('Next step'),
    label: t('next:'),
    value: item.next_note ?? '',
    confirmLabel: t('Save'),
  });
  if (note !== null) work.upsert(await workSetNote({ id: item.id, note }));
}

async function openTicket({ item }: Ctx): Promise<void> {
  if (!item.ticket) return;
  const d = await tickets.loadDetail(item.ticket);
  if (d.data) await openExternal({ url: d.data.ticket.url });
}

export const WORK_ACTIONS: readonly WorkAction[] = [
  {
    id: 'review_delta',
    group: 'work',
    key: 'v',
    label: () => t('Review changes since last look'),
    blocked: (c) =>
      c.phase.id === 'missing'
        ? t('Worktree missing')
        : c.item.kind === 'review' && !prOf(c.item)?.reviewed_head
          ? t('Not reviewed yet')
          : null,
    run: reviewDelta,
  },
  {
    id: 'review_diff',
    group: 'work',
    key: 'V',
    label: () => t('Review the whole diff in nvim'),
    blocked: (c) => (c.phase.id === 'missing' ? t('Worktree missing') : null),
    run: (c) => reviewDiff(c),
  },
  {
    id: 'ship',
    group: 'branch',
    key: 'p',
    label: (c) => (c.phase.id === 'rebased' ? t('Force push…') : hasPr(c) ? t('Push') : t('Ship')),
    blocked: () => null,
    run: async ({ item, phase }) => {
      if (phase.id === 'rebased') return forcePushItem(item);
      if (item.pr_url !== null) return pushItem(item);
      await goToWork(item);
      ui.openSheet('ship', { item });
    },
  },
  {
    id: 'mark_reviewed',
    group: 'work',
    soon: true,
    key: 'R',
    label: () => t('Mark reviewed'),
    blocked: (c) => (c.item.review_due ? null : t('Nothing to review')),
    run: async ({ item }) => void work.upsert(await workMarkReviewed({ id: item.id })),
  },
  {
    id: 'fix',
    group: 'pr',
    key: 'f',
    label: () => t('Fix with Claude'),
    blocked: (c) => (hasPr(c) ? null : t('Needs a PR')),
    run: async ({ item }) => fixItem(item),
  },
  {
    id: 'rebase',
    group: 'branch',
    key: 'r',
    label: (c) => t('Rebase onto {base}', { base: c.item.base }),
    blocked: () => null,
    run: async ({ item, phase }) => rebase(item, phase.id === 'remote_new' ? 'remote_branch' : 'base'),
  },
  {
    id: 'rebase_continue',
    group: 'branch',
    key: 'c',
    label: () => t('Continue rebase'),
    blocked: stopped,
    run: ({ item }) => rebaseStep(item, 'continue'),
  },
  {
    id: 'rebase_abort',
    group: 'branch',
    key: 'a',
    label: () => t('Abort rebase'),
    blocked: stopped,
    run: ({ item }) => rebaseStep(item, 'abort'),
  },
  {
    id: 'conflicts',
    group: 'branch',
    key: 'n',
    label: () => t('Open conflicts in nvim'),
    blocked: (c) => (c.item.rebase?.conflicts.length ? null : t('No conflicted files')),
    run: ({ item }) => openConflicts(item),
  },
  {
    id: 'skip_step',
    group: 'work',
    key: 's',
    label: (c) =>
      c.item.state.kind === 'failed' ? t('Skip {step}', { step: c.item.state.step }) : t('Skip step'),
    blocked: (c) => (c.item.state.kind === 'failed' ? null : t('Only when a start step failed')),
    run: (c) => step(c, `skip:${failedStep(c)}`),
  },
  {
    id: 'edit_note',
    group: 'work',
    key: 'b',
    label: (c) => (c.item.next_note ? t('Edit next: note…') : t('Add next: note…')),
    blocked: () => null,
    run: editNote,
  },
  {
    id: 'go_claude',
    key: 'g',
    label: () => t('Go to Claude'),
    blocked: () => null,
    run: goClaude,
    group: 'work',
  },
  {
    id: 'start_claude',
    group: 'work',
    key: 'C',
    label: () => t('Start Claude'),
    blocked: ({ item }) =>
      claudeOf(item)?.lifecycle === 'live' || claudeOf(item)?.lifecycle === 'dormant'
        ? t('Claude is already running')
        : item.state.kind === 'failed'
          ? t('Retry the failed step first')
          : ['planned', 'starting', 'queued'].includes(item.state.kind)
            ? t('Still starting')
            : null,
    run: async ({ item }) => {
      await goToWork(item);
      work.upsert(await workStartClaude({ id: item.id }));
    },
  },
  {
    id: 'link',
    group: 'ticket',
    key: 'l',
    label: () => t('Link to ticket…'),
    blocked: (c) => (c.item.kind !== 'branch' ? t('Already linked to a ticket') : null),
    run: async ({ item }) => ui.openSheet('link_ticket', { id: item.id }),
  },
  {
    id: 'create_ticket',
    group: 'ticket',
    key: 'T',
    label: () => t('Create ticket…'),
    blocked: (c) => (c.item.kind !== 'branch' ? t('Already linked to a ticket') : null),
    run: async ({ item }) => ui.openSheet('create_ticket', { id: item.id }),
  },
  {
    id: 'open_ticket',
    group: 'ticket',
    key: 't',
    label: () => t('Open ticket'),
    blocked: (c) => (c.item.ticket ? null : t('No ticket')),
    run: openTicket,
  },
  {
    id: 'start_another',
    group: 'ticket',
    key: 'N',
    label: () => t('Start another PR'),
    blocked: (c) => (c.item.ticket ? null : t('No ticket')),
    run: async ({ item }) => void (item.ticket && startAnotherPr(item.ticket, item.project_id)),
  },
  {
    id: 'next_step',
    group: 'ticket',
    key: 'e',
    label: () => t('Next step'),
    blocked: (c) => (c.item.ticket ? null : t('No ticket')),
    run: async ({ item }) => void (item.ticket && moveStep(item.ticket, null)),
  },
  {
    id: 'move_step',
    group: 'ticket',
    key: 'E',
    label: () => t('Move to step…'),
    blocked: (c) => (c.item.ticket ? null : t('No ticket')),
    run: async ({ item }) => void (item.ticket && pickStep(item.ticket)),
  },
  {
    id: 'open_pr',
    group: 'pr',
    key: 'o',
    label: () => t('Open PR'),
    blocked: (c) => (hasPr(c) ? null : t('No PR yet')),
    run: async ({ item }) => {
      const url = item.pr_url ?? prOf(item)?.url;
      if (url) await openExternal({ url });
    },
  },
  {
    id: 'merge',
    group: 'pr',
    key: 'M',
    label: (c) => (c.item.auto_finish ? t('Disarm merge when ready') : t('Merge when ready…')),
    blocked: (c) => (c.item.state.kind === 'pr_open' ? null : t('Needs an open PR')),
    run: async ({ item }) => {
      if (item.auto_finish) work.upsert(await workDisarmMerge({ id: item.id }));
      else ui.openSheet('merge', { item });
    },
  },
  {
    id: 'set_draft',
    group: 'pr',
    key: 'd',
    label: (c) => {
      const pr = prOf(c.item);
      return pr ? draftLabel(pr) : t('Mark ready / Convert to draft');
    },
    blocked: (c) => {
      const pr = prOf(c.item);
      return c.item.state.kind !== 'pr_open' || !pr ? t('Needs an open PR') : draftBlocked(pr);
    },
    run: async ({ item }) => {
      const pr = prOf(item);
      if (pr) await toggleDraft(pr);
    },
  },
  {
    id: 'park',
    group: 'work',
    key: 'P',
    label: () => t('Park'),
    blocked: (c) => {
      const claude = claudeOf(c.item);
      if (claude?.status === 'working') return t('Claude is working');
      const live = c.item.session_ids.some((id) => {
        const s = sessions.get(id);
        return s?.lifecycle === 'live' && (s.kind.type === 'claude' || s.kind.type === 'editor');
      });
      return live ? null : t('Nothing running to park');
    },
    run: async ({ item }) => void work.upsert(await workPark({ id: item.id })),
  },
  {
    id: 'finish',
    group: 'work',
    key: 'F',
    label: () => t('Finish…'),
    blocked: () => null,
    run: async ({ item }) => {
      await goToWork(item);
      ui.openSheet('finish', { item });
    },
  },
  // Primary-only actions (no letter of their own).
  {
    id: 'retry',
    group: 'work',
    key: null,
    label: (c) => c.phase.primaryLabel,
    blocked: () => null,
    run: (c) => step(c, failedStep(c)),
  },
  {
    id: 'fix_checks',
    group: 'pr',
    key: null,
    label: (c) => c.phase.primaryLabel,
    blocked: (c) => (hasPr(c) ? null : t('Needs a PR')),
    run: async ({ item }) => fixChecks(item),
  },
  {
    id: 'start_now',
    group: 'work',
    key: null,
    label: () => t('Start now (over cap)'),
    blocked: queuedOnly,
    run: async ({ item }) => void work.upsert(await workStartNow({ id: item.id })),
  },
  {
    id: 'queue_front',
    group: 'work',
    key: null,
    label: () => t('Move to front'),
    blocked: queuedOnly,
    run: async ({ item }) => void work.upsert(await workQueueFront({ id: item.id })),
  },
  {
    id: 'recreate',
    group: 'work',
    key: null,
    label: () => t('Recreate'),
    blocked: () => null,
    run: async (c) => {
      await step(c, 'worktree');
      await goToWork(c.item);
    },
  },
  {
    id: 'resolve',
    group: 'branch',
    key: null,
    label: () => t('Ask Claude to resolve'),
    blocked: stopped,
    run: ({ item }) => askClaudeToResolve(item),
  },
  {
    id: 'open_review',
    group: 'pr',
    key: null,
    label: () => t('Open review'),
    blocked: (c) => (c.item.review ? null : t('No PR')),
    run: async ({ item }) => {
      if (item.review) await openReview(item.project_id, { kind: 'review_detail', review: item.review });
    },
  },
];

function failedStep(c: Ctx): string {
  return c.item.state.kind === 'failed' ? c.item.state.step : '';
}

export function workAction(id: WorkActionId): WorkAction {
  const a = WORK_ACTIONS.find((x) => x.id === id);
  if (!a) throw new Error(`unknown work action ${id}`);
  return a;
}

/** Why `id` cannot run on `item` now (null = it can). */
export function blockedReason(
  id: WorkActionId,
  item: WorkItem,
  phase: Phase = phaseNow(item),
): string | null {
  const a = workAction(id);
  // Review items: p/r/f/l are read-only (#131), whatever the action's own check says.
  return workActionDisabled(item, a.key ?? '') ?? a.blocked({ item, phase }) ?? (a.run ? null : t(NOT_YET));
}

const chordOf = (key: string): string => (key === key.toLowerCase() ? key : `shift+${key.toLowerCase()}`);

/**
 * The work menu's entries (FLOW §2.5, #405, #439): the next step first, then what can run now grouped
 * by object under a header (the work item, Ticket KEY, Branch name, Pull request #n), then the
 * blocked `soon` ones. Other blocked actions are left out; every letter still answers, the blocked
 * ones with their reason.
 */
export function workMenu(item: WorkItem, phase: Phase = phaseNow(item)): MenuItem[] {
  const c = { item, phase };
  const primary = phase.primary ? workAction(phase.primary) : null;
  const behind = work.git[item.id]?.behind ?? 0;
  const prNo = prOf(item)?.ref.number ?? item.pr_url?.match(/(\d+)\/?$/)?.[1];
  const heads: Record<WorkGroup, string | undefined> = {
    work: undefined,
    ticket: item.ticket ? t('Ticket {key}', { key: item.ticket.key }) : t('Ticket'),
    branch: t('Branch {branch}', { branch: item.branch }),
    pr: prNo ? t('Pull request #{n}', { n: prNo }) : t('Pull request'),
  };
  const entry = (a: WorkAction, reason: string | null): MenuItem => ({
    id: a.id,
    label: a.label(c),
    kbd: chordOf(a.key!),
    key: a.key!,
    reason,
    detail: a.id === 'rebase' && behind > 0 ? `↓${behind}` : undefined,
    hidden: !!reason && (!a.soon || workActionDisabled(item, a.key!) !== null),
    danger: a.id === 'finish',
  });
  const now: MenuItem[] = [];
  if (primary) {
    // Its letter, if it has one, runs it from here: the lettered entry is not listed twice.
    const reason = blockedReason(primary.id, item, phase);
    now.push({
      id: 'primary',
      label: phase.primaryLabel,
      kbd: 'enter',
      key: primary.key ?? undefined,
      reason,
    });
  }
  const off: MenuItem[] = [];
  for (const g of ['work', 'ticket', 'branch', 'pr'] as const) {
    const start = now.length;
    for (const a of WORK_ACTIONS) {
      if (a.group !== g || !a.key || a.id === primary?.id) continue;
      const e = entry(a, blockedReason(a.id, item, phase));
      if (e.reason) off.push(e);
      else if (now.length > start) now.push(e);
      else now.push({ ...e, separator: start > 0, group: heads[g] });
    }
  }
  return [...now, ...off];
}

/** Runs a work action; a blocked one flashes its reason instead. */
export async function runWorkAction(id: WorkActionId, item: WorkItem): Promise<void> {
  const phase = phaseNow(item);
  const a = workAction(id);
  const reason = blockedReason(id, item, phase);
  if (reason || !a.run) {
    toasts.info(`${a.label({ item, phase })}: ${reason ?? t(NOT_YET)}`);
    return;
  }
  try {
    await a.run({ item, phase });
  } catch (err) {
    toasts.error(err, a.label({ item, phase }));
  }
}

/** `v` on someone's PR (#417): the whole diff of its review checkout; without one, how to get it. */
export async function viewPrChanges(ref: ReviewRef): Promise<void> {
  const key = reviewKey(ref);
  const item = work.all.find(
    (w) => w.kind === 'review' && w.review && reviewKey(w.review) === key && w.state.kind !== 'finished',
  );
  if (item) await runWorkAction('review_diff', item);
  else toasts.info(t('View changes: review it locally first (s)'));
}

/** The phase's next action (`Enter` everywhere). */
export async function runPrimary(item: WorkItem): Promise<void> {
  const phase = phaseNow(item);
  if (phase.primary) await runWorkAction(phase.primary, item);
  else await goToWork(item);
}

/** Work item of the active project's focused tab. */
export function focusedWorkItem(): WorkItem | null {
  if (ui.view || !projects.activeId) return null;
  const id = currentTab()?.work_item_id;
  return id ? work.get(id) : null;
}

/** `args.id` names the item (palette, Now rows); default: the focused tab's. Without one, the palette
 *  opens on its commands (#404). */
function onFocused(
  fn: (item: WorkItem) => void | Promise<void>,
  orTicket?: (ticket: TicketRef) => unknown,
): (args?: Record<string, unknown>) => Promise<void> {
  return async (args) => {
    const id = args?.id as string | undefined;
    const item = (id ? work.get(id) : null) ?? focusedWorkItem();
    if (item) await fn(item);
    // From Tickets with no work tab (#466): the selected ticket.
    else if (orTicket && selection.ticket) await orTicket(selection.ticket);
    else ui.openOverlay('palette');
  };
}

const openWorkMenu = onFocused((item) => void (workUi.menu = item.id));
// `⌘.` (#404): whatever has the keys opens its menu (a list's selected row, a detail's More menu);
// else the focused tab's work menu; else the palette.
registerAction('work.menu', async (args) => {
  if (args?.id || !askFocused(ACTIONS_EVENT)) await openWorkMenu(args);
});
registerAction('work.next', onFocused(runPrimary));
registerAction('work.story', () => {
  const tab = ui.view ? null : currentTab();
  if (tab?.work_item_id) {
    if (!story.wide && focus.on) return; // the floating panel is unmounted in focus mode
    story.toggle(tab.id);
  } else ui.openOverlay('palette');
});
const BY_TICKET: Partial<Record<string, (t: TicketRef) => unknown>> = {
  next_step: (t) => moveStep(t, null),
  move_step: pickStep,
};
for (const a of WORK_ACTIONS)
  if (a.key)
    registerAction(
      `work.${a.id}`,
      onFocused((item) => runWorkAction(a.id, item), BY_TICKET[a.id]),
    );
registerAction('work.finish_merged', () => ui.openSheet('finish_merged'));

registerAction('work.start', async (args) => {
  // Marked tickets (#141): the chord starts them, as the key hints say ("Start marked").
  if (!args?.ticket && batch.list.length > 0) return void ui.openSheet('start_batch');
  const ticket = (args?.ticket as TicketRef | undefined) ?? selection.ticket;
  // No ticket on a work tab (#441): the chord runs the next step, as the header's primary does.
  const item = ticket ? null : focusedWorkItem();
  if (item) return runPrimary(item);
  if (!ticket) {
    toasts.info(t('Select a ticket to start work'));
    return;
  }
  // Only an explicit pick (a trigger's project_id): the backend picks the default (SPEC §3.1).
  await startWorkOnTicket(ticket, args?.project_id as string | undefined);
});

// Preloaded: ⇧⌘N then typing at once must not lose the first keys to the focused terminal.
void import('./NewWorkSheet.svelte');

/** New work item sheet (FLOW §4.3): task, wip/ branch, Claude. */
export function newWorkItem(): void {
  ui.openSheet('work_new');
}

registerAction('work.new', newWorkItem);

/** Make this a work item (#502): `args.session_id` (sidebar row menu), else the focused session. */
registerAction('session.make_work', (args) => {
  const id = args?.session_id as string | undefined;
  const s = id ? sessions.get(id) : focusedSession();
  if (!s || !canMakeWorkItem(s)) return void toasts.info(t('Focus a Claude session that is in no work item'));
  ui.openSheet('make_work', { sessionId: s.id });
});
