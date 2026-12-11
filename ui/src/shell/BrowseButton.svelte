<script lang="ts">
  import { homeDir } from '@tauri-apps/api/path';
  import { open } from '@tauri-apps/plugin-dialog';

  import { t } from '$lib/i18n/index.svelte';
  import { fsExists } from '$lib/ipc/commands';
  import { toasts } from '$lib/stores';
  import Button from '$lib/ui/Button.svelte';

  interface Props {
    value: string;
    onpick: (path: string) => void;
    extensions?: string[];
    label?: string;
  }

  let { value, onpick, extensions, label }: Props = $props();

  async function browse(): Promise<void> {
    try {
      const home = await homeDir();
      const current = value.trim().replace(/^~(?=\/|$)/, home);
      const [exists] = current ? await fsExists({ paths: [current] }) : [false];
      const picked = await open({
        directory: !extensions,
        defaultPath: exists ? current : home,
        filters: extensions && [{ name: extensions.join(', '), extensions }],
      });
      if (typeof picked === 'string') onpick(picked);
    } catch (err) {
      toasts.error(err, t('Cannot open the system picker'));
    }
  }
</script>

<Button onclick={browse}>{label ?? t('Browse…')}</Button>
