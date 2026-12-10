<script lang="ts">
  import type { ClaudeTestRun, WorkItem } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import type { RunState } from '$lib/state';
  import { StateIcon } from '$lib/ui';
  import { ICON_FOR } from '$lib/ui/icons';

  import { runDuration } from '../../shell/labels';
  import Section from '../work/story/Section.svelte';
  import { changeText, testSummary } from './plain';

  interface Props {
    tests: readonly ClaudeTestRun[];
    item: WorkItem | null;
    changes: boolean;
  }
  let { tests, item, changes }: Props = $props();

  const STATE: Record<ClaudeTestRun['state'], { icon: RunState | null; word: string }> = {
    passed: { icon: 'finished', word: 'Passed' },
    failed: { icon: 'failed', word: 'Failed' },
    running: { icon: 'working', word: 'In progress' },
    stopped: { icon: null, word: 'Stopped' },
  };
  const changed = $derived(item && changes ? changeText(item) : null);
</script>

{#snippet list()}
  <ul class="plain" aria-label={t('Tests Claude ran')}>
    {#each tests as r (`${r.tool_use_id ?? r.command}|${r.started_ms}`)}
      {@const s = STATE[r.state]}
      <li class="check" class:failed={r.state === 'failed'} data-status={r.state}>
        <span class="head">
          <StateIcon state={s.icon} name="" size={14} />
          <span class="word">{t(s.word)}</span>
          {#if r.exit_code && r.state === 'failed'}
            <span class="word">{t('Exit code {code}.', { code: r.exit_code })}</span>
          {/if}
          {#if r.ended_ms != null}
            <span class="word k-num">{runDuration(r.ended_ms - r.started_ms)}</span>
          {/if}
        </span>
        <code class="cmd">{r.command}</code>
      </li>
    {/each}
  </ul>
{/snippet}
<Section
  title={t('Tests Claude ran')}
  icon={ICON_FOR.tasks}
  summary={testSummary(tests)}
  open
  testid="session-tests"
  children={tests.length ? list : undefined}
/>
{#if item && changed}
  {#snippet branch()}
    <p class="mono">{item.branch}</p>
  {/snippet}
  <Section
    title={t('Changed so far')}
    icon={ICON_FOR.branch}
    summary={changed}
    open
    testid="session-changed"
    children={item.branch ? branch : undefined}
  />
{/if}

<style>
  .plain {
    padding: 0;
    margin: var(--k-s1) 0 0;
    list-style: none;
  }
  .check {
    display: flex;
    flex-direction: column;
    padding: 2px 0 2px var(--k-s2);
    min-width: 0;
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
  .cmd,
  .mono {
    font: var(--type-code);
    overflow-wrap: anywhere;
  }
  .cmd {
    display: block;
    color: var(--ink-3);
  }
  .mono {
    margin: 0;
    color: var(--ink-2);
  }
  @media (forced-colors: active) {
    .check.failed {
      box-shadow: none;
      border-left: 2px solid;
    }
  }
</style>
