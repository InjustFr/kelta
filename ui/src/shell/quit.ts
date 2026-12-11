import { t, tn } from '$lib/i18n/index.svelte';
import { appQuit, settingsSet } from '$lib/ipc/commands';
import { toasts } from '$lib/stores';

import { confirms } from './confirm.svelte';

let asking = false;

export async function askQuit({ live, busy }: { live: number; busy: string[] }): Promise<void> {
  if (asking) return;
  asking = true;
  try {
    const { id, checked } = await confirms.askChecked({
      title: t('Quit Kelta?'),
      body: tn(
        '{n} session is running. Keep it running in the background (it is back on the next launch), or stop it?',
        '{n} sessions are running. Keep them running in the background (they are back on the next launch), or stop them all?',
        live,
      ),
      details: busy.map((name) => t('{name} is busy', { name })),
      checkbox: t("Don't ask again"),
      actions: [
        { id: 'stop', label: t('Stop all sessions'), variant: 'danger' },
        { id: 'keep', label: t('Keep sessions running'), variant: 'primary' },
      ],
    });
    if (id !== 'keep' && id !== 'stop') return;
    if (checked) await settingsSet({ layer: 'global', path: 'app.quit_sessions', value: id });
    await Promise.race([toasts.flushUndo(), new Promise<void>((done) => setTimeout(done, 1000))]);
    await appQuit({ stop: id === 'stop' });
  } finally {
    asking = false;
  }
}
