<script lang="ts">
  // The app header (#655, Signal hybrid): the mark, Home and Terminals, then Find work and New. Keys show in
  // tooltips only. With custom decorations on macOS the traffic lights sit over its left end.
  import { onMount } from 'svelte';

  import { dispatch } from '$lib/actions';
  import { t, tn } from '$lib/i18n/index.svelte';
  import { appInfo } from '$lib/ipc';
  import { ui } from '$lib/stores';
  import { Button, currentPlatform, Icon, Mark } from '$lib/ui';

  import { flushJump } from './jumplist';
  import { tip } from './labels';
  import { openTerminals, sidebarRows } from './nav';

  let { waiting }: { waiting: number } = $props();

  let lights = $state(false);
  onMount(() => {
    if (currentPlatform() === 'macos')
      appInfo()
        .then((i) => (lights = i.decorations === 'custom'))
        .catch(() => {});
  });

  const home = $derived(ui.view === 'overview' && !ui.settings);
  const list = $derived(home && !ui.page);
  const terminals = $derived(!ui.view && !ui.settings);
  const count = $derived(sidebarRows().length);
</script>

<header class="app-header" class:lights data-tauri-drag-region data-testid="app-header">
  <Mark lit={waiting > 0} />
  <nav aria-label={t('Main navigation')} data-tauri-drag-region>
    <button
      type="button"
      class="tab"
      aria-current={home ? 'page' : undefined}
      title={tip(t('Home'), 'overview.open')}
      aria-label={waiting
        ? t('Home, {count}', { count: tn('{n} needs you', '{n} need you', waiting) })
        : undefined}
      data-testid="header-home"
      onclick={() => {
        flushJump(); // the place this click leaves is a stop on the way back, settled or not
        void dispatch('overview.open');
      }}
      >{t('Home')}{#if waiting && !list}
        <span class="count needs k-num" data-testid="header-home-count">{waiting}</span>{/if}</button
    >
    <button
      type="button"
      class="tab"
      aria-current={terminals ? 'page' : undefined}
      title={tip(t('Terminals'), 'project.goto.1')}
      data-testid="header-terminals"
      onclick={() => {
        flushJump();
        openTerminals();
      }}>{t('Terminals')} <span class="count k-num">{count}</span></button
    >
    {#if ui.settings}
      <span class="tab here" aria-current="page" data-testid="header-settings">{t('Settings')}</span>
    {/if}
  </nav>
  <span class="spacer" data-tauri-drag-region></span>
  <button
    type="button"
    class="find"
    title={tip(t('Find work'), 'palette.open')}
    data-testid="header-find"
    onclick={() => void dispatch('palette.open')}
    ><Icon name="search" size={14} /><span class="label">{t('Find work')}</span></button
  >
  <Button
    size="sm"
    title={tip(t('New work'), 'capture.open')}
    data-testid="header-new"
    onclick={() => void dispatch('capture.open')}>{t('New work')}</Button
  >
</header>

<style>
  .app-header {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: var(--k-s5);
    height: var(--k-h-app-header);
    flex: none;
    min-width: 0;
    overflow: hidden;
    padding: 0 var(--k-s5);
    background: var(--surface-1);
    border-bottom: 1px solid var(--rule-1);
    color: var(--ink-2);
    font: var(--type-body);
    white-space: nowrap;
    user-select: none;
  }

  /* The macOS traffic lights. */
  .app-header.lights {
    padding-left: 80px;
  }

  nav {
    display: flex;
    gap: var(--k-s4);
    align-self: stretch;
  }

  .tab {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    padding: 2px 0 0;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--ink-2);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .tab[aria-current='page'] {
    color: var(--ink-1);
    border-bottom-color: var(--ink-1);
  }

  .here {
    cursor: default;
  }

  .count {
    color: var(--ink-3);
  }

  .count.needs {
    color: var(--signal-text);
  }

  .spacer {
    flex: 1;
    align-self: stretch;
  }

  .find {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    flex: 0 1 220px;
    min-width: 0;
    height: var(--k-h-control-sm);
    padding: 0 10px;
    border: 1px solid var(--rule-control);
    border-radius: var(--k-r-button);
    background: var(--surface-2);
    color: var(--ink-3);
    font: var(--type-meta);
    text-align: left;
    cursor: pointer;
  }

  .label {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tab:focus-visible,
  .find:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }
</style>
