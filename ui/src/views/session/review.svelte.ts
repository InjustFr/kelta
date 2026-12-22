import { SvelteSet } from 'svelte/reactivity';

import type { WorkItem, WorkItemId } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';
import type { RunState } from '$lib/state';
import { reviews, work } from '$lib/stores';
import { reviewKey } from '$lib/stores/reducers';

import type { FooterKey } from '../../shell/KeyFooter.svelte';
import { sendToClaude } from '../work/fixloop.svelte';
import { prOf } from '../work/live';
import { shipState, type ShipState } from '../work/phase';

export interface DiffRow {
  kind: 'hunk' | 'add' | 'del' | 'ctx';
  text: string;
  line: number | null;
}

export interface LineComment {
  path: string;
  line: number;
  body: string;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function rowsOf(text: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let cur = 0;
  for (const l of text.split('\n')) {
    const h = HUNK.exec(l);
    if (h) {
      cur = Number(h[2]);
      rows.push({ kind: 'hunk', text: l, line: null });
    } else if (l.startsWith('+')) {
      rows.push({ kind: 'add', text: l.slice(1), line: cur });
      cur += 1;
    } else if (l.startsWith('-')) {
      rows.push({ kind: 'del', text: l.slice(1), line: null });
    } else if (l.startsWith(' ')) {
      rows.push({ kind: 'ctx', text: l.slice(1), line: cur });
      cur += 1;
    }
  }
  return rows;
}

export function requestMessage(comments: readonly LineComment[], text: string): string {
  const notes = comments.length
    ? [
        'Review notes:',
        ...comments.map((c) => `- @${c.path}#L${c.line} — ${c.body.trim().replace(/\n/g, ' ')}`),
      ].join('\n')
    : '';
  return [notes, text.trim()].filter(Boolean).join('\n\n');
}

export const reviewing = (item: WorkItem | null, phase: RunState): boolean =>
  !!item &&
  item.kind !== 'review' &&
  item.state.kind === 'pr_open' &&
  (item.auto_finish || phase === 'turn' || phase === 'finished');

export const shipOf = (item: WorkItem): ShipState => {
  const pr = prOf(item);
  return pr ? shipState(pr) : 'checks_running';
};

export function shipBlock(item: WorkItem, state: ShipState = shipOf(item)): string | null {
  if (state === 'checks_failed') return t('Checks failed');
  if (state === 'conflicts') return t('Conflicts with {base}', { base: item.base });
  return null;
}

export function mergingWord(item: WorkItem): string {
  const pr = prOf(item);
  const pending = pr
    ? reviews.details[reviewKey(pr.ref)]?.data?.checks.find((c) => c.state === 'pending')?.name
    : undefined;
  if (pr?.ci === 'success') return t('Merging now');
  return pending ? t('Merging when {check} passes', { check: pending }) : t('Merging when CI passes');
}

export const reviewKeys = (armed: boolean, approve = true): FooterKey[] => [
  ...(armed
    ? [{ ids: ['page.undo'], label: t('Cancel the merge'), keep: true }]
    : approve
      ? [{ ids: ['lane.approve'], keep: true }]
      : []),
  { ids: ['diff.prev_file', 'diff.next_file'], label: t('File') },
  { ids: ['lane.prev', 'lane.next'], label: t('Line') },
  { ids: ['diff.prev_hunk', 'diff.next_hunk'], label: t('Hunk') },
  { ids: ['diff.comment'], keep: true },
  { ids: ['diff.viewed'] },
];

export class ReviewDraft {
  comments = $state<LineComment[]>([]);
  text = $state('');
  at = $state(0);
  focus = $state(1);
  note = $state('');
  noteAt = '';
  scroll = 0;
  readonly viewed = new SvelteSet<string>();
  private head: string | null = null;

  constructor(readonly id: WorkItemId) {}

  syncHead(sha: string | undefined): void {
    if (!sha) return;
    if (this.head && sha !== this.head) {
      this.at = 0;
      this.focus = 1;
      this.note = '';
      this.noteAt = '';
      this.scroll = 0;
      this.viewed.clear();
    }
    this.head = sha;
  }

  async send(): Promise<boolean> {
    const w = work.get(this.id);
    const prompt = requestMessage(this.comments, this.text);
    if (!w || !prompt) return false;
    const ok = await sendToClaude(
      w,
      prompt,
      [],
      t('Sent back to Claude.'),
      t('Send back to Claude'),
      () => void this.send(),
    );
    if (ok) {
      this.comments = [];
      this.text = '';
    }
    return ok;
  }
}

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- written inside a $derived, which a SvelteMap forbids
const drafts = new Map<WorkItemId, ReviewDraft>();

export function draftFor(id: WorkItemId): ReviewDraft {
  let d = drafts.get(id);
  if (!d) drafts.set(id, (d = new ReviewDraft(id)));
  return d;
}
