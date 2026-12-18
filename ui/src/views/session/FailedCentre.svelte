<script lang="ts">
  import type { WorkflowRunDetail } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import { sessionTextTail } from '$lib/ipc/commands';
  import { sentence } from '$lib/state';
  import { sessions, toasts, ui } from '$lib/stores';
  import { Button, InlineConfirm } from '$lib/ui';
  import { confirmSentence } from '$lib/ui/InlineConfirm.svelte';

  import { inlineConfirm } from '../../shell/confirm.svelte';
  import { chordFor } from '../../shell/labels';
  import { pageKeys } from '../../shell/pageKeys';
  import { detailOf } from '../home/lanes';
  import { bareWork, canDrop, dropQuestion, dropRow, isRunRow, type BaseRow } from '../home/rows';
  import { runWorkflow } from '../tickets/workflow.svelte';
  import { runWorkAction } from '../work/actions';
  import { prOf } from '../work/live';
  import { openPage, retryLabel } from './page';
  import { checksOf, failureOf, lastLines } from './run';

  interface Props {
    row: BaseRow;
    detail?: WorkflowRunDetail | null;
    keys: boolean;
    onreply: (text: string) => void;
    onterminal: () => void;
    onleave: () => void;
  }
  let { row, detail = null, keys, onreply, onterminal, onleave }: Props = $props();

  const ERROR = /error|failed|panicked|timed out/i;
  const reason = $derived(sentence(detailOf(row) ?? t('Failed')));
  const check = $derived(row.item ? prOf(row.item)?.failed_check_names[0] : undefined);
  const failure = $derived(detail ? failureOf(detail) : null);
  const failing = $derived(detail ? checksOf(detail.facts).filter((c) => c.status === 'failed') : []);
  const runRow = $derived(row.run && isRunRow(row) ? row.run : null);
  const blocked = $derived(
    runRow
      ? runRow.ticket
        ? null
        : t('Kelta did not start this run on a ticket')
      : row.item?.state.kind === 'failed' || row.session
        ? null
        : t('Kelta did not start this session'),
  );
  const droppable = $derived(canDrop(row));
  const noTerminal = $derived(bareWork(row));
  const chord = $derived(chordFor('lane.drop') ?? 'mod+backspace');
  const confirming = $derived(inlineConfirm.pending === row.id);

  const sid = $derived(row.session?.id ?? null);
  let tail = $state<string | null>(null);
  $effect(() => {
    if (!sid) return;
    let alive = true;
    sessionTextTail({ id: sid, max_lines: 12 })
      .then((text) => {
        if (alive) tail = text;
      })
      .catch(() => {});
    return () => {
      alive = false;
      tail = null;
    };
  });
  const lines = $derived(
    tail?.trim() ? tail.trimEnd().split('\n') : sid && tail === null ? [] : (detail?.logs.slice(-12) ?? []),
  );

  function retry(): void {
    if (blocked) return;
    if (runRow?.ticket) {
      const key = runRow.ticket.key;
      const from = ui.page?.id;
      void runWorkflow(runRow.ticket, runRow.workflow).then((start) => {
        if (start && !start.running && ui.view === 'overview' && ui.page?.id === from)
          openPage({ id: start.session.id, key, title: row.title, session: null, item: null, run: null });
      });
    } else if (row.item?.state.kind === 'failed') void runWorkAction('retry', row.item);
    else if (row.session?.lifecycle === 'live' && row.session.kind.type === 'claude')
      onreply(t('This failed: “{reason}”. Try again.', { reason }));
    else if (row.session) {
      void sessions.restart(row.session.id).catch((err: unknown) => toasts.error(err, t('Retry')));
    }
  }
  function drop(): void {
    if (droppable && inlineConfirm.press(row.id)) {
      dropRow(row);
      onleave();
    }
  }
  $effect(() => {
    if (!keys) return;
    const off = pageKeys({
      'decision.choose.1': retry,
      ...(noTerminal ? {} : { 'decision.choose.2': onterminal }),
    });
    return () => {
      off();
      inlineConfirm.cancel();
    };
  });
</script>

