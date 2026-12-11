<script lang="ts">
  import type { Status } from '$lib/gen';
  import { settings } from '$lib/stores';
  import { resolveProjectColor } from '$lib/theme';

  import { categoryBar } from './group';

  let { status, source = null }: { status: Status; source?: string | null } = $props();

  const mapped = $derived(settings.value()?.sources.find((s) => s.id === source)?.status_colors[status.name]);
</script>

<span class="chip" title={status.name}
  ><span
    class="dot"
    data-status-color={mapped ?? null}
    style:background={resolveProjectColor(mapped) ?? categoryBar(status.category)}
  ></span>{status.name}</span
>

<style>
  .chip {
    display: inline-block;
    max-width: 140px;
    overflow: hidden;
    color: var(--ink-2);
    font-size: var(--k-font-size-xs);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-right: 6px;
    border-radius: 50%;
    vertical-align: calc(0.35em - 3.5px);
  }
</style>
