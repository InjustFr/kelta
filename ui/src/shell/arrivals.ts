import { t, tn } from '$lib/i18n/index.svelte';
import { toasts } from '$lib/stores';

import { answerKey, DECISION_WORD, kindOf, type BaseRow } from '../views/home/rows';

export function arrivals(
  start = Date.now(),
): (queue: readonly BaseRow[], away: boolean, page: string | null) => void {
  const seen = new Set<string>();
  let last: { id: number; n: number } | null = null;
  return (queue, away, page) => {
    const fresh = queue.filter((r) => r.since >= start && !seen.has(answerKey(r)));
    for (const r of fresh) seen.add(answerKey(r));
    const shown = away ? fresh.filter((r) => r.id !== page) : [];
    if (!shown.length) return;
    const lastId = last?.id;
    const up = last && toasts.list.some((e) => e.id === lastId) ? last : null;
    if (up) toasts.dismiss(up.id);
    const n = shown.length + (up?.n ?? 0);
    const r = shown[0]!;
    const one = n === 1;
    last = {
      n,
      id: toasts.push({
        level: 'info',
        text: one
          ? t('{label}: {why}', {
              label: t(DECISION_WORD[kindOf(r)!]),
              why: [r.key, r.title].filter(Boolean).join(' '),
            })
          : tn('{n} needs you', '{n} need you', n),
        action: one
          ? { label: t('Open'), command: 'decision.open', args: { id: r.id } }
          : { label: t('Open'), command: 'overview.open', args: null },
      }),
    };
  };
}
