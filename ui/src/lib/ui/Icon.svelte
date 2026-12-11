<script lang="ts">
  import { ensureIcon, type IconName } from './icons';

  interface Props {
    name: IconName | (string & {});
    size?: number;
    label?: string;
    class?: string;
  }

  let { name, size = 16, label, class: className = '' }: Props = $props();

  let loaded = $state(0);
  $effect(() => void ensureIcon(name)?.then(() => loaded++));
</script>

<svg
  class="k-icon {className}"
  width={size}
  height={size}
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
  focusable="false"
>
  {#key loaded}<use href="#i-{name}" />{/key}
</svg>

<style>
  .k-icon {
    display: inline-block;
    flex: none;
    vertical-align: middle;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
  }
</style>
