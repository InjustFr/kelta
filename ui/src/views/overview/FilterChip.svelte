<script lang="ts">
  // The Overview filter as a chip in the view header (#575): `Billing · “rate”` and an `x` that clears it.
  import { t } from '$lib/i18n/index.svelte';
  import { projects } from '$lib/stores';
  import { IconButton } from '$lib/ui';

  import { clearOverviewFilter, overviewFilter } from './filter.svelte';

  const label = $derived(
    [
      overviewFilter.project ? (projects.byId(overviewFilter.project)?.name ?? overviewFilter.project) : '',
      overviewFilter.text ? `“${overviewFilter.text}”` : '',
    ]
      .filter(Boolean)
      .join(' · '),
  );
</script>

{#if label}
  <span class="chip" data-testid="overview-filter-chip" title={label}>
    <span class="label">{label}</span>
    <IconButton icon="x" size="sm" label={t('Clear filter')} onclick={clearOverviewFilter} />
  </span>
{/if}

<style>
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
    max-width: 240px;
    height: var(--k-h-control-sm);
    padding-left: var(--k-s2);
    border-radius: var(--k-r-control);
    background: var(--k-bg-hover);
    font-size: var(--k-text-meta);
    font-weight: 400;
  }
  .label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
