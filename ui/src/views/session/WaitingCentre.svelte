<script lang="ts">
  import type { WorkItem } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import { ui } from '$lib/stores';
  import { Button } from '$lib/ui';

  import { runWorkAction } from '../work/actions';
  import { claudeSlots } from '../work/batch.svelte';

  let { item, onleave }: { item: WorkItem; onleave: () => void } = $props();

  const queued = $derived(item.state.kind === 'queued');
  const slots = $derived(claudeSlots());
</script>

<section class="waiting" data-testid="waiting-centre">
  {#if queued}
    <h2 class="title">{t('Waiting for a Claude slot')}</h2>
    <p class="why" data-testid="waiting-why">
      {t('{live} of {max} Claude sessions are running', { live: slots.live, max: slots.max })}
    </p>
    <div class="opts">
      <Button size="sm" data-testid="waiting-start" onclick={() => void runWorkAction('start_now', item)}
        >{t('Start now')}</Button
      >
      <Button
        size="sm"
        variant="ghost"
        data-testid="waiting-cancel"
        onclick={() => ui.openSheet('finish', { item, ondone: onleave })}>{t('Finish…')}</Button
      >
    </div>
  {:else}
    <h2 class="title">{t('Starting')}</h2>
    <p class="why" data-testid="waiting-why">{t('Kelta is making the worktree.')}</p>
  {/if}
</section>

<style>
  .waiting {
    display: flex;
    flex-direction: column;
    gap: var(--k-s3);
  }
  .title {
    margin: 0;
    font: var(--type-title);
  }
  .why {
    margin: 0;
    font: var(--type-body);
    color: var(--ink-2);
  }
  .opts {
    display: flex;
    gap: var(--k-s2);
  }
</style>
