<script lang="ts">
  import type { WorkflowRecentRun, WorkflowRunDetail } from '$lib/gen';
  import { formatDate, t, tn } from '$lib/i18n/index.svelte';
  import { relativeTime } from '$lib/ui/format';

  import { runDuration } from '../../shell/labels';
  import { questionOf, STEP_WORD, timelineOf } from './run';

  interface Props {
    detail: WorkflowRunDetail | null;
    error: string | null;
    run: WorkflowRecentRun;
  }
  let { detail, error, run }: Props = $props();

  const hhmm = (ms: number | null) =>
    ms == null ? '' : formatDate(ms, { hour: '2-digit', minute: '2-digit' });
  const ended = $derived(run.status != null);
  const failed = $derived(run.outcome === 'failed');
  const question = $derived(detail && run.outcome === 'needs_you' ? questionOf(detail) : null);
  const groups = $derived(detail ? timelineOf(detail) : []);
  const agents = $derived(detail?.steps.flatMap((s) => s.agents) ?? []);
  const working = $derived(agents.filter((a) => a.state === 'running'));
  const nowStep = $derived(detail?.steps.find((s) => s.state === 'running')?.title ?? run.phase);
  const lastStep = $derived(groups[0]?.step ?? null);
  const lastAgent = $derived(lastStep?.agents.at(-1) ?? null);
  const endWord = $derived(t(run.status === 'killed' ? 'Stopped' : failed ? 'Failed' : 'Done'));
  const okWord = (ok: boolean | null) => t(ok == null ? 'In progress' : ok ? 'Passed' : 'Failed');
</script>

