<script lang="ts">
  // Settings › Projects and the new-project sheet offer the six lines (#650). Unset, a new project gets
  // the next line in creation order. A stored hex or
  // `theme:<slot>` moves to its nearest line at startup; until then its snapped line shows pressed.
  import { t } from '$lib/i18n/index.svelte';
  import { LineSwatch } from '$lib/ui';
  import { LINES, lineLabel, storedLine } from '$lib/theme/projectColor';

  interface Props {
    value: string | null;
    onchange: (color: string) => void;
  }

  let { value, onchange }: Props = $props();

  const on = $derived(storedLine(value));
</script>

<div class="lines" role="group" aria-label={t('Colour')}>
  {#each LINES as l (l)}
    <button
      type="button"
      class="line"
      class:on={on === l}
      aria-label={lineLabel(l)}
      title={lineLabel(l)}
      aria-pressed={on === l}
      data-line={l}
      onclick={() => onchange(`line:${l}`)}
    >
      <LineSwatch color={`line:${l}`} />
    </button>
  {/each}
</div>

<style>
  .lines {
    display: flex;
    flex-wrap: wrap;
    gap: var(--k-space-2);
    align-items: center;
  }

  .line {
    display: grid;
    place-items: center;
    width: 24px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: var(--k-radius-sm);
    background: transparent;
    cursor: pointer;
  }

  .line.on {
    box-shadow:
      0 0 0 2px var(--k-bg-float),
      0 0 0 3px var(--k-fg);
  }
</style>
