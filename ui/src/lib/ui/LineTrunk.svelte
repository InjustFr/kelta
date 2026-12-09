<script lang="ts">
  // The project trunk in Home's 24px left gutter (#658): the project's line, 4px, as a stroke only.
  // `head`: the lane header's 12×4 swatch, the trunk running down from it; otherwise a row's 45° branch off the trunk.
  import { projectLine } from '$lib/theme/projectColor';

  let {
    color,
    head = false,
    end = false,
  }: { color: string | null | undefined; head?: boolean; end?: boolean } = $props();

  const line = $derived(projectLine(color) ?? { color: 'var(--rule-2)', cased: false });
  const d = $derived(head ? `M2 14H14${end ? '' : 'M8 14V28'}` : 'M8 0V28M8 0V6L16 14H24');
</script>

<svg
  class="k-line-trunk"
  width="24"
  height="28"
  viewBox="0 0 24 28"
  aria-hidden="true"
  data-testid="line-trunk"
>
  <path {d} fill="none" stroke-width="4" stroke-linejoin="round" style:stroke={line.color} />
  {#if line.cased}
    <path {d} fill="none" stroke-width="1" stroke-linejoin="round" style:stroke="var(--ground)" />
  {/if}
</svg>

<style>
  .k-line-trunk {
    display: block;
    flex: none;
  }
</style>
