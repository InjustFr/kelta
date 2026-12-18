import { t } from '$lib/i18n/index.svelte';
import { outsideJump } from '$lib/ipc/commands';
import { toasts } from '$lib/stores';

export async function jumpOutside(id: string): Promise<void> {
  try {
    const place = await outsideJump({ id });
    if (place !== null)
      toasts.info(
        place
          ? t('Kelta cannot bring its window forward: it runs in {place}.', { place })
          : t('Kelta cannot bring its window forward.'),
      );
  } catch (err) {
    toasts.error(err, t('Could not reach that Claude session'));
  }
}
