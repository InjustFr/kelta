<script lang="ts">
  import { untrack } from 'svelte';

  import type { FactCheckStatus, WorkflowRecentRun, WorkflowRunDetail } from '$lib/gen';
  import { t, tn } from '$lib/i18n/index.svelte';
  import { LAMP_STATE, type RunState } from '$lib/state';
  import { reviews, tickets } from '$lib/stores';
  import { reviewKey } from '$lib/stores/reducers';
  import { ticketKey } from '$lib/stores/tickets.svelte';
  import { StateIcon } from '$lib/ui';
  import { ICON_FOR } from '$lib/ui/icons';

  import { checksFirst } from '../reviews/pullRequest';
  import { ciGlyph } from '../work/common';
  import Section from '../work/story/Section.svelte';
  import { checksOf, lastLines, lastOf, openLink } from './run';

  interface Props {
    detail: WorkflowRunDetail;
    run: WorkflowRecentRun;
  }
  let { detail, run }: Props = $props();

  const subject = $derived(lastOf(detail.facts, 'subject')?.fact ?? null);
  const key = $derived(run.ticket_key ?? subject?.key ?? null);
  const title = $derived(run.title ?? subject?.title ?? null);
  const url = $derived(subject?.url ?? null);

  const ticketId = $derived(run.ticket ? ticketKey(run.ticket) : null);
  $effect(() => {
    if (ticketId) untrack(() => run.ticket && void tickets.loadDetail(run.ticket));
  });
  const asked = $derived(ticketId ? (tickets.details[ticketId]?.data?.body_md.trim() ?? '') : '');
  const excerpt = $derived(asked.slice(0, 280));

  const prFact = $derived(lastOf(detail.facts, 'pr')?.fact ?? null);
  const pr = $derived(run.pr ?? prFact);
  const prNumber = $derived(pr?.url.match(/(\d+)\/?$/)?.[1] ?? null);
  const prWord = $derived(
    pr?.state === 'merged' ? t('merged') : pr?.state === 'closed' ? t('closed') : t('open'),
  );

  const review = $derived(run.review);
  const reviewId = $derived(review ? reviewKey(review) : null);
  $effect(() => {
    if (reviewId) untrack(() => run.review && void reviews.loadDetail(run.review));
  });
  const loaded = $derived(reviewId ? reviews.details[reviewId] : undefined);
  const ci = $derived(loaded?.data ? checksFirst(loaded.data.checks) : null);

  const checks = $derived(checksOf(detail.facts));
  const count = (s: FactCheckStatus) => checks.filter((c) => c.status === s).length;
  const running = $derived(count('running'));

  const worktree = $derived(lastOf(detail.facts, 'worktree')?.fact ?? null);
  const changed = $derived(detail.changed);

  const STATUS: Record<FactCheckStatus, { state: RunState | null; word: string }> = {
    passed: { state: 'finished', word: 'Passed' },
    failed: { state: 'failed', word: 'Failed' },
    running: { state: 'working', word: 'In progress' },
    skipped: { state: null, word: 'Skipped' },
  };
</script>

