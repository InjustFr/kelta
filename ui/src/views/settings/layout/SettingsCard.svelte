<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  interface Props extends HTMLAttributes<HTMLElement> {
    heading?: string;
    mono?: boolean;
    dim?: boolean;
    head?: Snippet;
    actions?: Snippet;
    children?: Snippet;
  }

  let { heading, mono = false, dim = false, head, actions, children, ...rest }: Props = $props();
</script>

<article class="s-card" class:dim {...rest}>
  <header>
    {#if heading}<strong class="name" class:mono>{heading}</strong>{/if}
    {@render head?.()}
    {#if actions}<span class="actions">{@render actions()}</span>{/if}
  </header>
  {#if children}<div class="body">{@render children()}</div>{/if}
</article>

<style>
  .s-card {
    margin-top: var(--k-space-3);
    border: 1px solid var(--k-border);
    border-radius: var(--k-radius);
    background: var(--k-ground);
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--k-space-2) var(--k-space-4);
    min-height: var(--k-control-height);
    padding: var(--k-space-3) var(--k-space-4);
  }

  .name {
    font-weight: var(--k-weight-strong);
  }

  .mono {
    font-family: var(--k-font-mono);
  }

  .actions {
    display: inline-flex;
    align-items: center;
    gap: var(--k-space-2);
    margin-left: auto;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-2);
    padding: var(--k-space-2) var(--k-space-4);
    border-top: 1px solid var(--k-border);
  }

  .body:empty {
    display: none;
  }

  .body > :global(.s-group) {
    margin-top: var(--k-space-3);
  }

  .body > :global(.s-row:last-child) {
    border-bottom: none;
  }

  .dim {
    opacity: 0.65;
  }
</style>
