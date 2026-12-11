import type { Review, ReviewItem } from '$lib/gen';

import { waitChip, type WaitChip } from '../people/waiting';

const HOUR = 3600_000;
export const NUDGE_COOLDOWN_MS = 24 * HOUR;

const mentions = (r: Review): string[] => r.waiting_on.map((w) => `@${w}`);

export function waitingChip(item: ReviewItem, slaHours: number, now = Date.now()): WaitChip | null {
  const mine = item.review.kind !== 'review_requested';
  return waitChip(item.waiting, {
    slaHours: mine ? slaHours : undefined,
    fallbackSince: mine ? item.review.updated_at : undefined,
    now,
  });
}

export function nudgedRecently(r: Review, now = Date.now()): boolean {
  return !!r.nudged_at && now - Date.parse(r.nudged_at) < NUDGE_COOLDOWN_MS;
}

export function pingBody(template: string, r: Review): string {
  return template.replaceAll('{reviewers}', mentions(r).join(' '));
}
