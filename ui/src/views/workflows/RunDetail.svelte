<script lang="ts">
  // The run detail (#583, DIRECTION §5.3): result, phases with their agents, last log lines and links, beside the line diagram.
  import { t } from '$lib/i18n/index.svelte';
  import type { SessionId, WorkflowBoardRun } from '$lib/gen';
  import { reasonOfRun, type RunState } from '$lib/state';
  import { sessions, settings } from '$lib/stores';
  import { Button, Icon, IconButton, StateIcon } from '$lib/ui';

  import { anchorOf, runStopReason, stopRun } from '../../shell/stop.svelte';
  import { detailPhases } from './board';

  interface Props {
    run: WorkflowBoardRun;
    state: RunState;
    title: string;
    /** The run's Kelta session: Claude's phases, agents and logs come from it. */
    sessionId: SessionId | undefined;
    /** Unset when no session can open. */
    onsession?: () => void;
    onticket: () => void;
    onreview: () => void;
    onclose: () => void;
  }
  let { run, state: runState, title, sessionId, onsession, onticket, onreview, onclose }: Props = $props();

  // Once per session; workflow.updated keeps the store current.
  $effect(() => void (sessionId && sessions.loadRuns(sessionId)));
  const claude = $derived(
    sessionId ? sessions.runs[sessionId]?.find((r) => r.run_id === run.run_id) : undefined,
  );
  // Why it failed or stopped, else its outcome: replaces the bare status that read "Failed failed" (#651).
  const reason = $derived(reasonOfRun(run) ?? run.result_status);
  const phases = $derived(detailPhases(run, claude));
  const logs = $derived(claude?.logs.slice(-10) ?? []);
  const browser = $derived(!settings.trackerViews);
  const stopWhy = $derived(runStopReason(run));
  let el = $state<HTMLElement | null>(null);
  // The keys follow the detail on open; Esc hands them back to the pane.
  $effect(() => el?.focus({ preventScroll: true }));
</script>

<aside class="detail" data-testid="run-detail" aria-label={title} tabindex="-1" bind:this={el}>
  <header>
    <StateIcon state={runState} label />
    <span class="grow"></span>
    <IconButton icon="x" label={t('Close')} size="sm" onclick={onclose} />
  </header>
  {#if reason}<p class="result" data-testid="run-reason" title={reason}>{reason}</p>{/if}
  <h3 class="title" {title}>{title}</h3>
  <ol class="phases">
    {#each phases as p (p.title)}
      <li data-phase={p.title}>
        <span class="phase">{p.title}</span>
        {#each p.agents as a (a.id)}
          <span class="agent">
            <Icon
              name={a.done ? 'circle-check' : 'circle-dot'}
              size={14}
              label={a.done ? t('Finished') : t('Working')}
            />
            <span class="label" title={a.label}>{a.label}</span>
          </span>
        {/each}
      </li>
    {/each}
  </ol>
  {#if logs.length}<pre class="logs">{logs.join('\n')}</pre>{/if}
  <div class="links">
    {#if run.status == null}<Button
        size="sm"
        variant="ghost"
        icon="square"
        data-testid="run-stop"
        disabled={!!stopWhy}
        title={stopWhy ?? undefined}
        onclick={(e) => void stopRun(run, anchorOf(e.currentTarget))}>{t('Stop')}</Button
      >{/if}
    {#if onsession}<Button size="sm" variant="ghost" icon="bot" onclick={onsession}
        >{t('Open session')}</Button
      >{/if}
    {#if run.ticket}
      <Button
        size="sm"
        variant="ghost"
        icon="ticket"
        title={browser ? t('Open in browser') : undefined}
        onclick={onticket}
      >
        {t('Ticket')}{#if browser}<Icon name="external-link" size={12} />{/if}
      </Button>
    {/if}
    {#if run.review}
      <Button
        size="sm"
        variant="ghost"
        icon="git-pull-request"
        title={browser ? t('Open in browser') : undefined}
        onclick={onreview}
      >
        {t('Pull request')}{#if browser}<Icon name="external-link" size={12} />{/if}
      </Button>
    {/if}
  </div>
  {#if run.status == null && stopWhy}<p class="why" data-testid="run-stop-reason">{stopWhy}</p>{/if}
</aside>

<style>
  .detail {
    width: 360px;
    height: 100%;
    overflow: auto;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: var(--k-space-3);
    padding: var(--k-space-3) var(--k-space-4);
    border-left: 1px solid var(--k-line);
    background: var(--k-bg);
    animation: k-sheet-in var(--k-dur-panel) var(--k-ease);
    outline: none;
  }

  header {
    display: flex;
    align-items: center;
    gap: var(--k-space-2);
  }

  .grow {
    flex: 1;
  }

  .result::first-letter {
    text-transform: uppercase;
  }
  .result {
    margin: 0;
    font-family: var(--k-font-mono);
    font-size: var(--k-font-size-sm);
    overflow-wrap: anywhere;
  }

  .title {
    margin: 0;
    font-size: var(--k-font-size);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .phases {
    list-style: none;
    margin: 0 0 0 var(--k-space-1);
    padding: 0 0 0 var(--k-space-3);
    border-left: 2px solid var(--k-line-strong);
    display: flex;
    flex-direction: column;
    gap: var(--k-space-2);
  }

  .phase {
    display: block;
    font-size: var(--k-font-size-sm);
    color: var(--k-fg-muted);
  }

  .agent {
    display: flex;
    align-items: center;
    gap: var(--k-space-1);
    min-width: 0;
  }

  .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .logs {
    margin: 0;
    padding: var(--k-space-2);
    border-radius: var(--k-r-control);
    background: var(--k-bg-sunken);
    font-family: var(--k-font-mono);
    font-size: var(--k-font-size-xs);
    white-space: pre-wrap;
    word-break: break-all;
  }

  .why {
    margin: 0;
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-subtle);
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: var(--k-space-2);
  }
</style>
