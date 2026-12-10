<!-- The K-junction mark (#649): a 4px ink trunk with two 45° branches (teal up, violet down), then the name. Lit (#820): the upper branch turns amber while decisions wait. -->
<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';

  let { lit = false }: { lit?: boolean } = $props();
</script>

<span class="k-mark" class:lit data-testid="mark">
  <svg
    width="16"
    height="20"
    viewBox="0 0 16 20"
    stroke-width="4"
    role={lit ? 'img' : undefined}
    aria-label={lit ? t('Decisions wait') : undefined}
    aria-hidden={lit ? undefined : 'true'}
  >
    <line class="upper" x1="5" y1="10" x2="13" y2="2" />
    <line class="lower" x1="5" y1="10" x2="13" y2="18" />
    <line class="trunk" x1="5" y1="2" x2="5" y2="18" />
  </svg>Kelta</span
>

<style>
  .k-mark {
    display: inline-flex;
    align-items: center;
    gap: var(--k-s2);
    color: var(--ink-1);
    font: 800 18px/24px var(--k-font-ui);
    letter-spacing: -0.02em;
  }

  .trunk {
    stroke: var(--ink-1);
  }

  .upper {
    stroke: var(--line-teal);
  }

  .lit .upper {
    stroke: var(--signal-mark);
  }

  .lower {
    stroke: var(--line-violet);
  }
</style>
