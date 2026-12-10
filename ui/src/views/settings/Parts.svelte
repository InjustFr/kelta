<script lang="ts">
  // Several settings sections on one page (DIRECTION §9), each under its heading, anchored for deep links (data-subsection).
  import { settingsSections, type SettingsSectionId, type SettingsSectionProps } from '$app/registry';
  import { t } from '$lib/i18n/index.svelte';
  import { ErrorState } from '$lib/ui';
  import { currentPlatform } from '$lib/ui/format';
  import Spinner from '$lib/ui/Spinner.svelte';
  import type { Component } from 'svelte';

  import { sectionLabel } from './lib/sections';

  let { ids, blurb, ...props }: SettingsSectionProps & { ids: readonly SettingsSectionId[]; blurb?: string } =
    $props();
  const platform = currentPlatform();
  const parts = $derived(
    ids.flatMap((id) =>
      settingsSections.filter((s) => s.id === id && (!s.platform || s.platform === platform)),
    ),
  );
</script>

<!-- All parts load before any is drawn: no heading flash, and a deep link scrolls to a layout that stays put. -->
{#if blurb}<p class="blurb">{t(blurb)}</p>{/if}
{#await Promise.all(parts.map((s) => s.load()))}
  <Spinner size={16} />
{:then mods}
  {#each parts as s, i (s.id)}
    {@const Part = mods[i]!.default as unknown as Component<SettingsSectionProps>}
    <section class="part" data-subsection={s.id}>
      <h2>{sectionLabel(s)}</h2>
      <Part {...props} />
    </section>
  {/each}
{:catch error}
  <ErrorState {error} />
{/await}

<style>
  .part {
    margin-top: var(--k-space-8);
    padding-top: var(--k-space-5);
    border-top: 1px solid var(--k-border);
  }

  .part:first-of-type {
    margin-top: var(--k-space-6);
    padding-top: 0;
    border-top: 0;
  }

  .blurb {
    margin: 0 0 var(--k-space-3);
    max-width: var(--k-measure);
    color: var(--k-fg-muted);
  }

  h2 {
    margin: 0 0 var(--k-space-3);
    font-size: var(--k-font-size-lg);
    font-weight: var(--k-weight-strong);
  }
</style>
