import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { COMPACT, COMPACT_HEIGHT, COMPACT_WIDTH } from './density';

it('every compact media query is one of the three', () => {
  const found = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(svelte|css)$/.test(f))
    .flatMap((f) => readFileSync(join('src', f), 'utf8').match(/@media[^{]*\b(?:699|1099)px[^{]*/g) ?? [])
    .map((q) => q.trim());
  expect(found.length).toBeGreaterThanOrEqual(5);
  const allowed = [COMPACT, COMPACT_WIDTH, COMPACT_HEIGHT].map((q) => `@media ${q}`);
  expect(found.filter((q) => !allowed.includes(q))).toEqual([]);
});
