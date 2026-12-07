<script lang="ts">
  // The work tab's stage strip under the view header (#428, #576): with `app.tracker_views` on, why in one
  // sentence, the stage track and the primary step; always the ⌘. work menu. Key, title and project are in
  // the view header; the strip moves into the Info drawer in #582.
  import { t } from '$lib/i18n/index.svelte';
  import { untrack } from 'svelte';

  import type { TabHeaderProps } from '$app/registry';
  import { settings, tickets, work } from '$lib/stores';
  import { terminalPool } from '$lib/terminal';
  import { Button, currentPlatform, Menu, type MenuItem } from '$lib/ui';
  import { formatChord } from '$lib/ui/format';

  import { chordFor } from '../../shell/labels';
  import { focusedSessionId } from '../../shell/nav';
  import { pluginActions, runPluginAction, workCtx } from '../plugins/actions';
  import { blockedReason, runPrimary, runWorkAction, workMenu, type WorkAction } from './actions';
  import { phaseNow, prOf } from './live';
  import StageTrack from './shared/StageTrack.svelte';
  import { workHeader } from './stage';
  import { workUi } from './ui.svelte';

  let { workItemId }: TabHeaderProps = $props();

  const item = $derived(work.get(workItemId));
  const ticketRef = $derived(item?.ticket ?? null);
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

  // The title (here and in the breadcrumb) comes from the ticket's detail.
  $effect(() => {
    const ref = ticketRef;
    if (ref) untrack(() => void tickets.loadDetail(ref));
  });

  // Enabled plugins' work actions (PLUGINS §4): after the built-ins, no letters.
  const plugin = $derived(pluginActions('work'));

  async function runPlugin(commandId: string): Promise<void> {
    if (!item) return;
    await runPluginAction(commandId, workCtx(item));
  }

  const menuItems = $derived.by((): MenuItem[] => {
    if (!item || !phase) return [];
    const out = workMenu(item, phase);
    plugin.forEach((a, i) =>
      out.push({ id: `plugin:${a.command_id}`, label: a.title, detail: a.plugin, separator: i === 0 }),
    );
    return out;
  });

  const menuPos = $derived.by(() => {
    if (workUi.menu !== workItemId) return null;
    const r = document.querySelector('[data-testid="view-header"]')?.getBoundingClientRect();
    return { x: r ? r.right - 280 : 40, y: (r?.bottom ?? 40) + 2 };
  });

  function onMenu(id: string): void {
    if (!item) return;
    if (id === 'primary') void runPrimary(item);
    else if (id.startsWith('plugin:')) void runPlugin(id.slice('plugin:'.length));
    else void runWorkAction(id as WorkAction['id'], item);
  }

  /** ⌘. is used from inside Claude or nvim: closing the menu gives the keyboard back. */
  function closeMenu(): void {
    workUi.menu = null;
    const sid = focusedSessionId();
    if (sid) terminalPool.focus(sid);
  }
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
      <span class="stage"><StageTrack stage={head.stage} labels /></span>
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

{#if menuPos}
  <Menu
    items={menuItems}
    x={menuPos.x}
    y={menuPos.y}
    label={t('Work')}
    onselect={onMenu}
    onclose={closeMenu}
  />
{/if}

<style>
  .work-header {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--k-space-4);
    padding: var(--k-space-2) var(--k-space-3);
    container: workheader / inline-size;
    border-bottom: 1px solid var(--k-border);
    background: var(--k-bg);
    font-size: var(--k-font-size-sm);
    white-space: nowrap;
  }

  .why {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--k-fg-muted);
  }

  /* Room for the six names in French and German (~240px, #438, DESIGN §6.14); 300px leaves the text block room above the 640px drop. */
  .stage {
    flex: 0 1 300px;
    min-width: 140px;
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

  /* A narrow pane area keeps the sentence and the primary: the track goes first. */
  @container workheader (max-width: 640px) {
    .stage {
      display: none;
    }
  }
</style>
