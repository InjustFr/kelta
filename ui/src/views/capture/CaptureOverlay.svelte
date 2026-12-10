<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { Sheet } from '$lib/ui';

  import NewWorkForm from './NewWorkForm.svelte';

  let { onclose }: { onclose: () => void } = $props();
</script>

<Sheet title={t('New work')} side="top" width={560} top="20vh" {onclose}>
  <NewWorkForm prefix="capture" {onclose} />
</Sheet>
