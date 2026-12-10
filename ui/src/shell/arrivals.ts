import { t, tn } from '$lib/i18n/index.svelte';
import { toasts } from '$lib/stores';

import { DECISION_WORD, kindOf, type BaseRow, type DecisionKind } from '../views/home/rows';

const BURST_MS = 2_000;

function heardText(r: BaseRow): string {
  const kind = kindOf(r)!;
  const name = [r.key, r.title].filter(Boolean).join(' ');
  return kind === 'question'
    ? t('{label}: {why}', {
        label: t(DECISION_WORD.question),
        why: [r.session?.claude?.question?.question ?? name, r.project?.name].filter(Boolean).join(', '),
      })
    : t('{label}: {why}', { label: name, why: t(DECISION_WORD[kind]) });
}

export function arrivals(
  start = Date.now(),
  say: (text: string) => void = () => {},
): (queue: readonly BaseRow[], away: boolean, page: string | null, visible?: readonly string[]) => void {
  const seen = new Map<string, DecisionKind | null>();
  let last: { id: number; n: number } | null = null;
  let heard = { at: 0, n: 0 };
  return (queue, away, page, visible = []) => {
    const ids = new Set(queue.map((r) => r.id));
    for (const id of seen.keys()) if (!ids.has(id)) seen.delete(id);
    const fresh = queue.filter((r) => {
      const changed = seen.get(r.id) !== kindOf(r);
      seen.set(r.id, kindOf(r));
      return changed && r.since >= start;
    });
    if (!away && fresh.length) {
      const now = Date.now();
      const n = fresh.length + (now - heard.at < BURST_MS ? heard.n : 0);
      heard = { at: now, n };
      say(n === 1 ? heardText(fresh[0]!) : tn('{n} needs you', '{n} need you', n));
    }
    const shown = away
      ? fresh.filter((r) => r.id !== page && !(r.session && visible.includes(r.session.id)))
      : [];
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
