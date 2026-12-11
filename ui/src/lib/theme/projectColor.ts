import { msg, t } from '$lib/i18n/index.svelte';
import { oklab, parseHex } from './hex';
import type { ResolvedTheme } from './index';

export const SLOTS = {
  red: 1,
  green: 2,
  yellow: 3,
  blue: 4,
  magenta: 5,
  cyan: 6,
  'bright-red': 9,
  'bright-green': 10,
  'bright-yellow': 11,
  'bright-blue': 12,
  'bright-magenta': 13,
  'bright-cyan': 14,
} as const;

export type Slot = keyof typeof SLOTS;

export const LEGACY_SWATCHES: Readonly<Record<string, Slot>> = {
  '#3e7cb1': 'blue',
  '#5e8c4a': 'green',
  '#b88a2e': 'yellow',
  '#b5533c': 'red',
  '#8a5a9e': 'magenta',
  '#2f8c86': 'cyan',
  '#b85278': 'bright-magenta',
  '#4b5fc4': 'bright-blue',
  '#85863a': 'bright-yellow',
};

const SLOT_LABELS: Record<Slot, string> = {
  red: msg('Red'),
  green: msg('Green'),
  yellow: msg('Yellow'),
  blue: msg('Blue'),
  magenta: msg('Magenta'),
  cyan: msg('Cyan'),
  'bright-red': msg('Bright red'),
  'bright-green': msg('Bright green'),
  'bright-yellow': msg('Bright yellow'),
  'bright-blue': msg('Bright blue'),
  'bright-magenta': msg('Bright magenta'),
  'bright-cyan': msg('Bright cyan'),
};

export function slotLabel(slot: Slot): string {
  return t(SLOT_LABELS[slot]);
}

export function parseProjectColor(
  stored: string | null | undefined,
): { slot: Slot } | { hex: string } | null {
  if (!stored) return null;
  if (stored.startsWith('theme:')) {
    const slot = stored.slice(6);
    return Object.hasOwn(SLOTS, slot) ? { slot: slot as Slot } : null;
  }
  const hex = /^#[0-9a-f]{3}$/i.test(stored) ? stored.replace(/[0-9a-f]/gi, '$&$&') : stored;
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const legacy = LEGACY_SWATCHES[hex.toLowerCase()];
  return legacy ? { slot: legacy } : { hex };
}

export function resolveProjectColor(
  stored: string | null | undefined,
  theme?: Pick<ResolvedTheme, 'terminal'>,
): string | null {
  const c = parseProjectColor(stored);
  if (!c) return null;
  if ('hex' in c) return c.hex;
  const i = SLOTS[c.slot];
  return theme ? (theme.terminal.ansi[i] ?? null) : `var(--k-ansi-${i})`;
}

const SAME = 0.05;

export function pickerSlots(theme: Pick<ResolvedTheme, 'terminal'>, selected?: Slot | null): Slot[] {
  const shown: [number, number, number][] = [];
  return (Object.keys(SLOTS) as Slot[]).filter((s) => {
    const rgb = parseHex(theme.terminal.ansi[SLOTS[s]]);
    if (!rgb) return true;
    const c = oklab(rgb);
    if (s !== selected && shown.some((o) => Math.hypot(o[0] - c[0], o[1] - c[1], o[2] - c[2]) < SAME))
      return false;
    shown.push(c);
    return true;
  });
}

export const LINES = ['teal', 'azure', 'cobalt', 'violet', 'orchid', 'silver'] as const;
export type Line = (typeof LINES)[number];

const LINE_LABELS: Record<Line, string> = {
  teal: msg('Teal'),
  azure: msg('Azure'),
  cobalt: msg('Cobalt'),
  violet: msg('Violet'),
  orchid: msg('Orchid'),
  silver: msg('Silver'),
};

export const lineLabel = (l: Line): string => t(LINE_LABELS[l]);

const SLOT_LINE: Record<Slot, Line> = {
  red: 'orchid',
  'bright-red': 'orchid',
  green: 'teal',
  'bright-green': 'teal',
  yellow: 'silver',
  'bright-yellow': 'silver',
  blue: 'azure',
  'bright-blue': 'cobalt',
  magenta: 'violet',
  'bright-magenta': 'orchid',
  cyan: 'teal',
  'bright-cyan': 'teal',
};

const LINE_HEX: Record<Line, string> = {
  teal: '#2ec8b8',
  azure: '#4aa8ff',
  cobalt: '#6f86ff',
  violet: '#9c7cff',
  orchid: '#d77be6',
  silver: '#aeb9b3',
};

const LINE_OKLAB = LINES.map((l) => oklab(parseHex(LINE_HEX[l])!));

function nearestLine(hex: string): Line {
  const c = oklab(parseHex(hex)!);
  const dist = LINE_OKLAB.map((o) => Math.hypot(o[0]! - c[0], o[1]! - c[1], o[2]! - c[2]));
  return LINES[dist.indexOf(Math.min(...dist))]!;
}

export function storedLine(stored: string | null | undefined): Line | null {
  const m = stored?.match(/^line:([a-z]+)(-cased)?$/);
  if (m) return (LINES as readonly string[]).includes(m[1]!) ? (m[1] as Line) : null;
  const c = parseProjectColor(stored);
  return c && ('hex' in c ? nearestLine(c.hex) : SLOT_LINE[c.slot]);
}

export function projectLine(stored: string | null | undefined): { color: string; cased: boolean } | null {
  const hue = storedLine(stored);
  return hue && { color: `var(--line-${hue})`, cased: /-cased$/.test(stored!) };
}
