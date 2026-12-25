import type { BrowserContext } from '@playwright/test';
import { watchFocusInPage } from './focus-watch';

export interface FocusWatch {
  take(): Promise<string[]>;
}

export async function watchFocus(context: BrowserContext): Promise<FocusWatch> {
  const losses: string[] = [];
  await context.exposeBinding('__focusLost', (_source, loss: string) => {
    losses.push(loss);
  });
  await context.addInitScript(watchFocusInPage);
  await Promise.all(context.pages().map((page) => page.evaluate(watchFocusInPage).catch(() => undefined)));
  return {
    take: async () => {
      await Promise.all(
        context
          .pages()
          .map((page) => page.evaluate(() => window.__focusSettled?.(5000)).catch(() => undefined)),
      );
      return losses.splice(0);
    },
  };
}
