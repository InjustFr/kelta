import type { OptionAsMeta, ShiftEnter } from '$lib/gen';

export function resolveShiftEnter(
  map: Readonly<Record<string, ShiftEnter>> | undefined,
  kind: string,
): ShiftEnter {
  return map?.[kind] ?? map?.default ?? 'passthrough';
}

export function shiftEnterSequence(mode: ShiftEnter): string | null {
  switch (mode) {
    case 'esc-cr':
      return '\x1b\r';
    case 'newline':
      return '\n';
    case 'passthrough':
      return null;
  }
}

export function isShiftEnter(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
): boolean {
  return e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey;
}

export function shiftEnterFor(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
  map: Readonly<Record<string, ShiftEnter>> | undefined,
  kind: string,
): string | null {
  return isShiftEnter(e) ? shiftEnterSequence(resolveShiftEnter(map, kind)) : null;
}

const PUNCTUATION: Record<string, string> = {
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
  Space: ' ',
};

export function baseCharacter(code: string, shift: boolean): string | null {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return shift ? letter[1]! : letter[1]!.toLowerCase();
  if (shift) return null;
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return digit[1]!;
  return PUNCTUATION[code] ?? null;
}

/** `macOptionIsMeta` for xterm: only `both` can be expressed natively. */
export function macOptionIsMeta(mode: OptionAsMeta): boolean {
  return mode === 'both';
}

export function optionMetaSequence(
  e: Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
  mode: OptionAsMeta,
  leftOptionDown: boolean,
  rightOptionDown: boolean,
): string | null {
  if (mode !== 'left' && mode !== 'right') return null;
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  const metaHeld = mode === 'left' ? leftOptionDown : rightOptionDown;
  if (!metaHeld) return null;
  const ch = baseCharacter(e.code, e.shiftKey);
  return ch === null ? null : `\x1b${ch}`;
}

/**
 * macOS text-editing keys as Ghostty/Terminal.app send them: Option+←/→ word moves (`ESC b/f`),
 * Cmd+←/→ line start/end (`^A`/`^E`), Cmd+⌫ kill line (`^U`). Null for anything else, including
 * extra modifiers. The caller applies it with the macOS keymap (macOS, or Linux with `keys.linux_modifier = "super"`).
 */
export function macTextEditSequence(
  e: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
): string | null {
  if (e.ctrlKey || e.shiftKey || e.altKey === e.metaKey) return null;
  if (e.altKey) return e.key === 'ArrowLeft' ? '\x1bb' : e.key === 'ArrowRight' ? '\x1bf' : null;
  return e.key === 'ArrowLeft'
    ? '\x01'
    : e.key === 'ArrowRight'
      ? '\x05'
      : e.key === 'Backspace'
        ? '\x15'
        : null;
}
