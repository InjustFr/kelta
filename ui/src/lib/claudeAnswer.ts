// Answering Claude (#580): its permission / elicitation menu (detectMenu, the only place that knows Claude's menu layout:
// `❯ 1. Yes`, `  2. No, ...`; version-fragile on purpose, callers gate it on needs_input and fall back to the reply field
// on null) and the typed reply (answer).

import type { SessionId } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';
import { sessionWrite } from '$lib/ipc/commands';
import { toasts } from '$lib/stores';

export interface MenuOption {
  /** The digit Claude takes to pick it. */
  key: string;
  label: string;
}

// Box borders, the selection cursor, then `N.` or `N)` and the label.
const OPTION = /^[\s│┃|]*(?:[❯›>▶]\s*)?([1-9])[.)]\s+(.+?)[\s│┃|]*$/;
/** The menu must end this close to the bottom (footer hint, box border) or it is text Claude wrote. */
const FOOTER_LINES = 4;

/** The menu options at the bottom of `tail`, or null when there is no menu there. */
export function detectMenu(tail: string): MenuOption[] | null {
  const lines = tail.split('\n');
  while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop();
  const found: { n: number; label: string; at: number }[] = [];
  lines.forEach((line, at) => {
    const m = OPTION.exec(line);
    if (m) found.push({ n: Number(m[1]), label: m[2]!, at });
  });
  const last = found[found.length - 1];
  if (!last || lines.length - 1 - last.at > FOOTER_LINES) return null;
  // Walk back n, n-1, ..., 1: the last run is the menu, an older numbered list above it is not.
  const run = [last];
  for (let i = found.length - 2; i >= 0 && run[0]!.n > 1; i--)
    if (found[i]!.n === run[0]!.n - 1) run.unshift(found[i]!);
  if (run[0]!.n !== 1 || run.length < 2) return null;
  return run.map((o) => ({ key: String(o.n), label: o.label }));
}

/** A typed reply: bracketed paste, then Enter as its own write (like `work_send`). A retry of the returned send resumes at the write that failed. */
export function replySender(id: SessionId, text: string): () => Promise<void> {
  // Newlines stay, every other control byte goes: an ESC could close the bracket and run keys in Claude's TUI.
  const clean = [...text.replace(/\r\n?/g, '\n')]
    .filter((c) => (c >= ' ' && c !== '\x7f') || c === '\n')
    .join('');
  let pasted = false;
  return async () => {
    if (!pasted) {
      await sessionWrite(id, `\x1b[200~${clean}\x1b[201~`);
      pasted = true;
    }
    await sessionWrite(id, '\r');
  };
}

/** An `ask` option or a typed answer (AskBar, the Queue's brief); a failure becomes a toast. */
export async function answer(id: SessionId, text: string): Promise<boolean> {
  try {
    await replySender(id, text)();
    return true;
  } catch (err) {
    toasts.error(err, t('Sending to the session failed'));
    return false;
  }
}
