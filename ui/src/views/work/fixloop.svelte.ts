// Feedback loop, rebase and push from the UI (FLOW §4.2, §4.4, §4.5): the `work.*` action handlers,
// their refusal / confirmation dialogs and toasts, and the `feedback.md` / `conflicts.md` briefs.
// Every handler takes `{ id }` and falls back to the focused tab's work item (palette).

import { t, tn } from '$lib/i18n/index.svelte';
import { registerAction, type ActionArgs } from '$lib/actions';
import type { Feedback, ProjectId, ReviewRef, SessionInfo, Toast, WorkItem, WorkItemId } from '$lib/gen';
import * as ipc from '$lib/ipc/commands';
import { isIpcError } from '$lib/ipc/transport';
import { activeTab } from '$lib/layout';
import { layout, projects, sessions, settings, toasts, ui, work } from '$lib/stores';

/** Reviewers of the last feedback read per item (label of "Re-request review from …"). */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once when a toast is built
const reviewersOf = new Map<WorkItemId, string[]>();

export const COMMIT_PROMPT =
  'Commit the uncommitted changes in this worktree with a clear message. Do not push.';

export interface DialogAction {
  label: string;
  /** Action id run through the registry; omitted = just close. */
  command?: string;
  args?: Record<string, unknown>;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
}

export interface WorkDialogProps {
  title: string;
  text: string;
  tone?: 'default' | 'danger';
  /** Last one is the primary (`⌘↵`). */
  actions: DialogAction[];
}

const FALLBACK_PROMPTS = {
  feedback: 'Address the review feedback in {file}. Do not push.',
  checks: 'Fix the failed checks listed in {file}. Do not push.',
  conflicts: 'Resolve the rebase conflicts listed in {file}. Do not push.',
};

/** `claude.prompt_templates.<key>` (rendered by `work_send` with `{file}`, `{onto}`, …). */
export function promptTemplate(key: keyof typeof FALLBACK_PROMPTS): string {
  return settings.value()?.claude.prompt_templates[key] ?? FALLBACK_PROMPTS[key];
}

export function openWorkDialog(p: WorkDialogProps): void {
  ui.openSheet('work_dialog', { ...p });
}

export function focusedWorkItem(): WorkItemId | null {
  const pid = projects.activeId;
  const l = pid ? layout.get(pid) : null;
  return (l && activeTab(l)?.work_item_id) ?? null;
}

function target(args: ActionArgs): WorkItem | null {
  const id = (args?.id as WorkItemId | undefined) ?? focusedWorkItem();
  const w = id ? work.get(id) : null;
  if (!w) toasts.info(t('Focus a work item first'));
  return w;
}

export function remoteOf(w: WorkItem): string {
  return projects.byId(w.project_id)?.repos.find((r) => r.id === w.repo_id)?.remote ?? 'origin';
}

export function prLabel(w: WorkItem): string {
  const n = w.pr_url?.match(/(\d+)\/?$/)?.[1];
  return n ? `#${n}` : t('the PR');
}

export function reasonOf(err: unknown): string {
  const d = isIpcError(err) ? err.detail : null;
  return d && typeof d === 'object' && !Array.isArray(d) && typeof d.reason === 'string' ? d.reason : '';
}

function done(w: WorkItem): WorkItem {
  work.upsert(w);
  void work.refreshStatus();
  return w;
}

function toast(level: Toast['level'], text: string, action: Toast['action'] = null): void {
  toasts.push({ level, text, action });
}

/** `Claude is working…` style refusals are warnings; anything else is an error toast. */
function refused(err: unknown, context: string, retry?: () => void): void {
  if (isIpcError(err, 'conflict')) toast('warn', err.message);
  else toasts.error(err, context, retry);
}

// ---- briefs ----------------------------------------------------------------------------------

export interface FeedbackEntry {
  key: string;
  kind: 'thread' | 'review' | 'check';
  /** Host thread id (threads only): remembered to resolve them later. */
  threadId: string | null;
  title: string;
  /** What the sheet shows (comments, summary, log tail). */
  text: string;
  /** What feedback.md gets under the title. */
  md: string;
  /** Last comment (threads; `null` when mine) or submission (reviews) time; `null` for checks. */
  at: string | null;
}

