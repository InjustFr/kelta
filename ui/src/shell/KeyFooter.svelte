<script module lang="ts">
  /** One footer entry: the action ids whose chords show (several: a `first–last` range when `range`), and its word. `keep`: never the one hidden when the line runs out. */
  export interface FooterKey {
    ids: readonly string[];
    /** Literal chords shown in place of the ids' own (keys that are no action, like the ones of a field). */
    chords?: readonly string[];
    label?: string;
    range?: boolean;
    keep?: boolean;
  }
</script>

<script lang="ts">
  // The context footer (#661): a 28px line with only the keys valid for what has focus. The one place keycaps live
  // besides tooltips and menus; Home, Workflows and (#657, #658) the work pages share it.
  import { actionMeta } from '$lib/actions';
  import { t } from '$lib/i18n/index.svelte';
  import { Kbd } from '$lib/ui';

  import { chordFor } from './labels';

  let { keys }: { keys: readonly FooterKey[] } = $props();

  const shown = $derived(
    keys.flatMap((k) => {
      const chords = k.chords ?? k.ids.map(chordFor);
      if (chords.some((c) => c === undefined)) return [];
      return [
        {
          chords: chords as string[],
          range: !!k.range,
          keep: !!k.keep,
          label: k.label ?? t(actionMeta(k.ids[0] ?? '')?.label ?? ''),
        },
      ];
    }),
  );

  let bar = $state<HTMLElement>();
  $effect(() => {
    void shown;
    const el = bar;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const items = [...el.children] as HTMLElement[];
      for (const i of items) i.hidden = false;
      const top = items[0]?.offsetTop ?? 0;
      const wraps = (i: HTMLElement) => !i.hidden && i.offsetTop > top;
      const spare = items.filter((i) => !i.dataset.keep).reverse();
      while (items.some(wraps) && spare.length) spare.shift()!.hidden = true;
      for (const i of items) if (wraps(i)) i.hidden = true;
    });
    ro.observe(el);
    return () => ro.disconnect();
  });
</script>

<footer class="key-footer" bind:this={bar} data-testid="key-footer" aria-label={t('Keys')}>
  {#each shown as k (k.label)}
    <span class="item" data-keep={k.keep || undefined}
      >{#each k.chords as c, i (i)}{#if i && k.range}–{/if}<Kbd chord={c} />{/each}<span>{k.label}</span
      ></span
    >
  {/each}
</footer>

<style>
  .key-footer {
    display: flex;
    align-items: center;
    gap: var(--k-s4);
    height: 28px;
    padding: 0 var(--k-s3);
    border-top: 1px solid var(--k-line);
    color: var(--k-fg-muted);
    font-size: var(--k-font-size-xs);
    white-space: nowrap;
    overflow: hidden;
    flex-wrap: wrap;
    align-content: flex-start;
  }
  .item {
    height: 100%;
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
  }
  .item:global([hidden]) {
    display: none;
  }
</style>
