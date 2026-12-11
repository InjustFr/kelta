import { t } from '$lib/i18n/index.svelte';
import { ui } from '$lib/stores';

import { stationsOf } from '../home/lanes';
import { isRunRow, type BaseRow } from '../home/rows';
import { doing } from '../work/phase';

export type StationState = 'passed' | 'now' | 'failed' | 'ahead';
export interface Station {
  title: string;
  state: StationState;
}

const PAGE_KEY = 'kelta.page.v1';

interface SavedPage {
  id: string;
  title: string;
  term: boolean;
}

function readPage(): SavedPage | null {
  try {
    return JSON.parse(sessionStorage.getItem(PAGE_KEY) ?? 'null') as SavedPage | null;
  } catch {
    return null;
  }
}

/** The open page when this one was loaded: sessionStorage survives a reload, not a restart. */
export const pageAtLoad = readPage();

export function savePage(): void {
  try {
    if (ui.page) sessionStorage.setItem(PAGE_KEY, JSON.stringify({ ...ui.page, term: ui.pageTerm }));
    else sessionStorage.removeItem(PAGE_KEY);
  } catch {
    // storage unavailable: a reload opens on the Home list
  }
}

export function restorePage(): void {
  if (!pageAtLoad) return;
  ui.page = { id: pageAtLoad.id, title: pageAtLoad.title };
  ui.pageTerm = pageAtLoad.term;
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
