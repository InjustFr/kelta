import { describe, expect, it } from 'vitest';

import type { Settings } from '$lib/gen';
import { settingsDefault } from '$lib/gen/fixtures';

import { BUILTIN } from './builtin';
import { resolveTheme } from './index';
import {
  LEGACY_SWATCHES,
  parseProjectColor,
  pickerSlots,
  LINES,
  projectLine,
  storedLine,
  resolveProjectColor,
  slotLabel,
  SLOTS,
} from './projectColor';

const themes = Object.entries(BUILTIN).map(([id, def]) => {
  const slot = def.base === 'dark' ? 'dark_theme' : 'light_theme';
  const settings: Settings = { ...settingsDefault, app: { ...settingsDefault.app, [slot]: id } };
  return resolveTheme(settings, def.base);
});

const LEGACY: [string, keyof typeof SLOTS][] = [
  ['#3e7cb1', 'blue'],
  ['#5e8c4a', 'green'],
  ['#b88a2e', 'yellow'],
  ['#b5533c', 'red'],
  ['#8a5a9e', 'magenta'],
  ['#2f8c86', 'cyan'],
  ['#b85278', 'bright-magenta'],
  ['#4b5fc4', 'bright-blue'],
  ['#85863a', 'bright-yellow'],
];

describe('resolveProjectColor', () => {
  it('covers every built-in theme', () => {
    expect(themes.map((t) => t.id).sort()).toEqual(Object.keys(BUILTIN).sort());
  });

  it.each(themes.map((t) => [t.id, t] as const))('%s: slots follow the theme', (_, theme) => {
    for (const [slot, i] of Object.entries(SLOTS)) {
      expect(resolveProjectColor(`theme:${slot}`, theme)).toBe(theme.terminal.ansi[i]);
    }
  });

  it.each(themes.map((t) => [t.id, t] as const))('%s: legacy swatches map to their slot', (_, theme) => {
    expect(Object.keys(LEGACY_SWATCHES)).toHaveLength(LEGACY.length);
    for (const [hex, slot] of LEGACY) {
      expect(resolveProjectColor(hex, theme)).toBe(theme.terminal.ansi[SLOTS[slot]]);
      expect(resolveProjectColor(hex.toUpperCase(), theme)).toBe(theme.terminal.ansi[SLOTS[slot]]);
    }
  });

  it.each(themes.map((t) => [t.id, t] as const))('%s: slate and custom hexes stay as typed', (_, theme) => {
    for (const hex of ['#5f6b7a', '#ff8800', '#FF8800']) expect(resolveProjectColor(hex, theme)).toBe(hex);
  });

  it('paints slots through --k-ansi-N without a theme, so a theme switch recolours with no JS', () => {
    for (const [slot, i] of Object.entries(SLOTS)) {
      expect(resolveProjectColor(`theme:${slot}`)).toBe(`var(--k-ansi-${i})`);
    }
    expect(resolveProjectColor('#3e7cb1')).toBe(`var(--k-ansi-${SLOTS.blue})`);
    expect(resolveProjectColor('#ff8800')).toBe('#ff8800');
  });

  it('reads #rgb as #rrggbb', () => {
    expect(resolveProjectColor('#abc', themes[0]!)).toBe('#aabbcc');
    expect(parseProjectColor('#F80')).toEqual({ hex: '#FF8800' });
  });

  it('rejects anything else', () => {
    for (const bad of [
      null,
      undefined,
      '',
      'green',
      'theme:black',
      'theme:',
      'theme:toString',
      '#f8',
      '#ff880',
      'rgb(1,2,3)',
    ]) {
      expect(parseProjectColor(bad)).toBeNull();
      expect(resolveProjectColor(bad, themes[0]!)).toBeNull();
    }
  });

  it('labels slots for tooltips', () => {
    expect(slotLabel('green')).toBe('Green');
    expect(slotLabel('bright-blue')).toBe('Bright blue');
  });
});

describe('projectLine (#650)', () => {
  const line = (hue: string, cased = false) => ({ color: `var(--line-${hue})`, cased });
  it.each([
    ['line:teal', line('teal')],
    ['line:silver-cased', line('silver', true)],
    ['line:red', null],
    ['theme:blue', line('azure')],
    ['theme:bright-magenta', line('orchid')],
    ['#3e7cb1', line('azure')],
    ['#ff8800', line('silver')],
    ['#f80', line('silver')],
    ['#e07a5f', line('silver')],
    ['#3d85c6', line('cobalt')],
    ['#81b29a', line('silver')],
    ['#2ec8b8', line('teal')],
    [null, null],
  ])('%s', (stored, want) => expect(projectLine(stored)).toEqual(want));
});

describe('projectLine hexes', () => {
  it('snaps every sampled hex to one of the six line hues', () => {
    const lines = new Set(LINES.map((l) => `var(--line-${l})`));
    const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
    for (let n = 0; n <= 0xffffff; n += 0x1357f) {
      expect(lines.has(projectLine(hex(n))!.color)).toBe(true);
    }
  });
});

describe('pickerSlots', () => {
  const ALL = Object.keys(SLOTS);
  // Nord-like: every bright slot repeats its base hex.
  const ansi = Array.from(
    { length: 16 },
    (_, i) =>
      ['#000000', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0'][i % 8] ?? '#ffffff',
  );
  const twin = { terminal: { ...themes[0]!.terminal, ansi } };

  it('hides a bright slot whose colour equals its base', () => {
    expect(pickerSlots(twin)).toEqual(['red', 'green', 'yellow', 'blue', 'magenta', 'cyan']);
  });

  it('keeps a hidden slot when it is the selected one', () => {
    expect(pickerSlots(twin, 'bright-blue')).toEqual([
      'red',
      'green',
      'yellow',
      'blue',
      'magenta',
      'cyan',
      'bright-blue',
    ]);
  });

  it('offers all 12 when the brights differ', () => {
    expect(pickerSlots(themes.find((t) => t.id === 'bezel-dark')!)).toEqual(ALL);
  });

  it.each(themes.map((t) => [t.id, t] as const))('%s: no two offered swatches share a hex', (_, theme) => {
    const hexes = pickerSlots(theme).map((s) => theme.terminal.ansi[SLOTS[s]]);
    expect(new Set(hexes).size).toBe(hexes.length);
  });
});

describe('storedLine', () => {
  it.each([
    ['line:teal', 'teal'],
    ['line:silver-cased', 'silver'],
    ['line:red', null],
    ['theme:bright-blue', 'cobalt'],
    ['#3d85c6', 'cobalt'],
    ['#2ec8b8', 'teal'],
    [null, null],
  ])('%s', (stored, want) => expect(storedLine(stored)).toBe(want));
});