<section class="run-centre" aria-label={t('Activity')} data-testid="run-centre">
  {#if error}
    <p class="muted" data-testid="run-error">{t("Kelta can't read this run's files.")}</p>
    <p class="meta k-selectable">{error}</p>
  {:else if !detail}
    <p class="muted" data-testid="run-loading">{t('Reading the run…')}</p>
  {:else}
    {#if question}
      <section class="block" data-testid="run-question">
        <h2 class="label">{t('The run asks')}</h2>
        <p class="said k-selectable">{question.text}</p>
        {#if question.options.length}
          <ol class="options">
            {#each question.options as o, i (i)}<li class="k-selectable">{o}</li>{/each}
          </ol>
        {/if}
        <p class="meta">{t('Restart the run with your answer, or open the terminal.')}</p>
      </section>
    {/if}

    <section class="block" data-testid="run-now">
      {#if !agents.length}
        <p class="muted">{t('No agent has started yet.')}</p>
      {:else if !ended}
        <h2 class="label">{t('Now: {step}', { step: nowStep })}</h2>
        {#each working as a (a.id)}
          <p class="agent">
            <span class="mono">{a.label}</span>
            <span class="doing" title={a.doing ?? undefined}>{a.doing ?? t('Starting…')}</span>
          </p>
        {/each}
      {:else}
        <h2 class="label">
          {t('Last step: {step}', { step: lastStep?.title ?? run.phase })}, {endWord}
          {run.ended_at_ms ? relativeTime(run.ended_at_ms) : ''}
        </h2>
        {#if lastAgent?.doing}<p class="doing" title={lastAgent.doing}>{lastAgent.doing}</p>{/if}
      {/if}
    </section>

    {#if groups.length}
      <section class="block" data-testid="run-timeline">
        <h2 class="label">{t('Activity')}</h2>
        {#each groups as g (g.step.title)}
          <details class="group" open={g.open} data-testid="run-step" data-step={g.step.title}>
            <summary>
              <span class="step">{g.step.title}</span>
              <span class="meta">{t(STEP_WORD[g.step.state])}</span>
              <span class="meta">{tn('{n} agent', '{n} agents', g.step.agents.length)}</span>
            </summary>
            <ol class="entries">
              {#each g.entries as e, i (i)}
                <li>
                  <time class="k-num">{hhmm(e.at)}</time>
                  <span class="text">
                    {#if e.line.kind === 'started'}
                      {t('{label} started', { label: e.line.label })}{#if e.line.model}<span
                          class="meta model">{e.line.model}</span
                        >{/if}
                    {:else if e.line.kind === 'finished'}
                      {e.line.ms == null
                        ? t('{label} finished', { label: e.line.label })
                        : t('{label} finished in {duration}', {
                            label: e.line.label,
                            duration: runDuration(e.line.ms),
                          })}
                      {#if e.line.result}
                        <details class="result">
                          <summary>{t('Result')}</summary>
                          <pre class="code k-selectable">{e.line.result}</pre>
                        </details>
                      {/if}
                    {:else if e.line.kind === 'command'}
                      <code class="cmd" class:bad={e.line.ok === false}>{e.line.command}</code>
                      <span class="meta">{okWord(e.line.ok)}</span>
                    {:else if e.line.kind === 'note'}
                      {t('Note: {text}', { text: e.line.text })}
                    {:else}
                      {t('Asked: {text}', { text: e.line.text })}
                    {/if}
                  </span>
                </li>
              {/each}
            </ol>
          </details>
        {/each}
        {#if detail.ignored_facts > 0}
          <p class="meta">
            {t('{n} reported facts were ignored (invalid or over the limit).', { n: detail.ignored_facts })}
          </p>
        {/if}
      </section>
    {/if}

    {#if ended && detail.result}
      <details class="block" data-testid="run-result">
        <summary>{t('What the run returned')}</summary>
        <pre class="code k-selectable">{detail.result}</pre>
      </details>
    {/if}
    {#if ended && !failed && detail.logs.length}
      <details class="block" data-testid="run-log">
        <summary>{tn('Log ({n} line)', 'Log ({n} lines)', detail.logs.length)}</summary>
        <ol class="logs k-selectable">
          {#each detail.logs as l, i (i)}<li>{l}</li>{/each}
        </ol>
      </details>
    {/if}
  {/if}
</section>

<style>
  .run-centre {
    display: flex;
    flex-direction: column;
    gap: var(--k-s4);
    min-width: 0;
  }
  .block {
    min-width: 0;
  }
  .label {
    margin: 0 0 var(--k-s2);
    font: var(--type-label);
    color: var(--ink-2);
  }
  .said {
    margin: 0 0 var(--k-s2);
    max-width: 720px;
    font: var(--type-body);
    color: var(--ink-1);
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .options {
    margin: 0 0 var(--k-s2);
    padding-left: var(--k-s5);
    font: var(--type-body);
    color: var(--ink-1);
    overflow-wrap: anywhere;
  }
  .muted,
  .meta {
    margin: 0;
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .agent {
    display: flex;
    gap: var(--k-s2);
    margin: 0 0 var(--k-s1);
    min-width: 0;
    font: var(--type-body);
  }
  .mono,
  .cmd,
  .code {
    font: var(--type-code);
  }
  .mono {
    flex: none;
    color: var(--ink-2);
  }
  .doing {
    display: -webkit-box;
    margin: 0;
    min-width: 0;
    overflow: hidden;
    font: var(--type-body);
    color: var(--ink-2);
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
  .group {
    border-top: 1px solid var(--rule-1);
    padding: var(--k-s1) 0;
  }
  .group > summary {
    display: flex;
    gap: var(--k-s3);
    align-items: baseline;
    cursor: pointer;
  }
  .step {
    font: var(--type-body);
    font-weight: 600;
    color: var(--ink-1);
  }
  .entries {
    margin: var(--k-s1) 0 0;
    padding: 0;
    list-style: none;
  }
  .entries li {
    display: flex;
    gap: var(--k-s3);
    padding: 2px 0;
    min-width: 0;
    font: var(--type-body);
    color: var(--ink-2);
  }
  time {
    flex: none;
    min-width: 5ch;
    color: var(--ink-3);
  }
  .text {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .model {
    margin-inline-start: var(--k-s2);
  }
  .cmd {
    overflow-wrap: anywhere;
    color: var(--ink-1);
  }
  .cmd.bad {
    box-shadow: inset 2px 0 0 var(--fail);
    padding-left: var(--k-s1);
  }
  .result summary,
  .block > summary {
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
  .logs {
    margin: var(--k-s1) 0 0;
    padding: 0;
    list-style: none;
    font: var(--type-code);
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  @media (forced-colors: active) {
    .cmd.bad {
      box-shadow: none;
      border-left: 2px solid;
    }
  }
</style>
