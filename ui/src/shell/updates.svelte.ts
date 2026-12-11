import { t } from '$lib/i18n/index.svelte';
import type { UpdateChannel, UpdateStatus } from '$lib/gen';
import { appRestart, appUpdateCheck, appUpdateStatus } from '$lib/ipc/commands';

import { confirms } from './confirm.svelte';

const RELEASES = 'https://github.com/InjustFr/kelta/releases';

export const releasePage = (channel: UpdateChannel): string =>
  channel === 'nightly' ? `${RELEASES}/tag/nightly` : `${RELEASES}/latest`;

export class UpdatesStore {
  status = $state<UpdateStatus | null>(null);
  checking = $state(false);
  dismissed = $state<string | null>(null);

  get banner(): string | null {
    const s = this.status?.state;
    return s?.type === 'ready' && s.version !== this.dismissed ? s.version : null;
  }

  async refresh(): Promise<void> {
    this.status = await appUpdateStatus();
  }

  async check(): Promise<void> {
    this.checking = true;
    try {
      this.status = await appUpdateCheck();
    } finally {
      this.checking = false;
    }
  }
}

export const updates = new UpdatesStore();

export async function restartApp(): Promise<void> {
  const status = await appUpdateStatus();
  if (status.restart_needs_confirm) {
    const answer = await confirms.ask({
      title: t('Restart Kelta?'),
      body: t('Claude sessions are working and will stop. Restart anyway?'),
      tone: 'danger',
      actions: [{ id: 'restart', label: t('Restart'), variant: 'danger' }],
    });
    if (answer !== 'restart') return;
  }
  await appRestart();
}
