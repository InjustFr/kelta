<script lang="ts" module>
  import type { RunState } from '$lib/state';

  export interface PickerItem {
    id: string;
    label: string;
    detail?: string;
    icon?: string;
    kbd?: string;
    group?: string;
    /** Project name, its own column. */
    project?: string;
    state?: RunState;
    /** The row's word when it is not the state's (Review ready). */
    word?: string;
    value?: string;
    /** An on/off setting: a switch, ↵ flips it, ⌘↵ opens it in Settings. */
    checked?: boolean;
  }
</script>

<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { STATE_WORD } from '$lib/state';
  import { Icon, Kbd, Sheet, Spinner, StateIcon } from '$lib/ui';

  interface Props {
    title: string;
    placeholder: string;
    items: readonly PickerItem[];
    query: string;
    onquery: (query: string) => void;
    onpick: (id: string, alt?: boolean) => void;
    onclose: () => void;
    empty?: string;
    busy?: boolean;
    testid?: string;
  }

  let {
    title,
    placeholder,
    items,
    query,
    onquery,
    onpick,
    onclose,
    empty,
    busy = false,
    testid = 'picker',
  }: Props = $props();
  const uid = $props.id();

  // One header per group: groups keep the order of their best hit, items keep score order inside.
  const shown = $derived.by(() => {
    const order = [...new Set(items.map((i) => i.group))];
    return [...items].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  });

  // Meta grid (#660): a column no item uses collapses, so plain pickers keep the full title width.
  const columns = $derived(
    [
      '16px minmax(0, 1fr)',
      items.some((i) => i.project) && 'auto',
      items.some((i) => i.state || i.value || i.checked !== undefined) && '96px',
      items.some((i) => i.kbd) && '120px',
    ]
      .filter(Boolean)
      .join(' '),
  );

  let selected = $state(0);
  let list = $state<HTMLElement>();
  const current = $derived(shown[selected]);

  $effect(() => {
    // New results: select the first one.
    void shown;
    selected = 0;
  });

  $effect(() => {
    const el = list?.querySelector<HTMLElement>(`[data-index="${selected}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  });

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault();
      selected = shown.length === 0 ? 0 : (selected + 1) % shown.length;
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
      e.preventDefault();
      selected = shown.length === 0 ? 0 : (selected - 1 + shown.length) % shown.length;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = shown[selected];
      if (item) onpick(item.id, e.metaKey || e.ctrlKey);
    }
  }
</script>

<Sheet {title} side="top" width={640} {onclose}>
  <div class="picker" data-testid={testid}>
    <div class="input">
      <Icon name="search" size={16} />
      <input
        type="text"
        role="combobox"
        aria-expanded={shown.length > 0}
        aria-controls="{uid}-list"
        aria-activedescendant={current ? `${uid}-opt-${selected}` : undefined}
        {placeholder}
        value={query}
        oninput={(e) => onquery(e.currentTarget.value)}
        {onkeydown}
        spellcheck="false"
        autocomplete="off"
        aria-label={title}
        data-testid="{testid}-input"
      />
      {#if busy}<Spinner size={16} />{/if}
    </div>
    <div
      class="list"
      id="{uid}-list"
      bind:this={list}
      role="listbox"
      aria-label={t('Results')}
      style:--columns={columns}
    >
      {#each shown as item, i (item.id)}
        {#if item.group && item.group !== shown[i - 1]?.group}
          <div class="group" role="presentation">{t(item.group)}</div>
        {/if}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div
          id="{uid}-opt-{i}"
          class="row"
          class:selected={i === selected}
          role="option"
          tabindex="-1"
          aria-selected={i === selected}
          aria-checked={item.checked}
          data-index={i}
          data-testid="{testid}-item"
          data-group={item.group}
          onpointermove={() => (selected = i)}
          onclick={(e) => onpick(item.id, e.metaKey || e.ctrlKey)}
        >
          <span class="mark"
            >{#if item.state}<StateIcon state={item.state} />{:else if item.icon}<Icon
                name={item.icon}
                size={16}
              />{/if}</span
          >
          <span class="title"
            ><span class="label">{item.label}</span>{#if item.detail}<span class="detail">{item.detail}</span
              >{/if}</span
          >
          {#if columns.includes('auto')}<span class="project">{item.project ?? ''}</span>{/if}
          {#if columns.includes('96px')}<span class="state"
              >{#if item.state}<span aria-hidden="true">{t(item.word ?? STATE_WORD[item.state])}</span
                >{:else if item.value}{item.value}{:else if item.checked !== undefined}<span
                  class="switch"
                  class:on={item.checked}
                  aria-hidden="true"
                ></span>{/if}</span
            >{/if}
          {#if columns.includes('120px')}<span class="key"
              >{#if item.kbd}<Kbd chord={item.kbd} />{/if}</span
            >{/if}
        </div>
      {:else}
        <p class="empty">{empty ?? t('No results')}</p>
      {/each}
    </div>
    <footer class="hints">
      <span><Kbd chord="up" /><Kbd chord="down" /> {t('Move')}</span>
      {#if current?.checked !== undefined}
        <span><Kbd chord="enter" /> {t('Toggle')}</span>
        <span><Kbd chord="mod+enter" /> {t('Open in Settings')}</span>
      {:else}
        <span><Kbd chord="enter" /> {t('Run')}</span>
      {/if}
      <span><Kbd chord="escape" /> {t('Close')}</span>
    </footer>
  </div>
</Sheet>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-2);
    margin: calc(var(--k-space-4) * -1) calc(var(--k-space-5) * -1);
  }

  .input {
    display: flex;
    align-items: center;
    gap: var(--k-space-3);
    height: 48px;
    padding: 0 var(--k-space-5);
    border-bottom: 1px solid var(--k-border);
    color: var(--k-fg-subtle);
  }

  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: none;
    background: transparent;
    color: var(--k-fg);
    font-family: var(--k-font-ui);
    font-size: var(--k-font-size-lg);
  }

  /* The ring moves to the input row: an accent underline while the field has focus. */
  input:focus-visible {
    outline: none;
  }

  .input:focus-within {
    box-shadow: inset 0 -2px 0 var(--k-focus);
  }

  @media (forced-colors: active) {
    .input:focus-within {
      outline: 2px solid Highlight;
      outline-offset: -2px;
    }
  }

  .list {
    max-height: 52vh;
    overflow-y: auto;
    padding: 0 var(--k-space-2) var(--k-space-2);
  }

  .group {
    padding: var(--k-space-3) var(--k-space-3) var(--k-space-1);
    color: var(--k-fg-muted);
    font-size: var(--k-font-size-sm);
    font-weight: var(--k-weight-medium);
  }

  .row {
    display: grid;
    /* Meta grid (#660): mark, title, project, state 96px, key 120px. */
    grid-template-columns: var(--columns);
    align-items: center;
    column-gap: var(--k-space-3);
    height: var(--k-row-height);
    padding: 0 var(--k-space-3);
    border-radius: var(--k-radius-sm);
    color: var(--k-fg);
    cursor: pointer;
  }

  .mark {
    display: inline-flex;
    flex: none;
    justify-content: center;
    width: 16px;
  }

  .row.selected {
    background: var(--k-select);
    color: var(--k-ink);
  }

  .title {
    display: flex;
    align-items: baseline;
    gap: var(--k-space-3);
    min-width: 0;
  }

  .label {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .detail {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--k-fg-subtle);
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--k-font-size-sm);
  }

  .project {
    max-width: 160px;
    overflow: hidden;
    color: var(--k-ink-2);
    font-size: var(--k-font-size-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .state {
    display: flex;
    align-items: center;
    min-width: 0;
    overflow: hidden;
    color: var(--k-ink-2);
    font-size: var(--k-font-size-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .key {
    display: flex;
    justify-content: flex-end;
  }

  /* Toggle's track, drawn only: ↵ flips it. */
  .switch {
    position: relative;
    flex: none;
    width: 28px;
    height: 16px;
    border-radius: 8px;
    background: var(--k-sunken);
    box-shadow: inset 0 0 0 1px var(--rule-control);
  }

  .switch::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--k-fg-subtle);
  }

  .switch.on {
    background: var(--k-accent);
    box-shadow: none;
  }

  .switch.on::after {
    translate: 12px 0;
    background: var(--k-ground);
  }

  .hints {
    display: flex;
    gap: var(--k-space-5);
    padding: var(--k-space-3) var(--k-space-5);
    border-top: 1px solid var(--k-border);
    color: var(--k-fg-muted);
    font-size: var(--k-font-size-xs);
  }

  .hints span {
    display: inline-flex;
    align-items: center;
    gap: var(--k-space-2);
  }

  .empty {
    margin: 0;
    padding: var(--k-space-4) var(--k-space-3);
    color: var(--k-fg-muted);
  }
</style>
