<script lang="ts">
  // The selected session's detail beside the Overview list (#580): where it is, what Claude plans, the last
  // lines, and the question to answer when it needs you.
  import { t } from '$lib/i18n/index.svelte';
  import type { ClaudeTaskState, SessionInfo } from '$lib/gen';
  import { sessionTextTail } from '$lib/ipc/commands';
  import { work } from '$lib/stores';
  import { Button, Icon, ICON_FOR } from '$lib/ui';
  import ClaudeAnswer from '$lib/ui/ClaudeAnswer.svelte';

  import type { OverviewRow } from './overview';

  interface Props {
    row: OverviewRow;
    session: SessionInfo;
    onopen: () => void;
    onleave: () => void;
  }
  let { row, session, onopen, onleave }: Props = $props();

  const TAIL_LINES = 20;
  const branch = $derived((session.work_item_id && work.get(session.work_item_id)?.branch) || null);
  const tasks = $derived(session.claude?.tasks ?? []);

  const MARK: Record<ClaudeTaskState, { icon: string; label: () => string }> = {
    completed: { icon: 'circle-check', label: () => t('Completed') },
    in_progress: { icon: 'circle-dot', label: () => t('In progress') },
    pending: { icon: 'circle', label: () => t('Pending') },
  };

  let tail = $state({ id: '', text: '' });
  $effect(() => {
    // Reloaded on status and lifecycle changes, not on each output frame (as the peek).
    const id = session.id;
    void session.status;
    void session.lifecycle;
    sessionTextTail({ id, max_lines: TAIL_LINES })
      .then((text) => (tail = { id, text }))
      .catch(() => (tail = { id, text: '' }));
  });
</script>

<aside class="detail" data-testid="overview-detail" data-id={session.id} aria-label={row.title}>
  <h3 class="title" title={row.title}>
    {#if row.key}<span class="k-mono key">{row.key}</span>{/if}{row.title}
  </h3>
  <p class="meta">
    {#if row.project}<span>{row.project.name}</span>{/if}
    {#if branch}
      <span class="branch" data-testid="overview-detail-branch"
        ><Icon name={ICON_FOR.branch} size={14} />{branch}</span
      >
    {/if}
  </p>
  {#if tasks.length}
    <h4 class="k-caption caption"><Icon name={ICON_FOR.tasks} size={14} />{t('Tasks')}</h4>
    <ul class="tasks" data-testid="overview-tasks">
      {#each tasks as k, i (k.id ?? i)}
        <li class={k.state} aria-current={k.state === 'in_progress' ? 'step' : undefined}>
          <Icon name={MARK[k.state].icon} size={14} label={MARK[k.state].label()} /><span>{k.title}</span>
        </li>
      {/each}
    </ul>
  {/if}
  {#if tail.id === session.id && tail.text}<pre
      class="tail"
      data-testid="overview-tail">{tail.text}</pre>{/if}
  {#if row.state === 'needs'}{#key session.id}<ClaudeAnswer {session} {onleave} />{/key}{/if}
  <div><Button variant="primary" size="sm" chord="Enter" onclick={onopen}>{t('Open')}</Button></div>
</aside>

<style>
  /* Slides in 160ms (--k-dur-move = DURATION.move); the motion tokens zero it under reduced motion. */
  .detail {
    grid-column: 2;
    grid-row: 1 / -1;
    width: max(360px, 38cqi);
    min-height: 0;
    overflow: auto;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: var(--k-s3);
    padding: var(--k-s3) var(--k-s4);
    border-left: 1px solid var(--k-line);
    background: var(--k-bezel);
    animation: k-sheet-in var(--k-dur-move) var(--k-ease);
  }
  .title {
    margin: 0;
    font-size: var(--k-font-size);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .key {
    margin-right: var(--k-s1);
  }
  .meta {
    display: flex;
    gap: var(--k-s3);
    margin: 0;
    color: var(--k-fg-muted);
    font-size: var(--k-font-size-sm);
  }
  .branch {
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
  }
  .caption {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    margin: 0;
    color: var(--k-fg-muted);
  }
  .tasks {
    display: flex;
    flex-direction: column;
    gap: var(--k-s1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .tasks li {
    display: flex;
    align-items: baseline;
    gap: var(--k-s2);
    color: var(--k-fg-muted);
  }
  .tasks li.in_progress {
    color: var(--k-fg);
    font-weight: 600;
  }
  .tasks li.completed {
    text-decoration: line-through;
  }
  .tail {
    margin: 0;
    padding: var(--k-s2);
    overflow: auto;
    border-radius: var(--k-radius);
    background: var(--k-bg-sunken);
    font-family: var(--k-font-mono);
    font-size: var(--k-font-size-xs);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
