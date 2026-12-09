<script lang="ts">
  // The stage block at the top of the Info drawer (#582): with `app.tracker_views` on, why in one sentence,
  // the stage track and the primary step (moved from the work tab's strip, #428, #576).
  import { t } from '$lib/i18n/index.svelte';

  import { projects, settings, work } from '$lib/stores';
  import { Button, currentPlatform, LineTrack } from '$lib/ui';
  import { formatChord } from '$lib/ui/format';

  import { chordFor } from '../../../shell/labels';
  import { blockedReason, runPrimary } from '../actions';
  import { phaseNow, prOf } from '../live';
  import { lineOf, workHeader } from '../stage';

  let { workItemId }: { workItemId: string } = $props();

  const item = $derived(work.get(workItemId));
  const phase = $derived(item ? phaseNow(item) : null);
  const head = $derived(item && phase ? workHeader(item, phase, prOf(item)) : null);
  const primaryBlocked = $derived(item && phase?.primary ? blockedReason(phase.primary, item, phase) : null);
  // ⌘↵ runs the primary from any pane (#441): the button shows the chord, its tooltip spells it out.
  const startChord = $derived(chordFor('work.start'));
  const primaryTip = $derived(
    startChord && phase
      ? `${phase.primaryLabel} (${formatChord(startChord).join(currentPlatform() === 'macos' ? '' : '+')})`
      : undefined,
  );
</script>

{#if settings.trackerViews}
  {#if item && phase && head}
    <section
      class="work-header"
      aria-label={t('Work item')}
      data-testid="work-header"
      data-phase={phase.id}
      data-mark={head.stage.mark}
    >
      <span class="why" data-testid="work-why">{head.why}</span>
      <span class="stage"
        ><LineTrack color={projects.byId(item.project_id)?.color} {...lineOf(head.stage)} /></span
      >
      {#if phase.primary}
        <!-- The wrapper carries the blocked reason: a disabled button shows no tooltip in WebKit. -->
        <span class="primary" title={primaryBlocked ?? (phase.id === 'failed' ? phase.detail : primaryTip)}>
          <Button
            size="sm"
            variant="primary"
            disabled={primaryBlocked !== null}
            chord={startChord}
            data-testid="work-primary"
            onclick={() => void runPrimary(item)}
          >
            {phase.primaryLabel}
          </Button>
        </span>
      {/if}
    </section>
  {:else}
    <section class="work-header muted" data-testid="work-header">{t('Work item not found')}</section>
  {/if}
{/if}

<style>
  .work-header {
    display: flex;
    flex: none;
    align-items: center;
    padding: var(--k-space-2) var(--k-space-3);
    border-bottom: 1px solid var(--k-border);
    font-size: var(--k-font-size-sm);
    flex-wrap: wrap;
    gap: var(--k-space-2) var(--k-space-3);
  }

  .why {
    flex: 1 1 100%;
    min-width: 0;
    color: var(--k-fg-muted);
  }

  /* Room for the six names in French and German (~240px, #438, DESIGN §6.14); 300px leaves the text block room above the 640px drop. */
  .stage {
    flex: 1 1 100%;
    min-width: 0;
  }

  .primary {
    display: inline-flex;
    flex: none;
  }

  /* A long primary label ("Retry …") ellipsises instead of pushing the strip out. */
  .primary :global(.k-button) {
    max-width: 28ch;
  }

  .primary :global(.k-button .label) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .muted {
    color: var(--k-fg-subtle);
  }
</style>
