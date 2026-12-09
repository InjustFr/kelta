<script lang="ts">
  // Settings → Work items (id `worktree`): stage links to the copy groups.
  import { t } from '$lib/i18n/index.svelte';
  import type { SettingsSectionProps } from '$app/registry';
  import { settings } from '$lib/stores';
  import Button from '$lib/ui/Button.svelte';

  import { PR, STAGES, TRACKER_KEYS } from '../copy/worktree';
  import SectionForm from '../SectionForm.svelte';

  let props: SettingsSectionProps = $props();
  const stages = $derived(settings.trackerViews ? STAGES : STAGES.filter((s) => s !== PR));

  const jump = (group: string) =>
    document.querySelector(`[data-group="${CSS.escape(group)}"]`)?.scrollIntoView?.({ block: 'start' });
</script>

<SectionForm sectionId="worktree" skip={settings.trackerViews ? [] : TRACKER_KEYS} {...props}>
  {#snippet before()}
    {#if props.layer !== 'repo'}
      <nav class="stages" aria-label={t('Jump to a stage')} data-testid="work-stages">
        {#each stages as stage (stage)}
          <Button size="sm" variant="ghost" onclick={() => jump(stage)}>{t(stage)}</Button>
        {/each}
      </nav>
    {/if}
  {/snippet}
</SectionForm>

<style>
  .stages {
    display: flex;
    flex-wrap: wrap;
    gap: var(--k-space-2);
  }
</style>
