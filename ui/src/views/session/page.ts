import { t } from '$lib/i18n/index.svelte';
import { ui } from '$lib/stores';

import type { FooterKey } from '../../shell/KeyFooter.svelte';
import { stationsOf } from '../home/lanes';
import { isRunRow, type BaseRow } from '../home/rows';
import { doing } from '../work/phase';

export type StationState = 'passed' | 'now' | 'failed' | 'ahead';
export interface Station {
  title: string;
  state: StationState;
}

export function openPage(r: Pick<BaseRow, 'id' | 'key' | 'title'>): void {
  ui.page = { id: r.id, title: r.key ? `${r.key} ${r.title}` : r.title };
}

export function retryLabel(r: Pick<BaseRow, 'id' | 'run' | 'item'>): string {
  if (r.run && isRunRow(r))
    return r.run.phases[0]
      ? t('Restart from {phase}', { phase: r.run.phases[0] })
      : t('Restart from the start');
  const st = r.item?.state;
  return st?.kind === 'failed' ? t('Retry {step}', { step: doing(st.step) }) : t('Retry');
}

export const lastMessage = (
  full: string | null | undefined,
  preview: string | null | undefined,
): string | null => {
  const whole = full?.trim();
  return whole && (!preview || whole.startsWith(preview.replace(/…$/, ''))) ? whole : preview || null;
};

export function stations(r: Pick<BaseRow, 'state' | 'run' | 'item'>): Station[] {
  const { titles, at } = stationsOf(r);
  return titles.map((title, i) => ({
    title,
    state: i < at ? 'passed' : i > at ? 'ahead' : r.state === 'failed' ? 'failed' : 'now',
  }));
}

export const keepText = (n: number, others: readonly number[]): string =>
  others.length > 1
    ? t('Keep {n}, drop {a} and {b}', { n, a: others[0]!, b: others[1]! })
    : t('Keep {n}, drop {a}', { n, a: others[0] ?? '' });

export const failedNote = (n: number, reason: string, check?: string): string =>
  check
    ? t('Attempt {n} failed at {check}: {reason}', { n, check, reason })
    : t('Attempt {n} failed: {reason}', { n, reason });

export const compareKeys = (n: number): FooterKey[] => [
  { ids: ['compare.prev', 'compare.next'], label: t('Focus an attempt') },
  { ids: ['decision.choose.1', `decision.choose.${n}`], range: true, label: t('Select') },
  { ids: ['lane.open'], label: t('Open the diff') },
  { ids: ['lane.diff'], label: t('Diff against the selected one') },
  { ids: ['work.start'], label: t('Keep the selected attempt'), keep: true },
];
