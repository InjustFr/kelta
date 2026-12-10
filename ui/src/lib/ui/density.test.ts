import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { COMPACT } from './density';

it('every compact media query is the same one', () => {
  const found = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(svelte|css)$/.test(f))
    .flatMap((f) => readFileSync(join('src', f), 'utf8').match(/@media[^{]*\b(?:699|1099)px[^{]*/g) ?? [])
    .map((q) => q.trim());
  expect(found.length).toBeGreaterThanOrEqual(6);
  expect(new Set(found)).toEqual(new Set([`@media ${COMPACT}`]));
});