<section class="failed" data-testid="failed-centre" aria-label={t('Why it failed')}>
  <h2 class="title">{t('Why it failed')}</h2>
  <p class="reason k-selectable" data-testid="failed-reason">{reason}</p>
  {#if check}
    <p class="check k-selectable" data-testid="failed-check">{t('Failing check: {name}', { name: check })}</p>
  {/if}
  {#if failure?.step}
    <p class="meta" data-testid="failed-step">{t('At step {step}', { step: failure.step })}</p>
  {/if}
  {#if failure?.details}
    <p class="details k-selectable" data-testid="failed-details">{failure.details}</p>
  {/if}
  <div class="opts" role="group" aria-label={t('Failed')}>
    <Button
      size="sm"
      data-testid="failed-retry"
      disabled={!!blocked}
      title={blocked ?? undefined}
      onclick={retry}><span class="num">1</span>{retryLabel(row)}</Button
    >
    {#if !noTerminal}
      <Button size="sm" data-testid="failed-terminal" onclick={onterminal}
        ><span class="num">2</span>{t('Open terminal')}</Button
      >
    {/if}
    {#if droppable}
      <Button size="sm" variant="ghost" {chord} data-testid="failed-drop" onclick={drop}>{t('Drop')}</Button>
      {#if confirming}<InlineConfirm question={dropQuestion(row)} {chord} />{/if}
    {/if}
  </div>
  {#if blocked}
    <p class="meta" data-testid="failed-retry-blocked">{blocked}</p>
  {/if}
  {#if failing.length}
    <h3 class="label">{t('Failing checks')}</h3>
    {#each failing as c (c.name)}
      <p class="meta k-selectable" data-testid="failed-check-name">{c.name}</p>
      {#if c.output}
        <ol class="log k-selectable" aria-label={c.name} data-testid="failed-check-output">
          {#each lastLines(c.output) as l, i (i)}
            <li class:err={ERROR.test(l)}>{l}</li>
          {/each}
        </ol>
      {/if}
    {/each}
  {/if}
  {#if lines.length}
    <h3 class="label">{t('Log')}</h3>
    <ol class="log k-selectable" aria-label={t('Log')} data-testid="failed-log">
      {#each lines as l, i (i)}
        <li class:err={ERROR.test(l)}>{l}</li>
      {/each}
    </ol>
  {/if}
  <p class="k-visually-hidden" aria-live="polite">
    {confirming ? confirmSentence(dropQuestion(row), chord) : ''}
  </p>
</section>

<style>
  .failed {
    display: flex;
    flex-direction: column;
    gap: var(--k-s3);
  }
  .title {
    margin: 0;
    font: var(--type-title);
  }
  .reason {
    margin: 0;
    font: var(--type-body);
    color: var(--ink-1);
    max-width: 720px;
    overflow-wrap: anywhere;
  }
  .details {
    margin: 0;
    font: var(--type-body);
    color: var(--ink-2);
    max-width: 720px;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .check,
  .meta {
    margin: 0;
    font: var(--type-meta);
    color: var(--ink-2);
  }
  .label {
    margin: 0;
    font: var(--type-label);
  }
  .log {
    margin: 0;
    padding: var(--k-s1) 0;
    list-style: none;
    font: var(--type-code);
    background: var(--ground);
    border: 1px solid var(--rule-1);
    border-radius: 8px;
    overflow-x: auto;
  }
  .log li {
    padding: 0 var(--k-s3);
    white-space: pre;
    width: max-content;
    min-width: 100%;
    box-sizing: border-box;
    color: var(--ink-2);
  }
  .log li.err {
    color: var(--ink-1);
    box-shadow: inset 2px 0 0 var(--fail);
    background: color-mix(in srgb, var(--fail) 14%, transparent);
  }
  @media (forced-colors: active) {
    .log li.err {
      border-left: 2px solid;
      padding-left: calc(var(--k-s3) - 2px);
    }
  }
  .opts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--k-s1);
  }
  .opts :global(.k-button.sm) {
    height: auto;
    min-height: var(--k-control-height-sm);
    max-width: 100%;
    padding-block: var(--k-s1);
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: left;
  }
  .num {
    margin-right: var(--k-s1);
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }
</style>
