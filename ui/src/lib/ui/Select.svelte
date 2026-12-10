<script lang="ts" generics="T extends string">
  import Icon from './Icon.svelte';

  interface Option {
    value: T;
    label: string;
    disabled?: boolean;
    title?: string;
    /** Shown muted but still selectable (its title says why). */
    dim?: boolean;
  }

  interface Props {
    value?: T;
    options: readonly Option[];
    label?: string;
    disabled?: boolean;
    id?: string;
    onchange?: (value: T) => void;
  }

  let { value = $bindable(), options, label, disabled = false, id, onchange }: Props = $props();

  const uid = $props.id();
  const selectId = $derived(id ?? `k-select-${uid}`);
</script>

<div class="k-select">
  {#if label}<label for={selectId}>{label}</label>{/if}
  <span class="box">
    <select id={selectId} bind:value {disabled} onchange={() => value !== undefined && onchange?.(value)}>
      {#each options as opt (opt.value)}
        <option
          value={opt.value}
          disabled={opt.disabled}
          title={opt.title}
          aria-disabled={opt.dim ? 'true' : undefined}
          class:dim={opt.dim}>{opt.label}</option
        >
      {/each}
    </select>
    <Icon name="chevron-down" size={14} class="chevron" />
  </span>
</div>

<style>
  .k-select {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-2);
  }

  label {
    font-size: var(--k-font-size-sm);
    color: var(--k-fg-muted);
  }

  option.dim {
    color: var(--k-fg-muted);
  }

  .box {
    position: relative;
    display: grid;
  }

  select {
    appearance: none;
    height: var(--k-control-height);
    padding: 0 calc(var(--k-space-3) + 18px) 0 var(--k-space-3);
    border: 1px solid var(--rule-control);
    border-radius: var(--k-radius);
    background: var(--k-ground);
  }

  .box :global(.chevron) {
    position: absolute;
    top: 50%;
    right: var(--k-space-3);
    translate: 0 -50%;
    color: var(--ink-3);
    pointer-events: none;
  }

  @media (forced-colors: active) {
    select {
      border-color: ButtonBorder;
    }
  }
</style>
