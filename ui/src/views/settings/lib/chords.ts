import { msg } from '$lib/i18n/index.svelte';
import { ACTIONS, type ActionMeta } from '$lib/gen/actions';
import { eventCode } from '$lib/keys/chords';
import { fold } from '$lib/text';
import { macKeymap } from '$lib/ui/keymap.svelte';

export type Platform = 'macos' | 'linux';

const CODE_NAMES: Record<string, string> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  PageUp: 'pageup',
  PageDown: 'pagedown',
  Home: 'home',
  End: 'end',
  Enter: 'enter',
  NumpadEnter: 'enter',
  Space: 'space',
  Tab: 'tab',
  Backspace: 'backspace',
  Delete: 'delete',
  Escape: 'escape',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};

const MODIFIER_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
]);

export function keyName(code: string): string | null {
  if (MODIFIER_CODES.has(code)) return null;
  if (CODE_NAMES[code]) return CODE_NAMES[code]!;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return code.slice(6);
  if (/^F\d{1,2}$/.test(code)) return code.toLowerCase();
  return null;
}

export interface ChordEvent {
  code: string;
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  getModifierState?: (key: string) => boolean;
}

export function chordFromEvent(e: ChordEvent): string | null {
  const key = keyName(eventCode(e));
  if (!key) return null;
  const parts: string[] = [];
  if (e.metaKey) parts.push('cmd');
  if (e.ctrlKey) parts.push('ctrl');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey) parts.push('shift');
  parts.push(key);
  return parts.join('+');
}

export function normalizeChord(chord: string): string {
  const parts = chord
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  const key = parts.pop() ?? '';
  const mods = new Set(
    parts.map((p) => (p === 'opt' || p === 'option' ? 'alt' : p === 'meta' || p === 'super' ? 'cmd' : p)),
  );
  const order = ['cmd', 'ctrl', 'alt', 'shift', 'mod'];
  return [...order.filter((m) => mods.has(m)), key].join('+');
}

export function defaultChords(meta: ActionMeta, platform: Platform): readonly string[] {
  return macKeymap(platform) ? meta.mac : meta.linux;
}

export function effectiveBindings(
  overrides: Record<string, readonly string[]> | undefined,
  platform: Platform,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const a of ACTIONS) out[a.id] = [...(overrides?.[a.id] ?? defaultChords(a, platform))];
  for (const [id, chords] of Object.entries(overrides ?? {})) if (!(id in out)) out[id] = [...chords];
  return out;
}

export interface BindingConflict {
  chord: string;
  actions: string[];
  reserved: boolean;
}

export function duplicateChords(bindings: Record<string, readonly string[]>): BindingConflict[] {
  const byChord = new Map<string, string[]>();
  for (const [action, chords] of Object.entries(bindings)) {
    for (const c of chords) {
      const k = normalizeChord(c);
      byChord.set(k, [...(byChord.get(k) ?? []), action]);
    }
  }
  return [...byChord.entries()]
    .filter(([, actions]) => actions.length > 1)
    .map(([chord, actions]) => ({ chord, actions, reserved: false }));
}

export type KeyArea = 'app' | 'home' | 'projects' | 'panes' | 'tickets' | 'terminal' | 'work';

export const KEY_AREAS: readonly { id: KeyArea; label: string }[] = [
  { id: 'app', label: msg('App') },
  { id: 'home', label: msg('Home and work pages') },
  { id: 'projects', label: msg('Projects') },
  { id: 'panes', label: msg('Tabs & panes') },
  { id: 'tickets', label: msg('Tickets & reviews') },
  { id: 'terminal', label: msg('Terminal') },
  { id: 'work', label: msg('Work') },
];

const AREA_OF: Record<string, KeyArea> = {
  project: 'projects',
  tool: 'projects',
  tab: 'panes',
  pane: 'panes',
  session: 'panes',
  tickets: 'tickets',
  reviews: 'tickets',
  terminal: 'terminal',
  work: 'work',
  editor: 'work',
  lane: 'home',
  decision: 'home',
  page: 'home',
};

export function actionArea(id: string): KeyArea {
  return AREA_OF[id.split('.')[0]!] ?? 'app';
}

export function matchesText(query: string, label: string, id: string): boolean {
  const q = fold(query.trim());
  return q === '' || fold(label).includes(q) || fold(id).includes(q);
}

export interface KeyPress {
  chord: string;
  keys: readonly string[];
}

export function prefixCandidates(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey'>,
): string[] {
  if (e.metaKey || e.ctrlKey || e.altKey) return [];
  const digit = /^Digit([0-9])$/.exec(e.code)?.[1];
  return [
    e.key,
    ...(e.shiftKey && /^[A-Z]$/.test(e.key) ? [e.key.toLowerCase()] : []),
    ...(digit ? [digit] : []),
  ];
}

export function matchesPress(press: KeyPress, chords: readonly string[], prefixKey: string | null): boolean {
  const c = normalizeChord(press.chord);
  return (
    chords.some((x) => normalizeChord(x) === c) || (prefixKey !== null && press.keys.includes(prefixKey))
  );
}

export function actionsOn(
  bindings: Record<string, readonly string[]>,
  chord: string,
  except: string,
): string[] {
  const c = normalizeChord(chord);
  return Object.entries(bindings)
    .filter(([id, chords]) => id !== except && chords.some((x) => normalizeChord(x) === c))
    .map(([id]) => id);
}

export interface Snippet {
  id: 'hyprland' | 'sway' | 'gnome' | 'macos';
  label: string;
  lines: string[];
}

export const TOGGLE_SNIPPETS: readonly Snippet[] = [
  {
    id: 'hyprland',
    label: 'Hyprland',
    lines: [
      'bind = SUPER, K, exec, kelta-ctl toggle',
      'windowrulev2 = workspace 2, class:^(dev.kelta.Kelta)$',
    ],
  },
  {
    id: 'sway',
    label: 'Sway',
    lines: [
      'bindsym $mod+k exec kelta-ctl toggle',
      'for_window [app_id="dev.kelta.Kelta"] move to workspace 2',
    ],
  },
  {
    id: 'gnome',
    label: 'GNOME',
    lines: [
      msg('Settings → Keyboard → Keyboard Shortcuts → Custom Shortcuts → +'),
      msg('Name: Kelta    Command: kelta-ctl toggle    Shortcut: your choice'),
    ],
  },
  {
    id: 'macos',
    label: 'macOS',
    lines: [msg('Shortcuts / Automator Quick Action / Karabiner: run `kelta-ctl toggle`')],
  },
];
