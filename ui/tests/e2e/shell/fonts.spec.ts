// Archivo and JetBrains Mono (as Kelta Mono) load from the app's own files, never the network (#649).
import { expect, test } from '@playwright/test';

import { boot } from './helpers';

test('Archivo and Kelta Mono load from bundled files with the network off', async ({ page, baseURL }) => {
  const outside: string[] = [];
  await page.route(
    (u) => !u.href.startsWith(baseURL!),
    (r) => {
      outside.push(r.request().url());
      return r.abort();
    },
  );
  await boot(page);
  const r = await page.evaluate(async () => {
    const faces = ['600 14px Archivo', '400 12px "Kelta Mono"'];
    await Promise.all(faces.map((f) => document.fonts.load(f)));
    return {
      check: faces.every((f) => document.fonts.check(f)),
      loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')),
      body: getComputedStyle(document.body).fontFamily,
    };
  });
  expect(r.check).toBe(true);
  // check() is also true for a family with no @font-face, so assert the bundled faces loaded
  expect(r.loaded).toEqual(expect.arrayContaining(['Archivo', 'Kelta Mono']));
  expect(r.body).toMatch(/^"?Archivo/);
  expect(outside).toEqual([]);
});
