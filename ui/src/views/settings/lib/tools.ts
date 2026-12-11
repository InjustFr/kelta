import { t } from '$lib/i18n/index.svelte';
import { ACTIONS, RESERVED_CHORDS } from '$lib/gen/actions';
import { findConflicts } from '$lib/keys';
import { formatChord } from '$lib/ui/format';

import { slugify, uniqueId } from './accounts';

export function splitArgv(line: string): string[] | null {
  const out: string[] = [];
  let cur: string | null = null;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote === "'") {
      if (c === "'") quote = null;
      else cur = (cur ?? '') + c;
    } else if (c === '\\' && i + 1 < line.length && (quote === null || /["\\$`]/.test(line[i + 1]!))) {
      cur = (cur ?? '') + line[++i];
    } else if (quote === '"') {
      if (c === '"') quote = null;
      else cur = (cur ?? '') + c;
    } else if (c === '"' || c === "'") {
      quote = c;
      cur ??= '';
    } else if (/\s/.test(c)) {
      if (cur !== null) out.push(cur);
      cur = null;
    } else {
      cur = (cur ?? '') + c;
    }
  }
  if (quote) return null;
  if (cur !== null) out.push(cur);
  return out;
}

export function uniqueToolId(name: string, taken: readonly string[]): string {
  return uniqueId(slugify(name) || 'tool', taken);
}

export function toolKeyConflict(
  chord: string,
  selfId: string,
  bindings: Record<string, readonly string[]>,
  tools: readonly { id: string; label: string; keybinding?: string | null }[],
  platform: 'macos' | 'linux',
): string | null {
  const self = `tool:${selfId}`;
  const next: Record<string, readonly string[]> = { ...bindings };
  for (const t of tools) if (t.keybinding && t.id !== selfId) next[`tool:${t.id}`] = [t.keybinding];
  next[self] = [chord];
  const hit = findConflicts(next, RESERVED_CHORDS, { platform }).find((c) => c.actions.includes(self));
  if (!hit) return null;
  const keys = formatChord(chord, platform).join('');
  const other = hit.actions.find((a) => a !== self);
  if (!other) return t("{keys} is reserved for terminal programs; this tool's key will not work", { keys });
  const label = other.startsWith('tool:')
    ? tools.find((x) => `tool:${x.id}` === other)?.label
    : ACTIONS.find((a) => a.id === other)?.label;
  return t('{keys} is already "{action}"; this tool\'s key will not work', {
    keys,
    action: label ? t(label) : other,
  });
}
