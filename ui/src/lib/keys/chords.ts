import { currentPlatform } from '$lib/ui/format';
import { macKeymap } from '$lib/ui/keymap.svelte';

export type Platform = 'macos' | 'linux';

export interface Chord {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  code: string;
}

export interface Conflict {
  chord: string;
  actions: string[];
  reserved: boolean;
}

const MODIFIER_NAMES: Record<string, 'ctrl' | 'alt' | 'shift' | 'meta' | 'mod'> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  opt: 'alt',
  option: 'alt',
  shift: 'shift',
  cmd: 'meta',
  command: 'meta',
  meta: 'meta',
  super: 'meta',
  win: 'meta',
  mod: 'mod',
};

const NAMED_CODES: Record<string, string> = {
  enter: 'Enter',
  return: 'Enter',
  space: 'Space',
  tab: 'Tab',
  escape: 'Escape',
  esc: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  ',': 'Comma',
  comma: 'Comma',
  '.': 'Period',
  period: 'Period',
  '/': 'Slash',
  slash: 'Slash',
  '\\': 'Backslash',
  backslash: 'Backslash',
  ';': 'Semicolon',
  semicolon: 'Semicolon',
  "'": 'Quote',
  quote: 'Quote',
  '`': 'Backquote',
  backquote: 'Backquote',
  '-': 'Minus',
  minus: 'Minus',
  '=': 'Equal',
  equal: 'Equal',
  plus: 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
};

const CODE_NAMES: Record<string, string> = {
  Enter: 'enter',
  Space: 'space',
  Tab: 'tab',
  Escape: 'escape',
  Backspace: 'backspace',
  Delete: 'delete',
  Insert: 'insert',
  Home: 'home',
  End: 'end',
  PageUp: 'pageup',
  PageDown: 'pagedown',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
};

export function keyNameToCode(name: string): string | null {
  const n = name.toLowerCase();
  if (/^[a-z]$/.test(n)) return `Key${n.toUpperCase()}`;
  if (/^[0-9]$/.test(n)) return `Digit${n}`;
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(n)) return n.toUpperCase();
  return NAMED_CODES[n] ?? null;
}

export function codeToKeyName(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code.toLowerCase();
  return CODE_NAMES[code] ?? code.toLowerCase();
}

export function parseChord(text: string, platform: Platform = currentPlatform()): Chord | null {
  const raw = text.trim().toLowerCase();
  if (raw === '') return null;
  const parts = raw.split('+').map((p) => p.trim());
  if (parts.some((p) => p === '')) return null;
  const chord: Chord = { ctrl: false, alt: false, shift: false, meta: false, code: '' };
  for (const [i, part] of parts.entries()) {
    const mod = MODIFIER_NAMES[part];
    const isLast = i === parts.length - 1;
    if (mod) {
      if (isLast) return null;
      if (mod === 'mod') {
        if (macKeymap(platform)) chord.meta = true;
        else chord.ctrl = true;
      } else chord[mod] = true;
      continue;
    }
    if (!isLast) return null;
    const code = keyNameToCode(part);
    if (!code) return null;
    chord.code = code;
  }
  return chord.code ? chord : null;
}

export function chordToString(chord: Chord): string {
  const mods = [
    chord.ctrl ? 'ctrl' : '',
    chord.alt ? 'alt' : '',
    chord.shift ? 'shift' : '',
    chord.meta ? 'meta' : '',
  ].filter(Boolean);
  return [...mods, codeToKeyName(chord.code)].join('+');
}

const layoutChars = new Map<string, string>();

export function eventCode(
  event: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'> & {
    getModifierState?: (key: string) => boolean;
  },
): string {
  const key = event.key ?? '';
  if (!event.code) return key.length === 1 ? (keyNameToCode(key) ?? '') : '';
  const name = codeToKeyName(event.code);
  if (name.length !== 1 || /[0-9]/.test(name)) return event.code;
  const plain =
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.metaKey &&
    !event.getModifierState?.('AltGraph');
  if (plain && key.length === 1) layoutChars.set(event.code, key.toLowerCase());
  // Ctrl/Shift only change a letter's case; macOS Option composes another character.
  const letter = /^[a-z]$/i.test(key) && !(event.altKey && currentPlatform() === 'macos');
  const char = letter
    ? key.toLowerCase()
    : (layoutChars.get(event.code) ?? (!event.shiftKey && !event.altKey ? key : ''));
  const code = keyNameToCode(char);
  return code && !code.startsWith('Digit') ? code : event.code;
}

export function matchChord(chord: Chord, event: KeyboardEvent): boolean {
  return (
    eventCode(event) === chord.code &&
    event.ctrlKey === chord.ctrl &&
    event.altKey === chord.alt &&
    event.shiftKey === chord.shift &&
    event.metaKey === chord.meta
  );
}

export function chordFromEvent(event: KeyboardEvent): Chord | null {
  const code = eventCode(event);
  if (code === '' || /^(Control|Alt|Shift|Meta|OS)(Left|Right)$/.test(code)) return null;
  return { ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey, code };
}

export function isReservedChord(
  chord: Chord,
  reserved: readonly string[],
  platform: Platform = currentPlatform(),
): boolean {
  if (macKeymap(platform) && chord.meta) return false;
  for (const entry of reserved) {
    const e = entry.trim().toLowerCase();
    switch (e) {
      case 'ctrl+<letter>':
        if (chord.ctrl && !chord.alt && !chord.shift && !chord.meta && /^Key[A-Z]$/.test(chord.code))
          return true;
        break;
      case 'alt+*':
        if (chord.alt && !(chord.ctrl && chord.shift)) return true;
        break;
      case 'meta+*':
      case 'super+*':
        if (chord.meta) return true;
        break;
      case 'ctrl+alt+*':
        if (chord.ctrl && chord.alt && !chord.shift) return true;
        break;
      default: {
        const parsed = parseChord(e, platform);
        if (parsed && chordToString(parsed) === chordToString(chord)) return true;
      }
    }
  }
  return false;
}

export function findConflicts(
  bindings: Record<string, readonly string[]>,
  reserved: readonly string[],
  opts: { platform?: Platform } = {},
): Conflict[] {
  const platform = opts.platform ?? currentPlatform();
  const byChord = new Map<string, { chord: Chord; actions: string[] }>();
  for (const [action, chords] of Object.entries(bindings)) {
    for (const text of chords) {
      const chord = parseChord(text, platform);
      if (!chord) continue;
      const key = chordToString(chord);
      const slot = byChord.get(key) ?? { chord, actions: [] };
      if (!slot.actions.includes(action)) slot.actions.push(action);
      byChord.set(key, slot);
    }
  }
  const out: Conflict[] = [];
  for (const [key, { chord, actions }] of byChord) {
    const isReserved = isReservedChord(chord, reserved, platform);
    if (actions.length > 1 || isReserved) out.push({ chord: key, actions, reserved: isReserved });
  }
  return out;
}
