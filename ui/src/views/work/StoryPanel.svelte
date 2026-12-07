<script lang="ts">
  // The work item's story (#423) as the `work_item` pane the start saga shows while the item has no
  // session yet; on a tab, the Info drawer (#582) has its sections.
  import { t } from '$lib/i18n/index.svelte';
  import { untrack } from 'svelte';

  import type { PaneProps } from '$app/registry';
  import { settings, work } from '$lib/stores';
  import { EmptyState } from '$lib/ui';

  import { phaseNow, prOf } from './live';
  import { CLAUDE, PR, TICKET, workStage } from './stage';
  import Changes from './story/Changes.svelte';
  import Claude from './story/Claude.svelte';
  import Log from './story/Log.svelte';
  import PullRequest from './story/PullRequest.svelte';
  import ReturnBrief from './story/ReturnBrief.svelte';
  import Ticket from './story/Ticket.svelte';

  let { projectId, content }: PaneProps<'work_item'> = $props();

  const id = $derived(content.id);
  const item = $derived(work.get(id));
  const at = $derived.by(() => {
    if (!item) return CLAUDE;
    return workStage(item, phaseNow(item), prOf(item), false, false).at;
  });

  $effect(() => {
    if (!work.loaded) untrack(() => void work.load().catch(() => {}));
  });
</script>

<aside class="story" aria-label={t('Story')} data-testid="story-panel">
  {#if item}
    <div class="sections">
      <!-- `id`, not `item.id`: the brief stamps `left_at` whenever its item id changes. -->
      <ReturnBrief {projectId} workItemId={id} />
      {#if settings.trackerViews}
        <Ticket {item} open={at === TICKET} />
      {/if}
      <Claude {item} open={at === CLAUDE || !settings.trackerViews} />
      {#if settings.trackerViews}
        <Changes {item} open={item.review_due} />
        <PullRequest {item} open={at >= PR} />
      {/if}
      <Log {item} />
    </div>
  {:else}
    <EmptyState
      icon="git-branch"
      title={t('Work item not found')}
      body={t('It was finished and removed, or it belongs to another project.')}
    />
  {/if}
</aside>

<style>
  .story {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    background: var(--k-bg);
    color: var(--k-fg);
    font-size: var(--k-font-size-sm);
  }

  .sections {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
</style>
