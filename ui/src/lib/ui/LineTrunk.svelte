<script lang="ts">
  import { projectLine } from '$lib/theme/projectColor';

  import { compact } from './density';

  type Variant = 'head' | 'through' | 'row';

  let {
    color,
    variant = 'row',
    end = false,
    dim = false,
    nest,
  }: {
    color: string | null | undefined;
    variant?: Variant;
    end?: boolean;
    dim?: boolean;
    nest?: { first: boolean; last: boolean } | undefined;
  } = $props();

  const line = $derived(projectLine(color) ?? { color: 'var(--rule-2)', cased: false });
  const h = $derived(variant === 'row' ? (compact.current ? 44 : 52) : 28);
  const cy = $derived(variant === 'row' ? h - (compact.current ? 13 : 15) : 14);
  const x = $derived(nest ? 20 : 8);
  const child = $derived(
    nest ? `M${nest.first ? '8 0L20 12' : '20 0'}V${nest.last ? `${cy - 8}l2 2` : h}` : '',
  );
  const trunk = $derived(
    variant === 'head'
      ? `M2 14H14${end ? '' : 'M8 14V28'}`
      : variant === 'through'
        ? 'M8 0V28'
        : `M8 0V${h}${child}`,
  );
  const branch = $derived(`M${x} ${cy - 8}L${x + 8} ${cy}H${x + 16}`);
</script>

<svg
  class="k-line-trunk"
  class:row={variant === 'row'}
  width={variant === 'row' ? '100%' : 24}
  height={h}
  aria-hidden="true"
  data-testid="line-trunk"
  data-variant={variant}
>
  {#each line.cased ? [6, 1] : [6] as w (w)}
    <path
      d={trunk}
      fill="none"
      stroke-width={w}
      stroke-linejoin="round"
      style:stroke={w === 6 ? line.color : 'var(--ground)'}
    />
  {/each}
  {#if variant === 'row'}
    <g class="lead" class:dim>
      {#each line.cased ? [6, 1] : [6] as w (w)}
        <path
          d={branch}
          fill="none"
          stroke-width={w}
          stroke-linejoin="round"
          style:stroke={w === 6 ? line.color : 'var(--ground)'}
        />
        <line
          x1={x + 16}
          y1={cy}
          x2="100%"
          y2={cy}
          stroke-width={w}
          style:stroke={w === 6 ? line.color : 'var(--ground)'}
        />
      {/each}
    </g>
  {/if}
</svg>

<style>
  .k-line-trunk {
    display: block;
    flex: none;
  }
  .row {
    grid-row: 1 / 3;
    grid-column: 1 / var(--trunk-end, 3);
    align-self: start;
  }
  .lead.dim {
    opacity: 0.55;
  }
</style>
