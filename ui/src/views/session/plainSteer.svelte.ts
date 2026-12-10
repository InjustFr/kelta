import { SvelteSet } from 'svelte/reactivity';

import { answer } from '$lib/claudeAnswer';
import { t } from '$lib/i18n/index.svelte';
import { sessionWrite } from '$lib/ipc/commands';
import { toasts } from '$lib/stores';

import { hud } from '../../shell/hud.svelte';

export const REDIRECT_GAP_MS = 250;
const ESC = '\x1b';

const drafts = $state<Record<string, string>>({});
export const draftOf = (id: string): string => drafts[id] ?? '';
export const setDraft = (id: string, text: string): void => {
  drafts[id] = text;
};

export const paused = new SvelteSet<string>();
export const redirecting = new SvelteSet<string>();

async function escape(id: string): Promise<boolean> {
  try {
    await sessionWrite(id, ESC);
    return true;
  } catch (err) {
    toasts.error(err, t('Sending to the session failed'));
    return false;
  }
}

function putBack(id: string, text: string): false {
  if (!drafts[id]) drafts[id] = text;
  return false;
}

export async function sendNote(id: string, text: string): Promise<boolean> {
  const note = text.trim();
  if (!note) return false;
  drafts[id] = '';
  if (!(await answer(id, note))) return putBack(id, text);
  paused.delete(id);
  hud.show(t('Note sent.'));
  return true;
}

export async function redirect(id: string, text: string): Promise<boolean> {
  const note = text.trim();
  if (!note) return false;
  drafts[id] = '';
  redirecting.add(id);
  if (!(await escape(id))) {
    redirecting.delete(id);
    return putBack(id, text);
  }
  await new Promise((resolve) => setTimeout(resolve, REDIRECT_GAP_MS));
  if (!(await answer(id, note))) {
    redirecting.delete(id);
    return putBack(id, text);
  }
  paused.delete(id);
  hud.show(t('Redirected.'));
  return true;
}

export async function pause(id: string): Promise<boolean> {
  const stopped = await escape(id);
  if (stopped) paused.add(id);
  return stopped;
}

export async function resume(id: string): Promise<boolean> {
  const sent = await answer(id, 'continue');
  if (sent) paused.delete(id);
  return sent;
}

export function settle(id: string, working: boolean): void {
  if (!working) return;
  paused.delete(id);
  redirecting.delete(id);
}