/** Ticked by default in the Fix sheet: failed checks always, threads and reviews newer than the
 *  watermark (`null`: never sent, all of them). Compared as instants: hosts format times differently. */
export function isNew(e: FeedbackEntry, feedbackAt: string | null | undefined): boolean {
  if (e.kind === 'check') return true;
  if (!e.at) return false;
  return !feedbackAt || Date.parse(e.at) > Date.parse(feedbackAt);
}

/** The watermark a send stores: the newest time over every entry shown, ticked or not. */
export function newestAt(entries: FeedbackEntry[]): string | null {
  let best: string | null = null;
  for (const e of entries) if (e.at && (!best || Date.parse(e.at) > Date.parse(best))) best = e.at;
  return best;
}

export function feedbackEntries(fb: Feedback): FeedbackEntry[] {
  return [
    ...fb.threads.map((th) => ({
      key: `t:${th.id}`,
      kind: 'thread' as const,
      threadId: th.id,
      title: th.path
        ? t('{author} on {path}', { author: th.author, path: `${th.path}${th.line ? `:${th.line}` : ''}` })
        : th.author,
      text: th.body_md.trim(),
      md: `${th.body_md.trim()}\n\n<${th.url}>`,
      at: th.last_comment_at ?? null,
    })),
    ...fb.reviews.map((r, i) => ({
      key: `r:${i}`,
      kind: 'review' as const,
      threadId: null,
      title:
        r.state === 'changes_requested'
          ? t('{author} (changes requested)', { author: r.author })
          : r.state === 'approved'
            ? t('{author} (approved)', { author: r.author })
            : r.author,
      text: r.body_md.trim(),
      md: r.body_md.trim(),
      at: r.submitted_at ?? null,
    })),
    ...fb.failed_checks.map((c) => ({
      key: `c:${c.name}`,
      kind: 'check' as const,
      threadId: null,
      title: c.name,
      text: c.log_tail?.trimEnd() ?? t('No log available.'),
      md: [c.url ? `<${c.url}>` : '', c.log_tail ? `\`\`\`text\n${c.log_tail.trimEnd()}\n\`\`\`` : '']
        .filter(Boolean)
        .join('\n\n'),
      at: null,
    })),
  ];
}

const SECTIONS: Record<FeedbackEntry['kind'], string> = {
  thread: 'Unresolved threads',
  review: 'Reviews',
  check: 'Failed checks',
};

/** Same layout as `Feedback::to_markdown` (MCP), restricted to the checked entries. */
export function feedbackMarkdown(entries: FeedbackEntry[]): string {
  let s = '# Review feedback\n';
  for (const kind of ['thread', 'review', 'check'] as const) {
    const part = entries.filter((e) => e.kind === kind);
    if (part.length === 0) continue;
    s += `\n## ${SECTIONS[kind]}\n`;
    for (const e of part) s += `\n### ${e.title}\n${e.md ? `\n${e.md}\n` : ''}`;
  }
  return s;
}

export function conflictsMarkdown(w: WorkItem): string {
  const r = w.rebase;
  if (!r) return '';
  const files = r.conflicts.map((f) => `- \`${f}\``).join('\n');
  return `# Rebase conflicts\n\nRebasing \`${w.branch}\` onto \`${r.onto}\` stopped at commit ${r.step} of ${r.total}.\n\n## Conflicted files\n\n${files || '- (none left: continue the rebase)'}\n`;
}

// ---- operations ------------------------------------------------------------------------------

export function rememberReviewers(id: WorkItemId, fb: Feedback): void {
  reviewersOf.set(id, fb.reviewers);
}

