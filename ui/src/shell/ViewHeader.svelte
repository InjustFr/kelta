<script lang="ts">
  // The one bar above a view (DIRECTION §4, #574): icon (or a state) + title, meta, at most two controls on the right.
  // Custom decorations: it is also the window's title bar (Kelta's own controls and resize handles; the
  // macOS traffic lights sit in the sidebar, or inset here when it is hidden). Native decorations: its
  // title is the window title.
  import { onMount, type Snippet } from 'svelte';

  import { t } from '$lib/i18n/index.svelte';
  import { appInfo } from '$lib/ipc';
  import type { RunState } from '$lib/state';
  import { currentPlatform, Icon, IconButton, StateIcon } from '$lib/ui';

  import { focus } from './focus.svelte';
  import { sidebar } from './sidebar-state.svelte';

  let {
    icon,
    title,
    runState = null,
    meta,
    description,
    children,
  }: {
    icon: string;
    title: string;
    runState?: RunState | null;
    meta?: Snippet;
    description?: string;
    children?: Snippet;
  } = $props();

  type Dir = 'North' | 'South' | 'East' | 'West' | 'NorthEast' | 'NorthWest' | 'SouthEast' | 'SouthWest';
  const HANDLES: Dir[] = [
    'North',
    'South',
    'East',
    'West',
    'NorthEast',
    'NorthWest',
    'SouthEast',
    'SouthWest',
  ];

  let custom = $state(false);
  const mac = currentPlatform() === 'macos';

  onMount(() => {
    appInfo()
      .then((info) => (custom = info.decorations === 'custom'))
      .catch(() => {});
  });

  $effect(() => {
    const text = title;
    document.title = text;
    // Outside a Tauri window getCurrentWindow() throws; the catch swallows it.
    if (custom) return;
    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(text))
      .catch(() => {});
  });

  async function win(op: 'minimize' | 'toggleMaximize' | 'close'): Promise<void> {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow()[op]();
  }

  async function resize(e: PointerEvent, dir: Dir): Promise<void> {
    if (e.button !== 0) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().startResizeDragging(dir);
  }
</script>

<header
  class="view-header"
  class:inset={custom && mac && (sidebar.collapsed || focus.on)}
  data-tauri-drag-region
  data-testid="view-header"
  data-custom={custom || undefined}
>
  <span class="title" data-tauri-drag-region data-testid="view-header-title"
    >{#if runState}<StateIcon state={runState} label />{:else}<Icon name={icon} size={16} />{/if}<span
      class="text"
      data-tauri-drag-region>{title}</span
    ></span
  >
  {@render meta?.()}
  {#if description}<span class="description" data-tauri-drag-region data-testid="view-header-description"
      >{description}</span
    >{/if}
  <span class="spacer" data-tauri-drag-region></span>
  {@render children?.()}
  {#if custom && !mac}
    <span class="controls">
      <IconButton icon="minus" label={t('Minimize')} size="sm" onclick={() => void win('minimize')} />
      <IconButton icon="square" label={t('Maximize')} size="sm" onclick={() => void win('toggleMaximize')} />
      <IconButton icon="x" label={t('Close window')} size="sm" onclick={() => void win('close')} />
    </span>
  {/if}
</header>

{#if custom && !mac}
  {#each HANDLES as dir (dir)}
    <div class="handle {dir}" aria-hidden="true" onpointerdown={(e) => void resize(e, dir)}></div>
  {/each}
{/if}

<style>
  .view-header {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    height: 40px;
    flex: none;
    padding: 0 var(--k-s2) 0 var(--k-s4);
    background: var(--k-bg);
    border-bottom: 1px solid var(--k-line);
    color: var(--k-fg);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    user-select: none;
  }

  /* The macOS traffic lights, when the sidebar that holds them is hidden. */
  .view-header.inset {
    padding-left: 80px;
  }

  .title {
    display: inline-flex;
    align-items: center;
    gap: var(--k-s2);
    min-width: 0;
    overflow: hidden;
  }

  .text {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .description {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 400;
    color: var(--k-fg-muted);
  }

  .spacer {
    flex: 1;
    align-self: stretch;
  }

  .controls {
    display: inline-flex;
    flex: none;
    gap: var(--k-space-1);
  }

  .handle {
    position: fixed;
    z-index: var(--k-z-toast);
  }
  .North,
  .South {
    left: 8px;
    right: 8px;
    height: 4px;
    cursor: ns-resize;
  }
  .East,
  .West {
    top: 8px;
    bottom: 8px;
    width: 4px;
    cursor: ew-resize;
  }
  .North {
    top: 0;
  }
  .South {
    bottom: 0;
  }
  .East {
    right: 0;
  }
  .West {
    left: 0;
  }
  .NorthEast,
  .NorthWest,
  .SouthEast,
  .SouthWest {
    width: 8px;
    height: 8px;
  }
  .NorthWest {
    top: 0;
    left: 0;
    cursor: nwse-resize;
  }
  .SouthEast {
    bottom: 0;
    right: 0;
    cursor: nwse-resize;
  }
  .NorthEast {
    top: 0;
    right: 0;
    cursor: nesw-resize;
  }
  .SouthWest {
    bottom: 0;
    left: 0;
    cursor: nesw-resize;
  }
</style>
