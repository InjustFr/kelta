import { t, tn } from '$lib/i18n/index.svelte';
import { tags } from '$lib/stores';

export interface ActiveFilter {
  id: string;
  label: string;
  clear: () => void;
}

export interface CountChip {
  id: string;
  label: string;
  n: number;
  title: string;
  dot?: string;
  avatar?: boolean;
}

export function commonFilters(
  text: string,
  clearText: () => void,
  tag: string | null = null,
  clearTag: () => void = () => {},
): ActiveFilter[] {
  const q = text.trim();
  const live = tags.live(tag);
  return [
    ...(q ? [{ id: 'text', label: `"${q}"`, clear: clearText }] : []),
    ...(live ? [{ id: 'tag', label: t('Tag: {name}', { name: live }), clear: clearTag }] : []),
  ];
}

export function noMatch(active: readonly ActiveFilter[]): string {
  return tn('No match: {n} filter on ({list}).', 'No match: {n} filters on ({list}).', active.length, {
    list: active.map((f) => f.label).join(', '),
  });
}

export function clearAll(active: readonly ActiveFilter[]): void {
  for (const f of active) f.clear();
}