export async function rebase(w: WorkItem, onto: 'base' | 'remote_branch', noFetch = false): Promise<void> {
  try {
    const out = done(await ipc.workRebase({ id: w.id, op: { kind: 'start', onto, no_fetch: noFetch } }));
    const r = out.rebase;
    if (r && r.total > 0) {
      const n = r.conflicts.length;
      toast('warn', tn('Rebase stopped: {n} conflicted file.', 'Rebase stopped: {n} conflicted files.', n), {
        label: t('Ask Claude to resolve'),
        command: 'work.rebase_ask_claude',
        args: { id: w.id },
      });
    } else if (r) {
      toast('info', t('Rebased onto {onto}. Force push to update {pr}.', { onto: r.onto, pr: prLabel(w) }), {
        label: t('Force push…'),
        command: 'work.force_push',
        args: { id: w.id },
      });
    } else if (onto === 'remote_branch') {
      // FLOW §4.4: the remote's commits are in, now the normal rebase onto base follows.
      // shortcut: a remote rebase stopped on conflicts does not chain after Continue; the item then shows Behind.
      await rebase(w, 'base', noFetch);
    } else {
      toast('info', t('Rebased {branch}.', { branch: w.branch }));
    }
  } catch (err) {
    const reason = reasonOf(err);
    if (isIpcError(err, 'dirty')) {
      openWorkDialog({
        title: t('Rebase refused'),
        text: err.message,
        actions: [
          { label: t('Cancel'), variant: 'ghost' },
          { label: t('Open shell'), command: 'pane.split_down' },
          {
            label: t('Ask Claude to commit'),
            command: 'work.ask_commit',
            args: { id: w.id },
            variant: 'primary',
          },
        ],
      });
    } else if (reason === 'fetch_failed' && isIpcError(err)) {
      const detail = err.detail as { error?: string } | null;
      openWorkDialog({
        title: t('Fetch failed'),
        text: `${err.message}${detail?.error ? ` ${detail.error}` : ''}`,
        actions: [
          { label: t('Cancel'), variant: 'ghost' },
          {
            label: t('Rebase onto last fetched {base}', { base: w.base }),
            command: 'work.rebase_onto',
            args: { id: w.id, onto, no_fetch: true },
            variant: 'primary',
          },
        ],
      });
    } else {
      refused(err, t('Rebase'));
    }
  }
}

async function push(w: WorkItem, force: boolean): Promise<void> {
  try {
    done(await ipc.workPush({ id: w.id, force }));
    const who = reviewersOf.get(w.id) ?? [];
    toast(
      'info',
      force ? t('Force pushed {branch}.', { branch: w.branch }) : t('Pushed {branch}.', { branch: w.branch }),
      w.pr_url
        ? {
            label: who.length
              ? t('Re-request review from {who}', { who: who.join(', ') })
              : t('Re-request review'),
            command: 'work.rerequest_review',
            args: { id: w.id },
          }
        : null,
    );
  } catch (err) {
    const reason = reasonOf(err);
    if (reason === 'non_fast_forward' && isIpcError(err)) {
      toast('warn', err.message, {
        label: t('Rebase'),
        command: 'work.rebase_onto',
        args: { id: w.id, onto: 'remote_branch' },
      });
    } else if (reason === 'lease_rejected' && isIpcError(err)) {
      toast('error', err.message, { label: t('Fetch and show'), command: 'work.show', args: { id: w.id } });
    } else {
      refused(err, force ? t('Force push') : t('Push'));
    }
  }
}

/** The item's live Claude session, or null. */
export function liveClaude(id: WorkItemId): SessionInfo | null {
  return (
    sessions.all.find((s) => s.work_item_id === id && s.kind.type === 'claude' && s.lifecycle === 'live') ??
    null
  );
}

/** Hooks report `c` and it is not idle: `work_send` holds a prompt until its next `Stop`. */
export const claudeBusy = (c: SessionInfo): boolean =>
  c.status_source === 'hook' && !['done', 'waiting_user'].includes(c.status);

/** A live Claude core cannot paste into now: `work_send` holds the prompt until its `Stop` (hooks,
 * busy) or copies it (hooks inactive), and core toasts that itself. */
