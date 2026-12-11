<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectId, TicketItem } from '$lib/gen';
  import { ticketKey } from '$lib/stores/tickets.svelte';
  import { Button, Menu, currentPlatform, formatChord } from '$lib/ui';
  import { macKeymap } from '$lib/ui/keymap.svelte';

  import { chordFor } from '../../shell/labels';
  import { ticketCtx } from '../plugins/actions';
  import PluginActions from '../plugins/PluginActions.svelte';
  import { blockedReason, MORE_CHORD, TICKET_ACTIONS, type TicketAction } from './caps';
  import { workflows } from './workflow.svelte';

  interface Props {
    item: TicketItem;
    branch: string | null;
    resume: boolean;
    mine?: boolean;
    onrun: (action: TicketAction) => void;
    projectId?: ProjectId | null;
  }

  let { item, branch, resume, mine = false, onrun, projectId = null }: Props = $props();

  const pluginCtx = $derived(ticketCtx(item.ticket.ref, item.work_item_id, item.project_ids, projectId));

  const LABELS: Record<TicketAction, string> = $derived({
    start: t('Start work'),
    move: t('Move'),
    pr: t('Open PR'),
    assign: t('Assign to me'),
    unassign: t('Unassign'),
    comment: t('Comment'),
    block: t('Block ticket'),
    refine: t('Refine with Claude'),
    workflow: t('Run workflow…'),
    branch: t('Copy branch'),
    browser: t('Open in browser'),
    tag: t('Tags…'),
    another: t('Start another PR'),
  });
  const ROW: readonly TicketAction[] = ['start', 'move', 'pr', 'comment'];
  const mac = currentPlatform() === 'macos';
  const chordText = (c: string): string => formatChord(c).join(mac ? '' : '+');

  const actions = $derived(
    TICKET_ACTIONS.filter(
      (a) => (a.id !== 'unassign' || item.ticket.assignee) && (a.id !== 'assign' || !mine),
    ).map((a) => ({
      ...a,
      label:
        a.id === 'start' && resume
          ? t('Resume work')
          : a.id === 'pr' && item.prs.length > 1
            ? t('Open PRs')
            : a.id === 'block' && item.ticket.blocked
              ? t('Unblock ticket')
              : LABELS[a.id],
      reason: blockedReason(a.id, item, branch, workflows[ticketKey(item.ticket.ref)]),
      chord: a.key === a.key.toLowerCase() ? a.key : `shift+${a.key.toLowerCase()}`,
    })),
  );
  const row = $derived(actions.filter((a) => ROW.includes(a.id) && (a.id !== 'pr' || item.prs.length > 0)));
  const more = $derived(actions.filter((a) => !ROW.includes(a.id)));

  let moreBtn = $state<HTMLElement>();
  let menu = $state<{ x: number; y: number } | null>(null);

  export function openMore(): void {
    const r = moreBtn?.getBoundingClientRect();
    menu = { x: r?.left ?? 0, y: (r?.bottom ?? 0) + 2 };
  }
</script>

<div class="bar" role="toolbar" aria-label={t('Ticket actions')}>
  {#each row as a (a.id)}
    <Button
      size="sm"
      variant={a.id === 'start' ? 'primary' : 'ghost'}
      chord={a.chord}
      class={a.reason ? 'off' : ''}
      aria-label={a.label}
      aria-keyshortcuts={a.key === a.key.toLowerCase() ? a.key : `Shift+${a.key}`}
      aria-disabled={a.reason ? 'true' : undefined}
      title={a.reason ?? `${a.label} (${chordText(a.chord)})`}
      data-action={a.id}
      onclick={() => {
        if (!a.reason) onrun(a.id);
      }}
    >
      {a.label}
    </Button>
  {/each}
  <span class="more" bind:this={moreBtn}>
    <Button
      size="sm"
      variant="ghost"
      icon="ellipsis"
      aria-haspopup="menu"
      aria-expanded={menu !== null}
      aria-keyshortcuts={macKeymap(currentPlatform()) ? 'Meta+.' : 'Control+Shift+.'}
      title={t('More actions ({keys})', { keys: chordText(chordFor('work.menu') ?? MORE_CHORD) })}
      onclick={openMore}>{t('More')}</Button
    >
  </span>
  <PluginActions kind="ticket" ctx={pluginCtx} />
</div>
{#if menu}
  <Menu
    items={more.map((a) => ({
      id: a.id,
      label: a.label,
      kbd: a.chord,
      key: a.key,
      reason: a.reason,
    }))}
    x={menu.x}
    y={menu.y}
    label={t('More actions')}
    onselect={(id) => onrun(id as TicketAction)}
    onclose={() => {
      menu = null;
      moreBtn?.querySelector('button')?.focus();
    }}
  />
{/if}

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--k-space-1) var(--k-space-2);
  }

  .bar :global(.k-button.primary) {
    margin-right: var(--k-space-3);
  }

  .more {
    display: inline-flex;
  }

  .bar :global(.k-button.off) {
    opacity: 0.55;
    cursor: default;
  }

  .bar :global(.k-button.ghost.off:hover) {
    background: transparent;
  }
</style>
