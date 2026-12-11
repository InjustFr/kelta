import { formatDate } from '$lib/i18n/index.svelte';
import type { ClaudeUsage, RateWindow, SessionInfo, WorkItem } from '$lib/gen';

export const CTX_AMBER = 85;

export const usd = (n: number): string => `$${n.toFixed(2)}`;

export const ctxHot = (u: ClaudeUsage): boolean => (u.context_pct ?? 0) > CTX_AMBER;

export function itemCost(item: WorkItem, all: readonly SessionInfo[]): number {
  return all
    .filter((s) => s.work_item_id === item.id)
    .reduce((sum, s) => sum + (s.claude?.usage?.unsaved_usd ?? 0), item.cost_usd);
}

export const overBudget = (cost: number, budget: number | null | undefined): boolean =>
  budget != null && cost > budget;

export function latestWindow(
  all: readonly SessionInfo[],
  key: 'five_hour' | 'seven_day',
  nowSec = Date.now() / 1000,
): RateWindow | null {
  let best: RateWindow | null = null;
  for (const s of all) {
    const w = s.claude?.usage?.[key];
    if (!w || w.resets_at <= nowSec) continue;
    if (
      !best ||
      w.resets_at > best.resets_at ||
      (w.resets_at === best.resets_at && w.used_percentage > best.used_percentage)
    )
      best = w;
  }
  return best;
}

export const clock = (resetsAt: number): string =>
  formatDate(resetsAt * 1000, { hour: '2-digit', minute: '2-digit' });
