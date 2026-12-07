<script lang="ts">
  // The Overview view (#573 stub): #575 lists what needs you, works and ended.
  import { t } from '$lib/i18n/index.svelte';
</script>

<section class="overview" data-testid="overview-pane"><h1>{t('Overview')}</h1></section>

<style>
  .overview {
    padding: var(--k-s5);
  }
  h1 {
    margin: 0;
    font-size: var(--k-font-size-lg);
  }
</style>
