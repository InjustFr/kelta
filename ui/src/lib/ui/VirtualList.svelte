<script lang="ts" generics="T">
  import { untrack, type Snippet } from 'svelte';

  import { glide, fadeMove } from './motion';

  interface Props {
    items: readonly T[];
    itemHeight: number;
    measure?: boolean;
    overscan?: number;
    key?: (item: T, index: number) => string | number;
    row: Snippet<[T, number]>;
    label?: string;
    onend?: () => void;
    endThreshold?: number;
    sticky?: (item: T) => boolean;
  }

  let {
    items,
    itemHeight,
    measure = false,
    overscan = 6,
    key = (_item: T, index: number) => index,
    row,
    label,
    onend,
    endThreshold = 10,
    sticky,
  }: Props = $props();

  let viewport = $state<HTMLDivElement>();
  let scrollTop = $state(0);
  let height = $state(0);

  let sizes = $state<Record<string, number>>({});
  const tops = $derived.by(() => {
    if (!measure) return null;
    const out = [0];
    items.forEach((item, i) => out.push(out[i] + (sizes[String(key(item, i))] ?? itemHeight)));
    return out;
  });
  const top = (i: number): number => (tops ? tops[i] : i * itemHeight);
  function at(y: number): number {
    if (!tops) return Math.floor(y / itemHeight);
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (tops[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  const visibleCount = $derived(Math.ceil((height || itemHeight * 20) / itemHeight));
  const start = $derived(Math.max(0, at(scrollTop) - overscan));
  const end = $derived(
    Math.min(
      items.length,
      (tops ? at(scrollTop + (height || itemHeight * 20)) + 1 : at(scrollTop) + visibleCount) + overscan,
    ),
  );
  const heads = $derived(sticky ? items.flatMap((item, i) => (sticky(item) ? [i] : [])) : []);
  const pinned = $derived.by(() => {
    const h = heads.findLastIndex((i) => top(i) < scrollTop);
    if (h < 0) return null;
    const index = heads[h]!;
    const next = heads[h + 1];
    const shift = next === undefined ? 0 : Math.min(0, top(next) - (top(index + 1) - top(index)) - scrollTop);
    return { item: items[index]!, index, shift };
  });
  const slice = $derived([
    ...(pinned && pinned.index < start ? [pinned] : []),
    ...items.slice(start, end).map((item, i) => ({ item, index: start + i })),
  ]);

  let observer: ResizeObserver | undefined;
  const observed = new WeakMap<Element, string>();
  function sized(el: HTMLElement, k: string) {
    if (typeof ResizeObserver === 'undefined') return;
    observer ??= new ResizeObserver((entries) => {
      for (const e of entries) {
        const id = observed.get(e.target);
        const h = (e.target as HTMLElement).offsetHeight;
        if (measure && id !== undefined && h > 0 && sizes[id] !== h) sizes[id] = h;
      }
      if (followed !== undefined) scrollTo(followed);
    });
    observed.set(el, k);
    observer.observe(el);
    return {
      update: (next: string) => observed.set(el, next),
      destroy: () => observer?.unobserve(el),
    };
  }

  const born = performance.now();
  let scrolledAt = 0;
  const quiet = (): boolean => performance.now() - Math.max(born, scrolledAt) < 500;

  function move(node: Element, rects: { from: DOMRect; to: DOMRect }) {
    return node.classList.contains('pin') || quiet() ? { duration: 0 } : glide(node, rects);
  }

  const fade = (node: Element) => (quiet() ? { duration: 0 } : fadeMove(node));

  let endNotifiedAt = -1;
  $effect(() => {
    if (!onend || items.length === 0) return;
    if (end >= items.length - endThreshold && endNotifiedAt !== items.length) {
      endNotifiedAt = items.length;
      onend();
    }
  });

  function onscroll(): void {
    scrolledAt = performance.now();
    if (viewport) scrollTop = viewport.scrollTop;
  }

  let followed: number | undefined;
  const unpin = () => (followed = undefined);

  function scrollTo(index: number): void {
    untrack(() => {
      if (!viewport) return;
      const y = top(index) - (heads.length > 0 && !heads.includes(index) ? itemHeight : 0);
      const bottom = top(index + 1);
      if (y < viewport.scrollTop) {
        scrolledAt = performance.now();
        viewport.scrollTop = y;
      } else if (bottom > viewport.scrollTop + viewport.clientHeight) {
        scrolledAt = performance.now();
        viewport.scrollTop = bottom - viewport.clientHeight;
      }
      scrollTop = viewport.scrollTop;
    });
  }

  export function scrollToIndex(index: number): void {
    followed = index;
    scrollTo(index);
  }
</script>

<div
  class="k-vlist"
  bind:this={viewport}
  bind:clientHeight={height}
  {onscroll}
  onwheel={unpin}
  onpointerdown={unpin}
  ontouchmove={unpin}
  role="list"
  aria-label={label}
>
  <div class="spacer" style:height="{top(items.length)}px">
    {#each slice as { item, index } (key(item, index))}
      {@const pin = index === pinned?.index}
      <div
        class={pin ? 'pin' : 'row'}
        class:measured={measure}
        role="listitem"
        style:top={pin ? undefined : `${top(index)}px`}
        style:translate={pin ? `0 ${pinned?.shift ?? 0}px` : undefined}
        style:height={measure ? undefined : `${itemHeight}px`}
        style:min-height={measure ? `${itemHeight}px` : undefined}
        use:sized={String(key(item, index))}
        animate:move
        in:fade
        out:fade
      >
        {@render row(item, index)}
      </div>
    {/each}
  </div>
</div>

<style>
  .k-vlist {
    position: relative;
    height: 100%;
    overflow-y: auto;
    contain: strict;
  }

  .spacer {
    position: relative;
    width: 100%;
  }

  .pin {
    position: sticky;
    top: 0;
    z-index: 1;
  }

  .row {
    position: absolute;
    left: 0;
    right: 0;
  }

  .measured {
    display: grid;
  }
</style>
