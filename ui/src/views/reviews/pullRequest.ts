import type { CiCheck, Review } from '$lib/gen';
import { msg } from '$lib/i18n/index.svelte';
import { reviews } from '$lib/stores';
import { reviewKey } from '$lib/stores/reducers';

import type { WaitChip } from '../people/waiting';
import { waitingChip } from './nudge';

const ALL = { kind: 'all' } as const;

export const REVIEWER_STATE: Record<string, string> = {
  approved: msg('approved'),
  changes_requested: msg('changes requested'),
  commented: msg('commented'),
  pending: msg('pending'),
  dismissed: msg('dismissed'),
};

const rank = (c: CiCheck): number =>
  c.state === 'failure' || c.state === 'error' ? 0 : c.state === 'pending' ? 1 : 2;

export const checksFirst = (checks: readonly CiCheck[]): CiCheck[] =>
  [...checks].sort((a, b) => rank(a) - rank(b));

export function prWait(rv: Review, slaHours: number): WaitChip | null {
  const key = reviewKey(rv.ref);
  const item = [...reviews.items(ALL, 'authored'), ...reviews.items(ALL, 'review_requested')].find(
    (i) => reviewKey(i.review.ref) === key,
  );
  return item ? waitingChip(item, slaHours) : null;
}