export function sendDeferred(id: WorkItemId): boolean {
  const c = liveClaude(id);
  return !!c && (c.status_source !== 'hook' || claudeBusy(c));
}

/** Sends a prompt to the item's Claude; errors become toasts. */
export async function sendToClaude(
  w: WorkItem,
  prompt: string,
  files: { name: string; content: string }[] = [],
  sent = t('Sent to Claude.'),
  label = t('Send to Claude'),
  retry?: () => void,
): Promise<boolean> {
  const deferred = sendDeferred(w.id);
  try {
    done(await ipc.workSend({ id: w.id, prompt, files, threads: null }));
    if (!deferred) toast('info', sent);
    return true;
  } catch (err) {
    refused(err, label, retry);
    return false;
  }
}

export async function disarmMerge(item: WorkItem): Promise<void> {
  try {
    work.upsert(await ipc.workDisarmMerge({ id: item.id }));
  } catch (err) {
    toasts.error(err, t('Cancel the merge'));
  }
}

export async function armMerge(item: WorkItem, label: string, deploy?: boolean): Promise<void> {
  const method = settings.value(item.project_id)?.work.pr.merge_method ?? 'squash';
  try {
    work.upsert(await ipc.workArmMerge({ id: item.id, method, deploy }));
  } catch (err) {
    toasts.error(err, label);
    return;
  }
  toasts.undoable(
    t('{name}: merges when ready, then finishes', { name: item.ticket?.key ?? item.branch }),
    () => void disarmMerge(item),
    undefined,
    t('Cancel the merge'),
  );
}

/** Work item owning a PR, adopting a PR made outside Kelta first (FLOW §3.3 `f`). */
async function itemForReview(review: ReviewRef, projectId: ProjectId): Promise<WorkItem | null> {
  try {
    const plan = await ipc.workPlan({ project_id: projectId, source: { kind: 'review', review } });
    if (plan.existing)
      return work.get(plan.existing) ?? work.upsert(await ipc.workResume({ id: plan.existing }));
    if (!plan.adopt_pr) {
      toasts.warn(t('Fix with Claude needs your own pull request.'));
      return null;
    }
    return work.upsert(await ipc.workStart({ plan }));
  } catch (err) {
    toasts.error(err, t('Fix with Claude'));
    return null;
  }
}

/** Checks failed's primary (FLOW §4.2): the failed checks only, straight to the item's Claude. */
export async function fixChecks(w: WorkItem): Promise<void> {
  let checks: FeedbackEntry[];
  try {
    checks = feedbackEntries(await ipc.workFeedback({ id: w.id })).filter((e) => e.kind === 'check');
  } catch (err) {
    toasts.error(err, t('Send failures to Claude'));
    return;
  }
  if (checks.length === 0) {
    toast('info', t('No failed check on {pr} any more.', { pr: prLabel(w) }));
    return;
  }
  const n = checks.length;
  await sendToClaude(
    w,
    promptTemplate('checks'),
    [{ name: 'feedback.md', content: feedbackMarkdown(checks) }],
    tn('Sent {n} failed check to Claude.', 'Sent {n} failed checks to Claude.', n),
    t('Send failures to Claude'),
  );
}

// ---- registry --------------------------------------------------------------------------------

export function fixItem(w: WorkItem): void {
  if (!w.pr_url) toasts.info(t('Fix with Claude needs a pull request. Ship first.'));
  else ui.openSheet('fix', { id: w.id });
}

// Fix with Claude on a PR of the reviews list: adopts a PR made outside Kelta first.
registerAction('work.fix_pr', async (args) => {
  const review = args?.review as ReviewRef | undefined;
  const w = review ? await itemForReview(review, args?.project_id as ProjectId) : null;
  if (w) fixItem(w);
});

export const pushItem = (w: WorkItem): Promise<void> => push(w, false);

