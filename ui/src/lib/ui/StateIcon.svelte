<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { STATE_ICON, STATE_MARK, STATE_WORD, type RunState } from '$lib/state';

  import Icon from './Icon.svelte';

  // State icon (DIRECTION §7): its mark colour; the word is beside it or is its accessible name.
  interface Props {
    state: RunState | null;
    /** Shows the state word beside the icon, which is then decorative. */
    label?: boolean;
    /** Accessible name when no word sits beside the icon, in place of the generic state word. */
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
  /* state colours are marks, never text (§6.2): only the icon takes it, the word keeps the row's colour */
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
