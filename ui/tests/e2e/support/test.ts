import { expect, test as base } from '@playwright/test';

import { watchFocus } from './focus';

export * from '@playwright/test';

export const test = base.extend<{ focusKept: void }>({
  focusKept: [
    async ({ context }, use) => {
      const watch = await watchFocus(context);
      await use();
      expect(await watch.take(), 'the keyboard focus fell out of the page').toEqual([]);
    },
    { auto: true },
  ],
});