export function forcePushItem(w: WorkItem): void {
  const sha = w.rebase?.remote_sha;
  if (!sha) {
    toast('warn', t('Force push is only offered to rewrite your own rebased commits.'));
    return;
  }
  const remote = remoteOf(w);
  openWorkDialog({
    title: t('Force push'),
    tone: 'danger',
    text: t('Rewrites {branch} on {remote} ({pr}). The lease checks {remote} is still at {sha}.', {
      branch: w.branch,
      remote,
      pr: prLabel(w),
      sha: sha.slice(0, 7),
    }),
    actions: [
      { label: t('Cancel'), variant: 'ghost' },
      { label: t('Force push'), command: 'work.force_push.confirmed', args: { id: w.id }, variant: 'danger' },
    ],
  });
}

registerAction('work.force_push', (args) => {
  const w = target(args);
  if (w) forcePushItem(w);
});

// Reached only from the confirmation dialog above (not in the catalog, never bulk).
registerAction('work.force_push.confirmed', async (args) => {
  const w = target(args);
  if (w) await push(w, true);
});

registerAction('work.rebase_onto', async (args) => {
  const w = target(args);
  if (w) await rebase(w, args?.onto === 'remote_branch' ? 'remote_branch' : 'base', args?.no_fetch === true);
});

export async function rebaseStep(w: WorkItem, kind: 'continue' | 'abort'): Promise<void> {
  try {
    const out = done(await ipc.workRebase({ id: w.id, op: { kind } }));
    if (kind === 'abort') toast('info', t('Rebase aborted.'));
    else if (out.rebase && out.rebase.total > 0)
      toast('warn', t('Rebase still stopped: resolve the conflicts first.'));
    else toast('info', out.rebase ? t('Rebase done. Force push to update the PR.') : t('Rebase done.'));
  } catch (err) {
    refused(err, kind === 'abort' ? t('Abort rebase') : t('Continue rebase'));
  }
}

export async function openConflicts(w: WorkItem): Promise<void> {
  const files = w.rebase?.conflicts ?? [];
  if (files.length === 0) return;
  // shortcut: one `:edit` per file (first one shown last) instead of `:args`; add an nvim `:args`
  // RPC if buffer-list navigation is not enough.
  try {
    for (const f of [...files].reverse()) {
      await ipc.editorOpen({ target: { kind: 'work_item', id: w.id }, path: f, line: null });
    }
  } catch (err) {
    toasts.error(err, t('Open conflicts in nvim'));
  }
}

export async function askClaudeToResolve(w: WorkItem): Promise<void> {
  if (!w.rebase) return;
  await sendToClaude(w, promptTemplate('conflicts'), [
    { name: 'conflicts.md', content: conflictsMarkdown(w) },
  ]);
}

registerAction('work.rebase_ask_claude', (args) => {
  const w = target(args);
  return w ? askClaudeToResolve(w) : undefined;
});

registerAction('work.ask_commit', async (args) => {
  const w = target(args);
  if (w) await sendToClaude(w, COMMIT_PROMPT);
});

registerAction('work.rerequest_review', async (args) => {
  const w = target(args);
  if (!w) return;
  try {
    const who = await ipc.workRerequestReview({ id: w.id });
    const fresh = work.get(w.id) ?? w;
    toast(
      'info',
      t('Asked {who} to review again.', { who: who.join(', ') }),
      fresh.sent_threads?.length
        ? { label: t('Resolve sent threads'), command: 'work.resolve_threads', args: { id: w.id } }
        : null,
    );
  } catch (err) {
    toasts.error(err, t('Re-request review'));
  }
});

registerAction('work.resolve_threads', async (args) => {
  const w = target(args);
  if (!w) return;
  const n = w.sent_threads?.length ?? 0;
  try {
    done(await ipc.workResolveSentThreads({ id: w.id }));
    toast('info', tn('Resolved {n} thread.', 'Resolved {n} threads.', n));
  } catch (err) {
    toasts.error(err, t('Resolve sent threads'));
  }
});

// Lease rejected: the push already fetched; show the item and its fresh status.
registerAction('work.show', async (args) => {
  const w = target(args);
  if (!w) return;
  try {
    done(await ipc.workResume({ id: w.id }));
  } catch (err) {
    toasts.error(err, t('Show work item'));
  }
});
