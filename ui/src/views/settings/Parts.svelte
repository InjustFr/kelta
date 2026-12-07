<script lang="ts">
  // Several settings sections on one page (DIRECTION §9), each under its heading, anchored for deep links (data-subsection).
  import { settingsSections, type SettingsSectionId, type SettingsSectionProps } from '$app/registry';
  import { currentPlatform } from '$lib/ui/format';
  import type { Component } from 'svelte';

  import { sectionLabel } from './lib/sections';

  let { ids, ...props }: SettingsSectionProps & { ids: readonly SettingsSectionId[] } = $props();
  const platform = currentPlatform();
  const parts = $derived(
    ids.flatMap((id) =>
      settingsSections.filter((s) => s.id === id && (!s.platform || s.platform === platform)),
    ),
  );
</script>

{#each parts as s (s.id)}
  <section class="part" data-subsection={s.id}>
    <h2>{sectionLabel(s)}</h2>
    {#await s.load() then m}
      {@const Part = m.default as unknown as Component<SettingsSectionProps>}
      <Part {...props} />
    {/await}
  </section>
{/each}

<style>
  .part {
    margin-top: var(--k-space-6);
  }

  .part:first-child {
    margin-top: 0;
  }

  h2 {
    margin: 0 0 var(--k-space-2);
    font-size: var(--k-font-size);
    font-weight: var(--k-weight-strong);
  }
</style>
