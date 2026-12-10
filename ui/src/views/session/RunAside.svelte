<script lang="ts">
  import type { WorkflowRunDetail } from '$lib/gen';
  import { formatDate, t } from '$lib/i18n/index.svelte';

  import type { WorkflowRecentRun } from '$lib/gen';

  import type { BaseRow } from '../home/rows';
  import { decisionsOf, findingsOf } from './run';
  import RunSteer from './RunSteer.svelte';

  let { detail, run, row }: { detail: WorkflowRunDetail; run: WorkflowRecentRun; row: BaseRow } = $props();

  const decisions = $derived(decisionsOf(detail.facts));
  const findings = $derived(findingsOf(detail.facts));
  const open = $derived(findings.filter((f) => !f.fact.resolved).length);
  const hhmm = (ms: number | null) =>
    ms == null ? '' : formatDate(ms, { hour: '2-digit', minute: '2-digit' });
  const whence = (f: { source: (typeof detail.facts)[number]['source']; at_ms: number | null }) =>
    f.source.kind === 'args'
      ? t('Before the run')
      : f.source.kind === 'result'
        ? t('At the end')
        : [f.source.step, hhmm(f.at_ms)].filter(Boolean).join(', ');
  const SEVERITY = { high: 'High', medium: 'Medium', low: 'Low' } as const;
</script>

<div data-testid="run-aside-body">
  <div data-testid="run-steer-slot"><RunSteer {detail} {run} {row} /></div>
  <section class="block" aria-label={t('Decisions on this run')} data-testid="run-decisions">
    <h2 class="label">{t('Decisions on this run')}</h2>
    {#if decisions.length}
      <ul>
        {#each decisions as d, i (i)}
          <li>
            <strong class="k-selectable">{d.fact.what}</strong>
            {#if d.fact.why}<p class="why k-selectable">{d.fact.why}</p>{/if}
            <p class="meta">{whence(d)}</p>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="meta">{t('No decisions reported.')}</p>
    {/if}
  </section>
  <section class="block" aria-label={t('Findings')} data-testid="run-findings">
    <h2 class="label">
      {t('Findings')}{#if findings.length}<span class="meta">
          {t('{open} open, {resolved} resolved', { open, resolved: findings.length - open })}</span
        >{/if}
    </h2>
    {#if findings.length}
      <ul>
        {#each findings as f, i (i)}
          <li class:done={f.fact.resolved}>
            <p class="text k-selectable">
              {#if f.fact.severity}<strong>{t(SEVERITY[f.fact.severity])}</strong>{/if}
              {f.fact.text}
            </p>
            <p class="meta">
              {[f.source.kind === 'agent' ? f.source.step : null, f.fact.resolved ? t('Resolved') : null]
                .filter(Boolean)
                .join(', ')}
            </p>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="meta">{t('No findings reported.')}</p>
    {/if}
  </section>
</div>

<style>
  .block {
    padding: var(--k-s3) var(--k-s5);
    min-width: 0;
  }
  .label {
    display: flex;
    gap: var(--k-s2);
    align-items: baseline;
    margin: 0 0 var(--k-s2);
    font: var(--type-label);
    color: var(--ink-2);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding: var(--k-s1) 0;
    font: var(--type-body);
    color: var(--ink-1);
    overflow-wrap: anywhere;
  }
  li.done {
    color: var(--ink-3);
  }
  p {
    margin: 0;
  }
  .why {
    color: var(--ink-2);
  }
  .meta {
    font: var(--type-meta);
    color: var(--ink-3);
  }
</style>
