<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  import Icon from './Icon.svelte';
  import Spinner from './Spinner.svelte';
  import { currentPlatform, formatChord } from './format';

  interface Props extends HTMLButtonAttributes {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    size?: 'sm' | 'md';
    icon?: string;
    loading?: boolean;
    /** Chord shown after the label (decorative: the accessible name stays the label). */
    chord?: string;
    children?: Snippet;
  }

  let {
    variant = 'secondary',
    size = 'md',
    icon,
    loading = false,
    chord,
    disabled = false,
    type = 'button',
    children,
    ...rest
  }: Props = $props();
  // Plain glyphs, no keycap: the Kbd mark stays for menus, tooltips and settings.
  const glyphs = $derived(chord ? formatChord(chord).join(currentPlatform() === 'macos' ? '' : '+') : '');
</script>

<button
  {...rest}
  {type}
  class="k-button {variant} {size} {rest.class ?? ''}"
  disabled={disabled || loading}
  aria-busy={loading || undefined}
>
  {#if loading}
    <Spinner size={12} />
  {:else if icon}
    <Icon name={icon} size={size === 'sm' ? 14 : 16} />
  {/if}
  {#if children}<span class="label">{@render children()}</span>{/if}
  {#if chord}<kbd class="chord" aria-hidden="true">{glyphs}</kbd>{/if}
</button>

<style>
  .k-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--k-space-2);
    height: var(--k-control-height);
    padding: 0 var(--k-space-4);
    border-radius: var(--k-radius);
    border: 1px solid var(--k-border);
    font-size: var(--k-font-size);
    font-weight: var(--k-weight-medium);
    background: var(--k-bezel-raised);
    color: var(--k-fg);
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--k-duration-fast) var(--k-ease);
  }

  .k-button.sm {
    height: var(--k-control-height-sm);
    padding: 0 var(--k-space-3);
    font-size: var(--k-font-size-sm);
  }

  .chord {
    margin-left: var(--k-space-2);
    color: var(--k-fg-subtle);
    font-size: var(--k-font-size-xs);
  }

  .k-button.primary .chord,
  .k-button.danger .chord {
    color: inherit;
    opacity: 0.75;
  }

  .k-button:not(.primary, .danger, .ghost):hover:not(:disabled) {
    background: var(--k-bg-active);
  }

  .k-button.primary {
    background: var(--k-accent);
    border-color: transparent;
    color: var(--k-accent-fg);
  }

  .k-button.danger {
    background: var(--k-danger);
    border-color: transparent;
    color: var(--k-danger-fg);
  }

  .k-button.primary:hover:not(:disabled),
  .k-button.danger:hover:not(:disabled) {
    background-image: linear-gradient(var(--k-bg-hover), var(--k-bg-hover));
  }

  /* Transparent, but outlined so it reads as a control next to data and plain text (#384). */
  .k-button.ghost {
    background: transparent;
    border-color: var(--k-border-strong);
  }

  .k-button.ghost:hover:not(:disabled) {
    background: var(--k-bg-hover);
  }

  .k-button:disabled {
    opacity: 0.55;
    cursor: default;
  }
</style>
