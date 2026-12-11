<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { STATE_ICON, STATE_MARK, STATE_WORD, type RunState } from '$lib/state';

  import Icon from './Icon.svelte';

  interface Props {
    state: RunState | null;
    label?: boolean;
    name?: string;
    size?: number;
  }

  let { state, label = false, name, size = 16 }: Props = $props();
  const word = $derived(state ? t(STATE_WORD[state]) : '');
</script>

{#if state}
  <span class="k-state {STATE_MARK[state]}" data-state={state}>
    <Icon name={STATE_ICON[state]} {size} label={label ? undefined : (name ?? word)} />
    {#if label}<span class="word">{word}</span>{/if}
  </span>
{/if}

<style>
  .k-state {
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
    min-width: 0;
  }
  .k-state :global(.k-icon) {
    color: var(--c);
  }
  .word {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .working {
    --c: var(--k-state-working);
  }
  .needs {
    --c: var(--k-state-needs);
  }
  .done {
    --c: var(--k-state-done);
  }
  .failed {
    --c: var(--k-state-failed);
  }
  .idle {
    --c: var(--k-state-idle);
  }
</style>
