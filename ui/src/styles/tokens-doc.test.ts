// docs/DESIGN.md mirrors tokens.css and ICON_FOR (#589): a value or an icon changed in one must change in the other.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { ICON_FOR } from '$lib/ui/icons';

// vitest runs from ui/
const css = readFileSync('src/styles/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const doc = readFileSync('../docs/DESIGN.md', 'utf8');

/** `--name: value;` of one block, every custom property, whitespace collapsed as DESIGN.md writes it. */
const decls = (block: string): Record<string, string> =>
  Object.fromEntries(
    [...block.matchAll(/(--[a-z][\w-]*):\s*([^;]+);/g)].map((m) => [
      m[1]!,
      m[2]!.replace(/\s+/g, ' ').trim(),
    ]),
  );
const light = decls(css.slice(0, css.indexOf('@media')));
const dark = { ...light, ...decls(css.slice(css.indexOf(":root[data-theme='dark']"))) };

describe('docs/DESIGN.md', () => {
  it('token tables give the tokens.css value in both themes', () => {
    const rows = [...doc.matchAll(/^\| `(--[\w-]+)` \| `([^`]+)` \|(?: `([^`]+)` \|)?/gm)];
    expect(rows.length).toBeGreaterThan(80);
    for (const [, name, l, d] of rows) {
      expect(light[name!], `${name} light`).toBe(l);
      expect(dark[name!], `${name} dark`).toBe(d ?? l);
    }
  });

  it('names every token of tokens.css, and no other', () => {
    const named = new Set(doc.match(/--[a-z][a-z0-9]*(?:-[a-z0-9]+)*/g));
    expect(
      [...named].filter((n) => !(n in light)),
      'not in tokens.css',
    ).toEqual([]);
    expect(
      Object.keys(light).filter((n) => !named.has(n)),
      'missing from DESIGN.md',
    ).toEqual([]);
  });

  it('icon table is ICON_FOR', () => {
    const rows = [...doc.matchAll(/^\| `(\w+)` \| [^|]+ \| `([a-z0-9-]+)` \|$/gm)].map((m) => [m[1]!, m[2]!]);
    expect(Object.fromEntries(rows)).toEqual(ICON_FOR);
  });

  it('describes the shipped UI only', () => {
    expect(doc).not.toMatch(/bezel|\brail\b(?!\.toggle)|top bar|status bar|story panel|peek/i);
    expect(doc).not.toMatch(/\bOverview\b|Work board|Now screen|Overpass|blue accent/);
  });
});
