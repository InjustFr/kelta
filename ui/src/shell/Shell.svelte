<script lang="ts">
  // The shell root: sidebar, view header, layout renderer, palette, project switcher,
  // sheets, dialogs and toasts (SPEC §1, BUILD_PLAN §2.4).
  import { listen } from '@tauri-apps/api/event';
  import { onMount, tick, untrack } from 'svelte';

  import type { AnyComponent } from '$app/registry';
  import { dispatch } from '$lib/actions';
  import { setLocale, t } from '$lib/i18n/index.svelte';
  import { onUiEvent } from '$lib/ipc/events';
  import { appInfo, sessionSpawnTemplate, terminalSetPalette } from '$lib/ipc/commands';
  import { keyManager } from '$lib/keys';
  import { setLinuxSuper } from '$lib/ui/keymap.svelte';
  import {
    bootstrap,
    GLOBAL,
    layout,
    projects,
    reviews,
    sessions,
    settings,
    toasts,
    tools,
    ui,
    type GlobalView,
  } from '$lib/stores';
  import { findTab } from '$lib/layout';
  import { configFromSettings, terminalPool, type TerminalView } from '$lib/terminal';
  import { terminalPalette } from '$lib/terminal/theme';
  import type { RunState } from '$lib/state';
  import { resolveTheme } from '$lib/theme';
  import { compact } from '$lib/ui/density';
  import { ICON_FOR } from '$lib/ui/icons';
  import {
    Badge,
    Button,
    currentPlatform,
    EmptyState,
    Icon,
    IconButton,
    LineSwatch,
    resolveMotion,
    setMotion,
  } from '$lib/ui';
  import { startWorkOnTicket } from '../views/work/startWork';
  import { decisions } from '../views/home/rows';
  import { info } from '../views/work/info.svelte';

  import { confirms, prompts } from './confirm.svelte';
  import { closeDetachedWindow, detached } from './detached';
  import AppHeader from './AppHeader.svelte';
  import { arrivals } from './arrivals';
  import DialogHost from './DialogHost.svelte';
  import JumpHud from './JumpHud.svelte';
  import StopConfirm from './StopConfirm.svelte';
  import GlobalHost from './GlobalHost.svelte';
  import { noteFocus, placeAtLoad, placeLoaded, restorePlace } from './jumplist';
  import { askQuit } from './quit';
  import { lazyComponents } from './lazy.svelte';
  import { chordFor } from './labels';
  import { fileRoots, openFileLink } from './actions';
  import {
    activateProject,
    currentTab,
    focusedPane,
    focusedSessionId,
    hasInfo,
    liveSessionsOfTab,
    openContent,
    openNotification,
    openView,
    railToolsOf,
    tabIcon,
    tabState,
    tabTitle,
    viewHidden,
    VIEW_NAMES,
    visibleSessions,
    workItemOfTab,
  } from './nav';
  import { ctxHot, itemCost, overBudget, usd } from './usage';
  import { refreshNow } from '../views/inbox/now';
  import CaptureOverlay from '../views/capture/CaptureOverlay.svelte';
  import Sidebar from './Sidebar.svelte';
  import { sidebar } from './sidebar-state.svelte';
  import SheetHost from './SheetHost.svelte';
  import ToastHost from './ToastHost.svelte';
  import { listScope } from './scope.svelte';
  import { startupUnlock } from './unlock';
  import { updates } from './updates.svelte';
  import ViewHeader from './ViewHeader.svelte';
  import WhichKey from './WhichKey.svelte';
  import Workspace from './Workspace.svelte';
  import { GLOBAL_VIEWS, loadGlobalLayout } from '../views/work/nav';

  let prefixArmed = $state(false);
  let prefixHint = $state(false);

  // ---- theme ---------------------------------------------------------------------------------

  const themeSetting = $derived(settings.value()?.app.theme ?? 'system');
  const resolvedTheme = $derived(settings.theme);
  const resolved = $derived(resolveTheme(settings.value(), resolvedTheme));
  const terminalConfig = $derived(configFromSettings(settings.value()?.terminal, resolved.terminal));

  // Interface language (#344): `t()` reads it, so the switch applies without a restart.
  $effect(() => {
    void setLocale(settings.value()?.app.language);
  });

  $effect(() => {
    const root = document.documentElement;
    if (themeSetting === 'system') delete root.dataset.theme;
    else root.dataset.theme = themeSetting;
  });

  // app.animations (#398): auto turns to reduced in safe graphics mode, which only the desktop knows.
  let safeGraphics = $state(false);
  appInfo()
    .then((i) => (safeGraphics = i.safe_graphics))
    .catch(() => {});
  $effect(() => setMotion(resolveMotion(settings.value()?.app.animations, safeGraphics)));

  let themeKeys: string[] = [];
  $effect(() => {
    // Themes recolour the terminal only (DIRECTION §6.2): their --k-term-* go inline on <html>; UI tokens stay tokens.css light / dark.
    const vars = Object.entries(resolved.vars).filter(([key]) => key.startsWith('--k-term-'));
    const style = document.documentElement.style;
    for (const key of themeKeys) if (!vars.some(([k]) => k === key)) style.removeProperty(key);
    for (const [key, value] of vars) style.setProperty(key, value);
    themeKeys = vars.map(([key]) => key);
    // project colours paint theme slots as var(--k-ansi-N)
    resolved.terminal.ansi.forEach((c, i) => style.setProperty(`--k-ansi-${i}`, c));
  });

  $effect(() => {
    // The Rust model answers OSC 4/10/11/12 queries from this palette: push it at startup and on
    // every theme change.
    const palette = terminalPalette(resolved.terminal);
    terminalSetPalette({ palette }).catch(() => {});
  });

  // ---- terminal views --------------------------------------------------------------------------

  terminalPool.configure({
    config: () => terminalConfig,
    platform: currentPlatform(),
    kindOf: (id) => sessions.get(id)?.kind.type ?? 'shell',
    onKey: (event) => keyManager.handleKeyDown(event) === 'consumed',
    onError: (err, context) => toasts.error(err, context),
    fileRoots,
    openFile: (id, path, line, focusEditor) => void openFileLink(id, path, line, focusEditor),
  });

  $effect(() => {
    terminalPool.applyConfig(terminalConfig);
  });

  $effect(() => {
    terminalPool.setCapacity(settings.value()?.terminal.max_live_views ?? 2);
  });

  // ---- encrypted secrets file ------------------------------------------------------------------

  const unlockOnce = startupUnlock();
  $effect(() => {
    if (!detached) unlockOnce(settings.value()); // asked once, in the main window
  });

  const queue = $derived(decisions());
  const waiting = $derived(queue.length);
  $effect(() => {
    if (detached || import.meta.env.VITE_IPC === 'mock') return;
    const n = waiting;
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setBadgeCount(n || undefined))
      .catch(() => {});
  });
  let heard = $state('');
  const announce = arrivals(undefined, (text) => {
    heard = '';
    void tick().then(() => (heard = text));
  });
  $effect(() => {
    if (detached) return;
    const q = queue;
    const away = !(ui.view === 'overview' && !ui.page && !ui.settings);
    const page = ui.page?.id ?? null;
    const id = projects.activeId;
    const visible = !ui.view && !ui.settings && id ? visibleSessions(id) : [];
    untrack(() => announce(q, away, page, visible));
  });

  // ---- layouts ---------------------------------------------------------------------------------

  $effect(() => {
    // Layouts of every open project are loaded ahead of time so a project switch is warm.
    if (detached) return;
    for (const p of projects.openProjects) {
      if (!layout.get(p.id)) void layout.ensure(p.id).catch(() => {});
    }
  });
  if (!detached) void loadGlobalLayout().catch(() => {});

  $effect(() => {
    // A detached window (#342) goes away once its tab is back in the main window or closed, after
    // its own save of that change landed.
    const l = detached ? layout.get(detached.project_id) : null;
    if (detached && l && !findTab(l, detached.tab_id)?.detached) {
      void layout.flush(detached.project_id).finally(closeDetachedWindow);
    }
  });

  // ---- jumplist -------------------------------------------------------------------------------

  $effect(() => {
    // Every focus change, wherever it came from; `nav.back` landing on an entry records nothing.
    const project = projects.activeId;
    if (ui.view) {
      noteFocus({ project: GLOBAL, tab: ui.view, pane: ui.view });
      return;
    }
    const tab = currentTab();
    const pane = tab ? focusedPane() : null;
    if (project && tab && pane) noteFocus({ project, tab: tab.id, pane: pane.id });
  });

  let placeBack = placeAtLoad === null;
  let booted = $state(false);
  void bootstrap().then(() => (booted = true));
  $effect(() => {
    if (detached || placeBack || !booted) return;
    const loc = placeAtLoad;
    if (!loc || !placeLoaded(loc)) return;
    placeBack = true;
    untrack(() => restorePlace(loc));
  });

  // ---- global views ----------------------------------------------------------------------------

  // The view shown is the active tab of the built-in GLOBAL layout (`null` = the project): the core
  // polls it like a visible pane and keeps it, so Kelta reopens on it. Restored once the projects
  // and that layout are known, saved on every change after.
  let placeRestored = false;
  $effect(() => {
    if (detached) return; // the main window's place, never a detached window's
    const view = ui.view;
    const global = layout.get(GLOBAL);
    // tabs: seeded by `loadGlobalLayout`, which carries the pre-#270 place
    if (!projects.loaded || !global?.tabs.length || !settings.value()) return;
    const saved = global.active_tab;
    if (!placeRestored) {
      placeRestored = true;
      // First run (DIRECTION §11): no project of its own yet, Overview shows the next step.
      const start = projects.list.every((p) => p.builtin) || saved === 'workflows' ? 'overview' : saved; // the Workflows board is Home now (#658)
      if (view === null && GLOBAL_VIEWS.includes(start as GlobalView) && !viewHidden(start as GlobalView))
        return openView(start as GlobalView);
    }
    if (saved !== view) layout.update(GLOBAL, (l) => ({ ...l, active_tab: view }));
  });

  // `app.tracker_views` turned off (DIRECTION §3): a hidden view gives way to the project.
  $effect(() => {
    if (ui.view && viewHidden(ui.view)) ui.view = null;
  });

  // ---- keys ------------------------------------------------------------------------------------

  $effect(() => {
    // Rebind when `[keys]` or the tool keybindings change.
    setLinuxSuper(settings.value()?.keys.linux_modifier === 'super');
    void tools.byProject;
    keyManager.refresh();
  });

  // Kept here, not in the sidebar: ⌘B unmounts it. The tool list behind the tool keys and the palette.
  $effect(() => {
    const p = railToolsOf();
    if (!detached && tools.byProject[p] === undefined) void tools.load(p);
  });

  // Runs a Claude session started before this window listened (once per session; events keep them current).
  $effect(() => {
    if (detached) return;
    for (const s of sessions.all)
      if (s.kind.type === 'claude' && s.lifecycle === 'live') void sessions.loadRuns(s.id);
  });

  // ---- overlays ----------------------------------------------------------------------------------

  $effect(() => {
    if (ui.overlay === 'palette' || ui.overlay === 'switcher')
      lazyComponents.ensure('overlay:palette', () => import('./palette/Palette.svelte'));
  });

  const Palette = $derived(lazyComponents.get('overlay:palette').component as AnyComponent | null);

  let overlayWasOpen = false;
  $effect(() => {
    const open =
      ui.overlay !== null ||
      ui.sheets.length > 0 ||
      confirms.current !== null ||
      prompts.current !== null ||
      ui.settings !== null; // Esc out of Settings gives the keyboard back too
    if (overlayWasOpen && !open) {
      // Give the keyboard back to the focused terminal.
      queueMicrotask(() => {
        const pane = focusedPane();
        const id = focusedSessionId();
        if (pane && id && ui.view === null) terminalPool.focus(id);
      });
    }
    overlayWasOpen = open;
  });

  onMount(() => {
    const stopKeys = keyManager.start();
    const offPrefix = keyManager.onPrefixChange((armed, hint) => {
      prefixArmed = armed;
      prefixHint = hint;
    });
    const offRemoved = onUiEvent('session.removed', (ev) => terminalPool.release(ev.id));
    const offDropped = onUiEvent('session.view_dropped', (ev) => {
      void terminalPool.get<TerminalView>(ev.id)?.dropped();
    });
    const offQuit = onUiEvent('app.quit_requested', (ev) => {
      askQuit(ev).catch((err: unknown) => toasts.error(err, t('Quitting failed')));
    });
    const offOpen = onUiEvent('ui.open', (ev) => {
      // The backend asks for a pane: the layout store applies it to a loaded layout; an unloaded
      // layout is fetched first. Focus requests also bring the project to the front.
      const id = ev.project_id;
      if (!layout.get(id)) {
        layout
          .ensure(id)
          .then(() => layout.open(id, ev.request))
          .catch((err: unknown) => toasts.error(err, t('Opening the pane failed')));
      }
      if (ev.request.focus) void activateProject(id);
    });
    const offClick = onUiEvent('notification.clicked', (ev) => void openNotification(ev));
    const offCtl = ui.onCtl((cmd) => {
      if (cmd.cmd === 'focus_project') void activateProject(cmd.id);
      else if (cmd.cmd === 'next') void dispatch('attention.next');
      else if (cmd.cmd === 'back') void dispatch('nav.back');
      else if (cmd.cmd === 'emit' && cmd.name === 'custom.bench.run')
        import('./bench')
          .then((b) => b.runScenario(cmd.payload))
          .catch((err: unknown) => toasts.error(err, t('Bench scenario failed')));
      else if (cmd.cmd === 'start') {
        // The backend asked for the Start sheet (guessed project or plan preview).
        if (cmd.resolved) void startWorkOnTicket(cmd.resolved, cmd.project, { preview: true });
      } else if (cmd.cmd === 'new') {
        const project = cmd.project ?? projects.activeId;
        if (!project) return;
        sessionSpawnTemplate({
          project_id: project,
          template_id: cmd.template,
          ctx: {
            repo_id: null,
            cwd: cmd.cwd,
            session_id: null,
            work_item_id: null,
            ticket: null,
            review: null,
            extra: {},
          },
          placement: 'new_tab',
        })
          .then((created) => {
            for (const s of created) sessions.upsert(s);
            void activateProject(project);
          })
          .catch((err: unknown) => toasts.error(err, t('Starting the session failed')));
      }
    });

    const mql = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
    const onScheme = (e: MediaQueryListEvent): void => {
      settings.systemDark = e.matches;
    };
    mql?.addEventListener('change', onScheme);
    // Kept here, not in the sidebar footer: ⌘B unmounts it. The background update check finishes after the
    // first read, so the backend says when (no Tauri in the mock).
    const refreshUpdates = (): void => void updates.refresh().catch(() => {});
    const unlistenUpdate = detached ? null : listen('kelta://update', refreshUpdates).catch(() => () => {});
    const onFocus = (): void => {
      ui.focused = true;
      if (!detached) {
        void refreshNow();
        refreshUpdates();
      }
    };
    const onBlur = (): void => void (ui.focused = false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    // Cached review requests feed the Inbox badge (no network before first paint: cache only).
    if (!detached) {
      void reviews.load({ kind: 'all' }, 'review_requested', false);
      void refreshNow();
      refreshUpdates();
    }

    return () => {
      void unlistenUpdate?.then((off) => off());
      stopKeys();
      offPrefix();
      offRemoved();
      offDropped();
      offQuit();
      offOpen();
      offClick();
      offCtl();
      mql?.removeEventListener('change', onScheme);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  });

  const active = $derived(projects.active);

  const VIEW_ICONS: Record<GlobalView, string> = {
    overview: ICON_FOR.overview,
    now: ICON_FOR.queue,
    tickets: ICON_FOR.ticket,
    reviews: ICON_FOR.pullRequest,
  };
  // Queue, Tickets and Reviews follow the project scope; while one is set the header says so and clears it.
  const SCOPED: GlobalView[] = ['now', 'tickets', 'reviews'];
  const scoped = $derived(
    ui.view && !ui.settings && SCOPED.includes(ui.view) && listScope.project
      ? (projects.byId(listScope.project)?.name ?? null)
      : null,
  );
  // The session tab header (#576, DIRECTION §5.2).
  const tab = $derived(!ui.settings && !ui.view && active ? currentTab(active.id) : null);
  const tabItem = $derived(tab ? workItemOfTab(tab) : null);
  const claude = $derived(
    tab ? (liveSessionsOfTab(tab).find((s) => s.kind.type === 'claude') ?? null) : null,
  );
  const usage = $derived(claude?.claude?.usage ?? null);
  // The budget is per work item: compare the item's whole spend, else this session's.
  const overBudgetNow = $derived(
    !!usage &&
      !!active &&
      overBudget(
        tabItem ? itemCost(tabItem, sessions.all) : usage.cost_usd,
        settings.value(active.id)?.claude.budget_usd,
      ),
  );
  const header = $derived.by(
    (): { icon: string; title: string; state?: RunState | null; description?: string } => {
      if (ui.settings) return { icon: ICON_FOR.settings, title: t('Settings') };
      if (ui.view === 'overview' && ui.page)
        return { icon: VIEW_ICONS.overview, title: `${VIEW_NAMES.overview} › ${ui.page.title}` };
      if (ui.view) return { icon: VIEW_ICONS[ui.view], title: VIEW_NAMES[ui.view] };
      if (!active) return { icon: ICON_FOR.project, title: 'Kelta' };
      return tab
        ? { icon: tabIcon(tab), title: tabTitle(tab), state: tabState(tab) }
        : { icon: ICON_FOR.project, title: active.name };
    },
  );
</script>

<main class="shell" data-testid="shell" data-theme-resolved={resolvedTheme}>
  {#if !detached}<AppHeader {waiting} />{/if}
  <div class="row">
    {#if !detached && !ui.view && !ui.settings && !sidebar.collapsed}
      <Sidebar />
    {/if}
    <div class="main">
      {#if detached}
        <!-- A detached window (#342): its tab alone, under the native title bar. -->
        {#if ui.settings}
          <GlobalHost view="settings" />
        {:else}
          <Workspace projectId={detached.project_id} tabId={detached.tab_id} />
        {/if}
      {:else}
        <ViewHeader
          icon={header.icon}
          title={header.title}
          runState={header.state}
          description={header.description}
          bare={ui.view === 'overview' && (!ui.page || compact.current)}
          wide={!ui.view && !ui.settings}
        >
          {#snippet meta()}
            {#if tab && active}
              <span class="project" data-testid="view-header-project"
                ><LineSwatch color={active.color} />{active.name}</span
              >
              {#if tabItem}
                <span class="branch" data-testid="view-header-branch"
                  ><Icon name={ICON_FOR.branch} size={14} />{tabItem.branch}</span
                >
              {/if}
            {/if}
          {/snippet}
          {#if scoped}
            <Button size="sm" icon="x" onclick={() => void dispatch('scope.clear')} data-testid="scope-clear">
              {scoped} · {t('Show all projects')}
            </Button>
          {/if}
          {#if usage}
            <span class="usage" data-testid="view-header-usage"
              >{#if usage.context_pct !== null}<span
                  class:hot={ctxHot(usage)}
                  title={ctxHot(usage) ? t('Compacts soon') : t('Context window used')}
                  >{t('ctx')} {Math.round(usage.context_pct)}%</span
                >&nbsp;·&nbsp;{/if}<span
                class:over={overBudgetNow}
                title={overBudgetNow ? t('Over budget') : t('Spent by this session')}
                >{usd(usage.cost_usd)}</span
              ></span
            >
          {/if}
          {#if active && claude?.claude?.hooks_active === false}
            <span class="hooks" data-testid="hooks-badge"
              ><Badge
                tone="warn"
                title={t(
                  "Kelta can't tell when Claude is working or waiting. Fix installs the Claude Code status hooks.",
                )}>{t('Live status off')}</Badge
              >
              <Button
                size="sm"
                variant="secondary"
                onclick={() =>
                  openContent(active.id, { content: { kind: 'diagnostics' }, placement: 'new_tab' })}
                >{t('Fix')}</Button
              ></span
            >
          {/if}
          {#if tab && hasInfo(tab)}
            <IconButton
              icon={ICON_FOR.info}
              label={t('Info')}
              chord={chordFor('info.toggle')}
              size="sm"
              active={info.isOpen(tab.id)}
              data-testid="view-header-info"
              onclick={() => void dispatch('info.toggle')}
            />
          {/if}
        </ViewHeader>
        {#if ui.settings}
          <GlobalHost view="settings" />
        {:else if ui.view}
          <GlobalHost view={ui.view} />
        {:else if active}
          <Workspace projectId={active.id} />
        {:else if projects.loaded}
          <EmptyState
            icon="folder"
            title={t('No project open')}
            body={t('Switch to a project, or create one from a code folder.')}
          >
            {#snippet actions()}
              <Button variant="primary" onclick={() => ui.openSheet('project_new')}
                >{t('Create project from folder')}</Button
              >
              <Button chord={chordFor('project.switcher')} onclick={() => ui.openOverlay('palette')}
                >{t('Switch project')}</Button
              >
            {/snippet}
          </EmptyState>
        {:else}
          <div class="grow"></div>
        {/if}
        {#if prefixHint}<WhichKey />{/if}
        {#if prefixArmed}
          <span class="prefix" role="status" data-testid="status-prefix">{t('Prefix: press a key')}</span>
        {/if}
      {/if}
    </div>
  </div>

  {#if (ui.overlay === 'palette' || ui.overlay === 'switcher') && Palette}
    <!-- ⌘K's palette, or ui.pickProject's project picker; the key remounts it when one swaps for the other. -->
    {#key ui.overlay}
      <Palette
        initialQuery={ui.paletteQuery}
        onclose={() => ui.closeOverlay()}
        projectsOnly={ui.pick
          ? { placeholder: ui.pick.placeholder, onpick: (id: string) => ui.resolvePick(id) }
          : undefined}
      />
    {/key}
  {:else if ui.overlay === 'capture'}
    <CaptureOverlay onclose={() => ui.closeOverlay()} />
  {/if}
  <SheetHost />
  <DialogHost />
  <p class="k-visually-hidden" aria-live="polite" data-testid="home-announce">{heard}</p>
  <ToastHost />
  <JumpHud />
  <StopConfirm />
</main>

<style>
  .shell {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    background: var(--k-sunken);
  }

  .row {
    flex: 1;
    display: flex;
    min-width: 0;
    min-height: 0;
  }

  .main {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .grow {
    flex: 1;
  }

  .project {
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
    flex: none;
    color: var(--k-fg-muted);
    font-weight: normal;
  }

  .branch {
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
    min-width: 0;
    overflow: hidden;
    color: var(--k-fg-muted);
    font-family: var(--k-font-mono);
    font-size: 12px;
    font-weight: normal;
  }

  .usage {
    flex: none;
    color: var(--k-fg-muted);
    font-size: 12px;
    font-weight: normal;
    font-variant-numeric: tabular-nums;
  }

  .hot {
    color: var(--ink-1);
    font-weight: var(--k-weight-strong);
  }

  .over {
    color: var(--k-danger);
  }

  .hooks {
    display: inline-flex;
    align-items: center;
    gap: var(--k-space-3);
    flex: none;
  }

  .prefix {
    position: absolute;
    left: var(--k-space-3);
    bottom: var(--k-space-2);
    padding: var(--k-space-1) var(--k-space-3);
    border: 1px solid var(--k-border);
    border-radius: 999px;
    background: var(--k-bg-float);
    color: var(--k-accent);
    font-size: var(--k-font-size-sm);
    font-weight: var(--k-weight-strong);
    pointer-events: none;
  }
</style>