<section class="rail" aria-label={t('Run details')} data-testid="run-rail">
  {#snippet subjectBody()}
    {#if key}
      <p class="line">
        <span class="mono">{key}</span>
        {#if title}<span class="wrap">{title}</span>{/if}
      </p>
      {#if url}<p class="line">
          <a href={url} title={url} onclick={(e) => openLink(e, url)}>{t('Open ticket')}</a>
        </p>{/if}
    {/if}
    {#if excerpt}
      <h3 class="label">{t('What you asked for')}</h3>
      <p class="asked k-selectable" title={asked}>{excerpt}</p>
    {:else if detail.args}
      <h3 class="label">{t('Run arguments')}</h3>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <pre class="code k-selectable" tabindex="0">{detail.args}</pre>
    {/if}
  {/snippet}

  <Section
    title={t('Subject')}
    icon={ICON_FOR.ticket}
    summary={key ?? t('No subject reported')}
    open
    testid="run-subject"
    children={key || excerpt || detail.args ? subjectBody : undefined}
  />

  {#if pr}
    <Section
      title={t('Pull request')}
      icon={ICON_FOR.pullRequest}
      summary={`${prNumber ? `#${prNumber} ` : ''}${prWord}`}
      open
      testid="run-pr"
    >
      {#if prFact?.title}<p class="line wrap">{prFact.title}</p>{/if}
      <p class="line"><a href={pr.url} onclick={(e) => openLink(e, pr.url)}>{t('Open pull request')}</a></p>
      {#if !review}
        <p class="muted">{t('Kelta reads CI checks only for the repos of your projects.')}</p>
      {:else if !ci}
        <p class="muted">{loaded?.error ? t('No CI checks') : t('Reading checks…')}</p>
      {:else if ci.length === 0}
        <p class="muted">{t('No CI checks')}</p>
      {:else}
        <ul class="plain" aria-label={t('Checks')} data-testid="run-pr-checks">
          {#each ci as c, i (i)}
            {@const g = ciGlyph(c.state)}
            <li title={g.label}>
              <StateIcon state={LAMP_STATE[g.lamp]} name={g.label} size={14} />
              <span class="wrap">{c.name}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </Section>
  {/if}

  {#if checks.length}
    <Section
      title={t('Checks the run reported')}
      icon={ICON_FOR.tasks}
      summary={[
        t('{passed} passed, {failed} failed', { passed: count('passed'), failed: count('failed') }),
        running ? t('{n} running', { n: running }) : null,
      ]
        .filter(Boolean)
        .join(', ')}
      open
      testid="run-checks"
    >
      <ul class="plain" aria-label={t('Checks the run reported')}>
        {#each checks as c (c.name)}
          {@const s = STATUS[c.status]}
          <li class="check" class:failed={c.status === 'failed'} data-status={c.status}>
            <span class="head">
              <StateIcon state={s.state} name="" size={14} />
              <span class="word">{t(s.word)}</span>
              <span class="wrap">{c.name}</span>
            </span>
            {#if c.command}<code class="cmd">{c.command}</code>{/if}
            {#if c.output}
              <details open={c.status === 'failed'}>
                <summary>{t('Output')}</summary>
                <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                <pre class="code k-selectable" tabindex="0">{lastLines(c.output).join('\n')}</pre>
              </details>
            {/if}
          </li>
        {/each}
      </ul>
    </Section>
  {/if}

  {#snippet changedBody()}
    {#if worktree?.branch}<p class="mono wrap">{worktree.branch}</p>{/if}
    {#if changed && worktree?.path}<p class="mono wrap">{worktree.path}</p>{/if}
  {/snippet}
  {#if worktree}
    <Section
      title={t('Changed so far')}
      icon={ICON_FOR.branch}
      summary={changed
        ? tn(
            '+{insertions} −{deletions} in {n} file',
            '+{insertions} −{deletions} in {n} files',
            changed.files,
            {
              insertions: changed.insertions,
              deletions: changed.deletions,
            },
          )
        : t('Not checked out on this Mac')}
      open
      testid="run-changed"
      children={worktree.branch || (changed && worktree.path) ? changedBody : undefined}
    />
  {/if}
</section>

<style>
  .rail {
    min-width: 0;
  }
  .line {
    display: flex;
    gap: var(--k-s2);
    margin: 0 0 var(--k-s1);
    min-width: 0;
    font: var(--type-body);
  }
  .wrap {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .mono,
  .cmd,
  .code {
    font: var(--type-code);
  }
  .mono {
    margin: 0 0 var(--k-s1);
    color: var(--ink-2);
  }
  .label {
    margin: var(--k-s2) 0 var(--k-s1);
    font: var(--type-label);
    color: var(--ink-3);
  }
  .asked {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    font: var(--type-body);
    color: var(--ink-2);
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    line-clamp: 4;
  }
  .muted {
    margin: 0;
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .plain {
    padding: 0;
    margin: var(--k-s1) 0 0;
    list-style: none;
  }
  .plain li {
    display: flex;
    gap: var(--k-s2);
    align-items: center;
    padding: 2px 0;
    min-width: 0;
  }
  .check {
    flex-direction: column;
    align-items: stretch !important;
    gap: 0 !important;
    padding-left: var(--k-s2) !important;
  }
  .check.failed {
    box-shadow: inset 2px 0 0 var(--fail);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    min-width: 0;
  }
  .word {
    flex: none;
    font: var(--type-meta);
    color: var(--ink-2);
  }
  .cmd {
    display: block;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }
  summary {
    font: var(--type-meta);
    color: var(--ink-2);
    cursor: pointer;
  }
  .code {
    margin: var(--k-s1) 0 0;
    padding: var(--k-s1) var(--k-s2);
    max-height: 16lh;
    overflow: auto;
    white-space: pre;
    background: var(--ground);
    border: 1px solid var(--rule-1);
    border-radius: 8px;
  }
  a {
    color: var(--ink-1);
    text-decoration: underline;
  }
  @media (forced-colors: active) {
    .check.failed {
      box-shadow: none;
      border-left: 2px solid;
    }
  }
</style>
