<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { STATE_MARK } from '$lib/state';

  import { shownState, trackOf, wordOf } from '../home/lanes';
  import { openPage, type BaseRow } from '../home/rows';

  let { runs }: { runs: BaseRow[] } = $props();

  function stepOf(r: BaseRow): string {
    const step = trackOf(r)?.station ?? r.run?.phase ?? '';
    return step === 'Other' ? '' : step;
  }
</script>

<h2 class="label">{t('Workflow runs')}</h2>
<ul data-testid="session-runs">
  {#each runs as r (r.id)}
    {@const step = stepOf(r)}
    {@const word = wordOf(r)}
    <li>
      <button
        type="button"
        class:muted={r.state === 'finished'}
        data-testid="session-run"
        data-id={r.id}
        onclick={() => openPage(r)}
      >
        <span class="name"
          >{#if r.key}<span class="key">{`${r.key} `}</span>{/if}{r.title}</span
        >
        <span class="meta"
          >{step}{#if word}{step ? ', ' : ''}<span class="word" data-mark={STATE_MARK[shownState(r)]}
              >{t(word)}</span
            >{/if}</span
        >
      </button>
    </li>
  {/each}
</ul>

<style>
  .label {
    margin: 0 0 var(--k-s2);
    font: var(--type-label);
    color: var(--ink-2);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  button {
    display: block;
    width: 100%;
    padding: var(--k-s2) 0;
    border: 0;
    border-bottom: 1px solid var(--rule-1);
    background: transparent;
    color: var(--ink-1);
    font: var(--type-body);
    text-align: left;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  button:hover {
    background: var(--k-bg-hover);
  }
  .muted {
    color: var(--ink-3);
  }
  .name,
  .meta {
    display: block;
  }
  .key {
    color: var(--ink-3);
  }
  .meta {
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .word {
    font-weight: 600;
  }
  .word[data-mark='needs'] {
    color: var(--signal-text);
  }
  .word[data-mark='failed'] {
    color: var(--fail);
  }
</style>
