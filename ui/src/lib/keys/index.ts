import { t } from '$lib/i18n/index.svelte';
import { dispatch, hasAction } from '$lib/actions';
import { clipboardRead } from '$lib/ipc/commands';
import { settings, toasts, tools, ui } from '$lib/stores';

import { KeyManager, type ExtraBinding } from './manager';

export {
  chordFromEvent,
  chordToString,
  codeToKeyName,
  eventCode,
  findConflicts,
  isReservedChord,
  keyNameToCode,
  matchChord,
  parseChord,
  type Chord,
  type Conflict,
  type Platform,
} from './chords';
export {
  contextFromEvent,
  effectiveBindings,
  effectiveChords,
  HINT_TABLE,
  isEditable,
  isWebviewDefault,
  KeyManager,
  type ExtraBinding,
  type HintGroup,
  type KeyContext,
  type KeyManagerOptions,
  type KeyResult,
  type PrefixHint,
} from './manager';

function toolBindings(): ExtraBinding[] {
  const out: ExtraBinding[] = [];
  const seen = new Set<string>();
  for (const slot of Object.values(tools.byProject)) {
    for (const tool of slot.data ?? []) {
      if (!tool.keybinding || seen.has(tool.id)) continue;
      seen.add(tool.id);
      out.push({ action: 'tools.open', chords: [tool.keybinding], args: { tool_id: tool.id } });
    }
  }
  return out;
}

export const keyManager = new KeyManager({
  keys: () => settings.value()?.keys ?? null,
  dispatch: (id, args) => dispatch(id, id === 'inbox.open' ? { chord: true } : args),
  hasAction: (id) => hasAction(id) && (!settings.hides(id) || id === 'work.start'),
  readClipboard: () => clipboardRead({ kind: 'clipboard' }),
  extraBindings: toolBindings,
  overlayAllows: (id) => ui.overlay === 'capture' && ui.sheets.length === 0 && id.startsWith('project.goto.'),
  onError: (err, id) => toasts.error(err, t('Action {id} failed', { id })),
});
