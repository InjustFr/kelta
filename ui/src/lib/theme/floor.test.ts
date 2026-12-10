import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { settingsDefault } from '$lib/gen/fixtures';

import { BUILTIN } from './builtin';
import { BELOW_FLOOR, BEZEL_UI, contrast, floor, type FloorUi } from './floor';
import { resolveTheme } from './index';

// An imported Arctis Moon (#387): rail, toolbars, menus and wells one plane, faint subtle text.
const moon: FloorUi = {
  bezel: '#212337',
  bezel_raised: '#212337',
  well: '#212337',
  bg_float: '#212337',
  fg: '#d8dbf3',
  fg_muted: '#a9acc9',
  fg_subtle: '#5b5e75',
  fg_chrome: '#a9acc9',
  border: '#323453',
  border_strong: '#323453',
};

describe('contrast floor', () => {
  const css = readFileSync('src/styles/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); // vitest runs from ui/
  const hexes = (s: string) =>
    Object.fromEntries([...s.matchAll(/(--[\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]));
  const dark0 = css.indexOf(":root[data-theme='dark']");
  const light = hexes(css.slice(0, css.indexOf('@media')));
  const media = { ...light, ...hexes(css.slice(css.indexOf('@media'), dark0)) };
  const dark = { ...light, ...hexes(css.slice(dark0)) };
  const LINES = ['teal', 'azure', 'cobalt', 'violet', 'orchid', 'silver'].map((l) => `--line-${l}`);

  it('the media and explicit dark blocks agree', () => expect(media).toEqual(dark));

  it.each([
    ['light', light],
    ['dark', dark],
  ] as const)(
    '%s: text 4.5:1 on ground, surface-2 and surface-3, graphics 3:1 on ground, control rules and the dash 3:1 on ground, surface-1 and surface-2',
    (_, v) => {
      for (const text of [
        '--ink-1',
        '--ink-2',
        '--ink-3',
        '--signal-text',
        '--fail',
        '--diff-add-mark',
        '--diff-del-mark',
      ])
        for (const g of ['--ground', '--surface-2'])
          expect(contrast(v[text]!, v[g]!), `${text} on ${g}`).toBeGreaterThanOrEqual(4.5);
      for (const text of ['--ink-1', '--ink-2', '--ink-3', '--signal-text', '--fail'])
        expect(contrast(v[text]!, v['--surface-3']!), `${text} on --surface-3`).toBeGreaterThanOrEqual(4.5);
      for (const mark of ['--ink-4', '--signal-mark', ...LINES])
        expect(contrast(v[mark]!, v['--ground']!), mark).toBeGreaterThanOrEqual(3);
      for (const mark of ['--rule-control', '--ink-4'])
        for (const g of ['--ground', '--surface-1', '--surface-2'])
          expect(contrast(v[mark]!, v[g]!), `${mark} on ${g}`).toBeGreaterThanOrEqual(3);
      expect(contrast(v['--signal-ink']!, v['--signal']!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v['--k-sign-ink-2']!, v['--k-sign']!)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(Object.entries(BUILTIN))('%s needs no fix', (_id, def) => {
    const ui = Object.fromEntries(Object.entries(def.ui).filter(([, v]) => v));
    expect(floor({ ...BEZEL_UI[def.base], ...ui })).toEqual({ notes: [] });
  });

  it('derives collapsed surface steps and lifts subtle text and the strong border', () => {
    const { notes } = floor(moon);
    expect(notes).toEqual([
      'Surface steps derived from the background',
      'Subtle text raised to 4.5:1',
      'Strong border raised to 3:1',
    ]);
  });

  it('flags a theme whose fg itself is below the floor', () => {
    const { notes } = floor({ ...moon, fg: '#55587a' });
    expect(notes).toContain(BELOW_FLOOR);
  });

  it('resolveTheme keeps the floor notes, sets only terminal vars and keeps Bezel clean', () => {
    const s = {
      ...settingsDefault,
      app: { ...settingsDefault.app, dark_theme: 'moon' },
      themes: { moon: { name: 'Moon', base: 'dark' as const, ui: moon, terminal: {} } },
    };
    const r = resolveTheme(s as unknown as typeof settingsDefault, 'dark');
    const { notes } = floor(moon);
    expect(Object.keys(r.vars).every((k) => k.startsWith('--k-term-'))).toBe(true);
    expect(r.notes).toEqual(notes);
    expect(resolveTheme(settingsDefault, 'dark').notes).toEqual([]);
  });
});
