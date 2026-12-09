<script lang="ts">
  // The 12×4 project swatch (#650): the project's line as a stroke, never a fill or a text colour.
  import { projectLine } from '$lib/theme/projectColor';

  let { color }: { color: string | null | undefined } = $props();

  const line = $derived(projectLine(color) ?? { color: 'var(--rule-2)', cased: false });
</script>

<svg
  class="k-line-swatch"
  width="12"
  height="4"
  viewBox="0 0 12 4"
  aria-hidden="true"
  data-testid="line-swatch"
>
  <line x1="0" y1="2" x2="12" y2="2" stroke-width="4" style:stroke={line.color} />
  {#if line.cased}
    <line class="cased" x1="0" y1="2" x2="12" y2="2" stroke-width="1" style:stroke="var(--ground)" />
  {/if}
</svg>

<style>
  .k-line-swatch {
    flex: none;
  }
</style>
