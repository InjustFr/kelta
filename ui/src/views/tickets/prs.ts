import { t } from '$lib/i18n/index.svelte';
import type { CiState, PrLink, ProjectId, ReviewKind } from '$lib/gen';
import { openExternal } from '$lib/ipc/commands';
import { reviews, toasts, ui } from '$lib/stores';
import { reviewKey, type LampLevel } from '$lib/stores/reducers';
import type { MenuItem } from '$lib/ui';

import { openView } from '../../shell/nav';
import { openContent } from '../work/nav';

const ALL = { kind: 'all' } as const;
const KINDS: ReviewKind[] = ['authored', 'review_requested'];

export function ensureReviews(): void {
  for (const kind of KINDS) {
    const l = reviews.list(ALL, kind);
    if (!l.data && !l.loading && !l.error) void reviews.load(ALL, kind);
  }
}

export function mainPr(prs: readonly PrLink[]): PrLink | null {
  return prs.find((p) => p.state === 'open') ?? prs[0] ?? null;
}

/** `!42` for a GitLab MR, `#42` otherwise. */
export function prLabel(pr: PrLink): string {
  return `${pr.url.includes('/merge_requests/') ? '!' : '#'}${pr.number}`;
}

export function ciLamp(ci: CiState): LampLevel {
  return ci === 'success' ? 'done' : ci === 'pending' ? 'working' : ci === 'none' ? 'none' : 'error';
}

export function reviewWord(pr: PrLink): string {
  if (pr.state === 'merged') return t('Merged');
  if (pr.state === 'closed') return t('Closed');
  if (pr.draft) return t('Draft');
  if (pr.review === 'approved') return t('Approved');
  if (pr.review === 'changes_requested') return t('Changes requested');
  return t('Review required');
}

export function openPr(pr: PrLink, projectId: ProjectId, browser = false): void {
  if (!browser && pr.account) {
    const review = { account: pr.account, repo: pr.repo, number: pr.number };
    const key = reviewKey(review);
    if (
      ui.view !== 'overview' &&
      [...KINDS, 'team' as const].some((k) =>
        reviews.items(ALL, k).some((i) => reviewKey(i.review.ref) === key),
      )
    ) {
      openView('reviews', key);
      return;
    }
    void openContent(projectId, { kind: 'review_detail', review });
    return;
  }
  openExternal({ url: pr.url }).catch((err) => toasts.error(err, t('Open in browser')));
}

export function prMenuItems(prs: readonly PrLink[]): MenuItem[] {
  return prs.map((p) => ({ id: p.url, label: `${prLabel(p)} ${p.title || p.repo}` }));
}

export function openPrs(
  key: string,
  prs: readonly PrLink[],
  projectId: ProjectId,
  browser: boolean,
): boolean {
  const [only] = prs;
  if (!only) toasts.info(t('No PR linked to {key}', { key }));
  else if (prs.length === 1) openPr(only, projectId, browser);
  return prs.length > 1;
}
