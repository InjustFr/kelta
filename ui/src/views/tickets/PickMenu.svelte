<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { untrack } from 'svelte';

  import { Menu, type MenuItem } from '$lib/ui';

  interface Props {
    label: string;
    placeholder: string;
    x: number;
    y: number;
    load: (query: string) => Promise<MenuItem[]>;
    onselect: (id: string) => void;
    onclose: () => void;
  }

  let { label, placeholder, x, y, load, onselect, onclose }: Props = $props();

  let query = $state('');
  let items = $state<MenuItem[] | null>(null);
  let error = $state<string | null>(null);
  let input = $state<HTMLInputElement>();
  let seq = 0;

  $effect(() => {
    const q = query.trim();
    const mine = ++seq;
    const timer = setTimeout(
      () => {
        load(q).then(
          (found) => {
            if (mine !== seq) return;
            items = found;
            error = null;
          },
          (err: unknown) => {
            if (mine !== seq) return;
            items = [];
            error = err instanceof Error ? err.message : String(err);
          },
        );
      },
      untrack(() => items) === null ? 0 : 200,
    );
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (input) queueMicrotask(() => input?.focus());
  });

  function filterKey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.length === 1 || /^(Backspace|Delete|ArrowLeft|ArrowRight|Home|End)$/.test(e.key))
      e.stopPropagation();
  }
</script>

<Menu items={items ?? []} {x} {y} {label} filtered {onselect} {onclose}>
  {#snippet header()}
    <input
      bind:this={input}
      bind:value={query}
      class="filter"
      {placeholder}
      aria-label={placeholder}
      spellcheck="false"
      autocomplete="off"
      onkeydown={filterKey}
    />
    {#if error}
      <p class="none">{error}</p>
    {:else if !items}
      <p class="none">{t('Loading…')}</p>
    {:else if items.length === 0}
      <p class="none">
        {query.trim() ? t('No match for "{query}".', { query: query.trim() }) : t('No match.')}
      </p>
    {/if}
  {/snippet}
</Menu>

<style>
  .filter {
    display: block;
    width: 100%;
    height: var(--k-row-height);
    margin: 0 0 var(--k-space-2);
    padding: 0 var(--k-space-3);
    border: 0;
    border-bottom: 1px solid var(--rule-1);
    background: transparent;
    color: var(--ink-1);
    font-family: var(--k-font-mono);
    font-size: var(--k-font-size-sm);
  }

  .filter::placeholder {
    color: var(--ink-3);
    font-family: var(--k-font-ui, inherit);
  }

  .filter:focus-visible {
    outline: none;
  }

  .none {
    margin: 0;
    padding: var(--k-space-2) var(--k-space-3);
    color: var(--ink-3);
    font-size: var(--k-font-size-sm);
  }
</style>
