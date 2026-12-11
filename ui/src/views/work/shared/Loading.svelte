<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { Spinner } from '$lib/ui';

  let { label: given }: { label?: string } = $props();
  const label = $derived(given ?? t('Loading'));
</script>

<div class="loading" role="status" aria-label={label}>
  <Spinner {label} />
  <span>{label}…</span>
</div>

<style>
  .loading {
    display: flex;
    align-items: center;
    gap: var(--k-space-3);
    padding: var(--k-space-5);
    color: var(--ink-2);
    animation: k-show var(--k-duration) var(--k-ease) var(--k-delay-show) backwards;
  }
</style>
