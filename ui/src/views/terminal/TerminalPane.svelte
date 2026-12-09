<script lang="ts">
  // Terminal pane: shows the pooled xterm view of one session (ARCHITECTURE §9). The view is created
  // and attached by the pool; this component owns the container, the exit banner, the attach error
  // state, the search bar and the context menu.
  import { untrack } from 'svelte';

  import { t } from '$lib/i18n/index.svelte';
  import type { PaneProps } from '$app/registry';
  import { confirms } from '../../shell/confirm.svelte';
  import { runStatusLabel } from '../../shell/labels';
  import { closePaneById, openContent } from '../../shell/nav';
  import { sessions, settings, toasts, ui, work } from '$lib/stores';
  import { terminalPool } from '$lib/terminal';
  import { terminalUi } from '$lib/terminal/ui.svelte';
  import type { TerminalView, ViewState } from '$lib/terminal/view';
  import { dispatch } from '$lib/actions';
  import { outsideJump, sessionTextTail } from '$lib/ipc/commands';
  import { LAMP_STATE, stateOf } from '$lib/state';
  import {
    Button,
    currentPlatform,
    EmptyState,
    ErrorState,
    Kbd,
    Menu,
    StateIcon,
    type MenuItem,
  } from '$lib/ui';
  import ClaudeAnswer from '$lib/ui/ClaudeAnswer.svelte'; // by path: the $lib/ui index would make a cycle

  import { phaseNow } from '../work/live';
  import { workKey } from '../work/phase';
  import SearchBar from './SearchBar.svelte';

  let { projectId, tabId, paneId, content, visible, focused }: PaneProps<'terminal'> = $props();

  const sessionId = $derived(content.session_id);
  const session = $derived(sessions.get(sessionId));

  let container = $state<HTMLDivElement>();
  let view = $state<TerminalView | null>(null);
  let viewState = $state<ViewState>({
    attaching: true,
    attached: false,
    exited: false,
    exitCode: null,
    error: null,
  });
  let menu = $state<{ x: number; y: number } | null>(null);

  // Parked (#142) or not restored yet: the next attach respawns it (`claude --resume`, nvim -S).
  const dormant = $derived(session?.lifecycle === 'dormant');
  const exited = $derived(!dormant && (viewState.exited || session?.lifecycle === 'exited'));
  const exitCode = $derived(viewState.exitCode ?? session?.exit_code ?? null);
  // Its Claude runs in an external terminal or tmux (#347): this pane only waits for it.
  const host = $derived(session?.claude?.host);

  // Claude asks (DIRECTION §5.2, #581): its question in a strip above the terminal, which fits to the rest.
  const needs = $derived(!!session && stateOf(session) === 'needs');
  // Claude's own numbered prompt (needs_input, no MCP question) is read from the last lines, as in the Overview detail.
  let tail = $state('');
  $effect(() => {
    if (!needs) return;
    void session?.status; // reloaded on status changes, not on each output frame
    let alive = true;
    sessionTextTail({ id: sessionId, max_lines: 20 })
      .then((text) => {
        if (alive) tail = text;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  });

  async function focusHost(): Promise<void> {
    try {
      const place = await outsideJump({ id: sessionId });
      if (place) toasts.info(t('Kelta could not bring it forward: {place}', { place }));
    } catch (err) {
      toasts.error(err, t('Could not reach that Claude session'));
    }
  }
  // The session was killed or removed: nothing to show (and nothing to attach to).
  const missing = $derived(sessions.loaded && !session);
  const searching = $derived(terminalUi.searchSession === sessionId);
  // Tickets this session's background runs hold (MCP `claim_ticket`, #235).
  const claims = $derived(
    work.all.filter((w) => w.run?.session_id === sessionId && w.state.kind !== 'finished'),
  );

  // Show the pooled view while the pane is visible; hide (not destroy) it otherwise.
  $effect(() => {
    if (!container || !visible || missing) return;
    const id = sessionId;
    const el = container;
    let alive = true;
    let off: (() => void) | null = null;
    terminalPool
      .show(id, el)
      .then(() => {
        if (!alive) return;
        const v = terminalPool.get<TerminalView>(id);
        if (!v) return;
        view = v;
        viewState = v.state;
        off = v.onState((s) => (viewState = s));
        v.confirmPaste = askPaste;
        v.onRequest = (r) => (r === 'restart' ? void restart() : close());
        // A pooled view of a session parked since: showing it again resumes the session.
        if (sessions.get(id)?.lifecycle === 'dormant' && v.state.attached) void v.reattach();
        if (focused && ui.overlay !== 'capture') v.focus();
        void runProbe();
      })
      .catch((err: unknown) => {
        if (alive) {
          viewState = {
            attaching: false,
            attached: false,
            exited: false,
            exitCode: null,
            error: { code: 'internal', message: err instanceof Error ? err.message : String(err) },
          };
        }
      });
    return () => {
      alive = false;
      off?.();
      const v = terminalPool.get<TerminalView>(id);
      if (v) {
        v.confirmPaste = null;
        v.onRequest = null;
      }
      view = null;
      terminalPool.hide(id);
    };
  });

  // Keyboard focus follows the focused pane, except while quick capture is open: it stays in its field (#578).
  $effect(() => {
    if (focused && visible && view && untrack(() => ui.overlay) !== 'capture') view.focus();
  });

  // Viewing a session marks it seen (clears its attention); Your turn stays until a prompt (#651).
  $effect(() => {
    const s = session;
    if (visible && focused && ui.focused && s && !s.seen) void sessions.markSeen(s.id).catch(() => {});
  });

  // Linux, first run, `terminal.renderer = auto`: suggest WebGL when it measurably renders better.
  async function runProbe(): Promise<void> {
    const { maybeRunRenderProbe } = await import('$lib/terminal/probe');
    await maybeRunRenderProbe({
      platform: currentPlatform(),
      renderer: settings.value()?.terminal.renderer ?? 'auto',
      onSuggest: (r) =>
        toasts.push(
          {
            level: 'info',
            text: t('WebGL renders {webgl} fps against {dom} fps for the DOM renderer here.', {
              webgl: Math.round(r.webglFps),
              dom: Math.round(r.domFps),
            }),
            action: { label: t('Use WebGL'), command: 'terminal.set_renderer', args: { renderer: 'webgl' } },
          },
          { timeoutMs: 0 },
        ),
    });
  }

  async function askPaste(text: string): Promise<boolean> {
    const lines = text.replace(/[\r\n]+$/, '').split(/\r\n|\r|\n/).length;
    const answer = await confirms.ask({
      title: t('Paste multiple lines?'),
      body: t(
        'The text has {n} lines and the program is not using bracketed paste, so each newline will run as Enter.',
        { n: lines },
      ),
      details: text.split(/\r\n|\r|\n/).slice(0, 5),
      actions: [{ id: 'paste', label: t('Paste'), variant: 'primary' }],
    });
    return answer === 'paste';
  }

  function close(): void {
    closePaneById(projectId, tabId, paneId);
  }

  async function restart(): Promise<void> {
    try {
      await sessions.restart(sessionId);
      await view?.reattach();
    } catch (err) {
      toasts.error(err, t('Restarting the session failed'));
    }
  }

  async function retryAttach(): Promise<void> {
    await view?.reattach();
  }

  function closeSearch(): void {
    terminalUi.searchSession = null;
    view?.clearSearch();
    view?.focus();
  }

  function menuItems(): MenuItem[] {
    return [
      { id: 'copy', label: t('Copy'), icon: 'copy', disabled: !view?.term.hasSelection() },
      { id: 'paste', label: t('Paste'), icon: 'clipboard' },
      { id: 'search', label: t('Search…'), icon: 'search', separator: true },
      { id: 'clear', label: t('Clear screen'), icon: 'trash' },
    ];
  }

  async function onMenu(id: string): Promise<void> {
    if (!view) return;
    if (id === 'copy') await view.copy();
    else if (id === 'paste') await view.paste();
    else if (id === 'search') terminalUi.searchSession = sessionId;
    else if (id === 'clear') view.term.clear();
    view.focus();
  }

  function oncontextmenu(e: MouseEvent): void {
    // Applications that track the mouse own the right click.
    if (!view || view.term.modes.mouseTrackingMode !== 'none' || !container?.contains(e.target as Node))
      return;
    e.preventDefault();
    menu = { x: e.clientX, y: e.clientY };
  }
</script>

<div
  class="terminal"
  data-testid="terminal-pane"
  data-session-id={sessionId}
  data-attached={viewState.attached}
  {oncontextmenu}
  role="presentation"
>
  {#if session && needs}
    <section class="needs" data-testid="needs-strip" aria-label={t('Needs you')}>
      <ClaudeAnswer {session} {tail} numbered={false} onleave={() => view?.focus()} />
    </section>
  {/if}
  <!-- The overlays anchor here, below the strip, so none of them covers it. -->
  <div class="body">
    <div class="host" bind:this={container}></div>

    {#if searching && view}
      <SearchBar {view} onclose={closeSearch} />
    {/if}

    {#if claims.length > 0}
      <ul class="claims" data-testid="run-claims" aria-label={t("Tickets held by this session's runs")}>
        {#each claims as w (w.id)}
          <li title={w.run?.note ?? undefined}>
            <StateIcon state={LAMP_STATE[phaseNow(w).lamp]} size={14} />{workKey(w)} · {w.run?.phase ??
              t('claimed')} · {runStatusLabel(w.run?.state ?? '')}
          </li>
        {/each}
      </ul>
    {/if}

    {#if missing}
      <div class="overlay" data-testid="terminal-missing">
        <EmptyState
          icon="square-terminal"
          title={t('This session is gone')}
          body={t('Its process was stopped or removed.')}
        >
          {#snippet actions()}
            <Button icon="x" onclick={close}>{t('Close pane')}</Button>
          {/snippet}
        </EmptyState>
      </div>
    {:else if viewState.error}
      <div class="overlay" data-testid="terminal-error">
        <ErrorState
          error={viewState.error.message}
          title={viewState.error.code === 'not_found'
            ? t('Program not found')
            : t('Could not start this session')}
          onretry={retryAttach}
        >
          {#snippet actions()}
            {#if viewState.error?.code === 'not_found'}
              <Button icon="settings" onclick={() => void dispatch('settings.open', { section: 'editors' })}
                >{t('Open editor settings')}</Button
              >
            {/if}
            <Button
              icon="activity"
              onclick={() =>
                openContent(projectId, { content: { kind: 'diagnostics' }, placement: 'new_tab' })}
              >{t('Open diagnostics')}</Button
            >
          {/snippet}
        </ErrorState>
      </div>
    {:else if dormant}
      <div class="banner" role="status" data-testid="parked-banner">
        <span class="mark parked" aria-hidden="true"></span>
        {#if viewState.attaching}
          <span class="what">{t('Resuming…')}</span>
        {:else}
          <span class="what">{t('Parked.')}</span>
          <Button size="sm" variant="primary" icon="play" onclick={retryAttach}>{t('Resume')}</Button>
        {/if}
      </div>
    {:else if exited}
      <div class="banner" role="status" data-testid="exit-banner">
        <span class="mark" aria-hidden="true"></span>
        <span class="what"
          >{exitCode === null || exitCode === 0
            ? t('Finished.')
            : exitCode === -1
              ? t('Stopped by a signal.')
              : t('Failed with exit code {code}.', { code: exitCode })}</span
        >
        <!-- The buttons carry the actions; the key hints drop out first when the pane is narrow. -->
        <span class="keys" aria-hidden="true">
          <span class="key"><Kbd chord="enter" /> {t('Restart')}</span>
          <span class="key"><Kbd chord="x" /> {t('Close')}</span>
        </span>
        <Button size="sm" variant="primary" icon="refresh-cw" onclick={restart}>{t('Restart')}</Button>
        <Button size="sm" icon="x" onclick={close}>{t('Close')}</Button>
      </div>
    {:else if host}
      <div class="banner" role="status" data-testid="host-banner">
        <span class="what"
          >{host === 'multiplexer'
            ? t('Claude runs in tmux.')
            : t('Claude runs in an external terminal.')}</span
        >
        <Button size="sm" variant="primary" icon="external-link" onclick={() => void focusHost()}
          >{t('Focus')}</Button
        >
      </div>
    {/if}
  </div>
</div>

{#if menu}
  <Menu
    items={menuItems()}
    x={menu.x}
    y={menu.y}
    label={t('Terminal')}
    onselect={(id) => void onMenu(id)}
    onclose={() => (menu = null)}
  />
{/if}

<style>
  .terminal {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    background: var(--k-term-bg);
    overflow: hidden;
  }

  .body {
    position: relative;
    flex: 1;
    min-height: 0;
  }

  .host {
    position: absolute;
    inset: 0;
  }

  .needs {
    flex: none;
    max-height: 50%;
    overflow-y: auto;
    padding: var(--k-space-2) var(--k-space-3);
    background: var(--k-state-needs-tint);
    color: var(--k-fg);
  }

  .claims {
    position: absolute;
    top: var(--k-space-2);
    right: var(--k-space-3);
    z-index: 2;
    margin: 0;
    padding: var(--k-space-1) var(--k-space-2);
    list-style: none;
    background: var(--k-select);
    color: var(--k-fg-muted);
    font-size: var(--k-font-size-xs);
    border-radius: var(--k-radius-sm);
  }

  .claims li {
    display: flex;
    align-items: center;
    gap: var(--k-space-2);
    white-space: nowrap;
  }

  .banner {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    gap: var(--k-space-3);
    padding: var(--k-space-2) var(--k-space-3);
    background: var(--k-select);
    color: var(--k-fg);
    z-index: 3;
  }

  .mark {
    width: 7px;
    height: 7px;
    transform: rotate(45deg);
    background: var(--k-state-failed);
  }

  .mark.parked {
    transform: none;
    border-radius: 50%;
    background: transparent;
    border: 1.5px solid var(--k-fg-muted);
  }

  .what {
    flex: none;
    white-space: nowrap;
  }

  /* One line tall: hints that do not fit wrap out of view, the buttons keep their place. */
  .keys {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--k-space-4);
    flex: 1;
    min-width: 0;
    height: var(--k-control-height-sm);
    overflow: hidden;
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-muted);
    white-space: nowrap;
  }

  .key {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: var(--k-control-height-sm);
  }

  .overlay {
    position: absolute;
    inset: 0;
    z-index: 3;
    background: var(--k-ground);
  }
</style>
