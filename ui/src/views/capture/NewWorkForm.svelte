<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { dispatch } from '$lib/actions';
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectId, SessionId, Ticket, WorkflowInfo, WorkItemId } from '$lib/gen';
  import { stateOf, type RunState } from '$lib/state';
  import {
    openExternal,
    sessionSpawnTemplate,
    trackerCreate,
    workPlan,
    workStart,
    workStartNow,
    workflowRun,
    workflowsIn,
  } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { layout, projects, sessions, settings, tickets, toasts, ui, work } from '$lib/stores';
  import { Button, Icon, ICON_FOR, Select, Spinner, StateIcon, TextInput } from '$lib/ui';
  import { currentPlatform, formatChord } from '$lib/ui/format';

  import {
    activateProject,
    currentTab,
    focusedPane,
    focusPaneById,
    openView,
    railProjects,
    revealSession,
  } from '../../shell/nav';
  import { homeRows } from '../home/rows';
  import { home } from '../home/state.svelte';
  import { openContent } from '../work/nav';
  import { captureProject, draft, projectPick } from './lane.svelte';
  import { startLine } from './startLine';

  interface Props {
    prefix: 'capture' | 'home-capture';
    panel?: boolean;
    onclose?: () => void;
    onescape?: () => void;
  }
  let { prefix, panel = false, onclose = () => {}, onescape }: Props = $props();

  const rail = $derived(railProjects());
  const want = captureProject();
  const first = railProjects();
  const pick = projectPick(
    first.find((p) => p.id === want)?.id ?? first[0]?.id ?? 'home',
    (id) => rail.some((p) => p.id === id),
    untrack(() => panel),
  );
  const projectId = $derived(pick.id);
  $effect(() => {
    if (!rail.some((p) => p.id === pick.id)) pick.id = rail[0]?.id ?? pick.id;
  });
  let text = $state(untrack(() => (panel ? '' : ui.paletteQuery || draft.text)));
  let wrapper = $state<HTMLElement>();
  const chord = (c: string) => formatChord(c).join(currentPlatform() === 'macos' ? '' : '+');
  let pending = $state(0);
  let failure = $state<string | null>(null);
  let closed = false;
  onDestroy(() => {
    closed = true;
    if (!panel) draft.text = text;
  });

  function fail(err: unknown, inline: string, context: string): void {
    if (closed) toasts.error(err, context);
    else failure = inline;
  }

  function openSources(): void {
    onclose();
    void dispatch('settings.open', { section: 'sources' });
  }

  const emptyMsg = t('Describe the work first.');
  $effect(() => {
    if (text.trim() !== '' && failure === emptyMsg) failure = null;
  });
  let log = $state<
    {
      icon: string;
      text: string;
      open: (() => void) | null;
      session: SessionId | null;
      item?: { id: WorkItemId; project: string };
    }[]
  >([]);

  const hasRepo = $derived((projects.byId(projectId)?.repos.length ?? 0) > 0);
  const projectName = $derived(projects.byId(projectId)?.name ?? projectId);
  const noTracker = $derived(
    projects.byId(projectId)?.tracker?.views.length
      ? null
      : t('{project} has no tracker. Add one in Settings › Sources.', { project: projectName }),
  );
  let ticketFlow = $state<string | null>(null);
  $effect(() => {
    const id = projectId;
    ticketFlow = null;
    if (panel || noTracker) return;
    let stale = false;
    void workflowsIn({ project_id: id }).then(
      (all) => {
        if (!stale) ticketFlow = all.find((w) => w.takes_ticket)?.label ?? null;
      },
      () => {},
    );
    return () => (stale = true);
  });
  const keys = {
    start: chord('mod+enter'),
    open: chord('alt+enter'),
    ticket: chord('mod+shift+enter'),
    project: `${chord('alt+up')}/${chord('alt+down')}`,
  };
  const keyHint = $derived(
    ticketFlow
      ? t(
          '{start} Start · {open} Start and open · {ticket} File ticket and run {workflow} · {project} Project',
          {
            ...keys,
            workflow: ticketFlow,
          },
        )
      : t('{start} Start · {open} Start and open · {ticket} File ticket · {project} Project', keys),
  );
  const stateOfId = (id: SessionId): RunState | null => {
    const s = sessions.get(id);
    return s ? stateOf(s) : null;
  };
  function cycle(delta: 1 | -1): void {
    const i = rail.findIndex((p) => p.id === projectId);
    pick.id = rail[(i + delta + rail.length) % rail.length]?.id ?? pick.id;
  }

  let queue: Promise<void> = Promise.resolve();

  function submit(kind: 'claude' | 'ticket', andOpen = false): void {
    const task = text.trim();
    if (kind === 'ticket' && noTracker) {
      failure = noTracker;
      return;
    }
    if (task === '') {
      failure = emptyMsg;
      return;
    }
    text = '';
    failure = null;
    pending += 1;
    const id = projectId;
    queue = queue.then(() => (kind === 'ticket' ? file(task, id) : start(task, id, andOpen)));
  }

  function showOnHome(rowId: string, andOpen: boolean): void {
    if (panel) return;
    const show = andOpen && !closed;
    if (show) {
      onclose();
      openView('overview');
    }
    home.started = { id: rowId, open: show };
  }

  async function file(task: string, projectId: ProjectId): Promise<void> {
    const name = projects.byId(projectId)?.name ?? projectId;
    try {
      const at = task.indexOf('\n');
      let ticket: Ticket;
      try {
        ticket = await trackerCreate({
          project_id: projectId,
          title: at < 0 ? task : task.slice(0, at),
          body_md: at < 0 ? '' : task.slice(at + 1).trim(),
        });
      } catch (err) {
        const e = toIpcError('tracker_create', err);
        fail(
          err,
          t('Could not file the ticket: {reason}', { reason: e.message }) +
            (e.code === 'needs_auth' || e.code === 'permission_denied'
              ? ' ' + t('Check the account in Settings › Integrations.')
              : ''),
          t('Could not file the ticket in {project}: {task}', { project: name, task }),
        );
        text = text ? `${text}\n${task}` : task;
        return;
      }
      void tickets.loadDetail(ticket.ref);
      const key = ticket.ref.key;
      log = [
        ...log,
        {
          icon: ICON_FOR.ticket,
          text: t('Filed {key} in {project}', { key, project: name }),
          open: () => openTicket(ticket, projectId),
          session: null,
        },
      ];
      const all = await workflowsIn({ project_id: projectId }).catch(() => [] as WorkflowInfo[]);
      const wf = all.find((w) => w.takes_ticket);
      if (!wf) {
        failure = t('No workflow in {project} takes a ticket.', { project: name });
        return;
      }
      try {
        const run = await workflowRun({
          ticket: ticket.ref,
          workflow: wf.name,
          project_id: projectId,
        });
        log = [
          ...log,
          {
            icon: ICON_FOR.workflow,
            text: t('Started {workflow} on {key}', { workflow: wf.label, key }),
            open: () => open(run.session.id),
            session: run.session.id,
          },
        ];
        showOnHome(run.session.id, false);
      } catch (err) {
        const msg = t('Could not start {workflow} on {key}: {reason}', {
          workflow: wf.label,
          key,
          reason: toIpcError('workflow_run', err).message,
        });
        fail(err, msg, msg);
      }
    } finally {
      pending -= 1;
    }
  }

  function openTicket(ticket: Ticket, projectId: ProjectId): void {
    if (!settings.trackerViews) {
      openExternal({ url: ticket.url }).catch((err) => toasts.error(err, t('Open in browser')));
      return;
    }
    onclose();
    void activateProject(projectId).then(() =>
      openContent(projectId, { kind: 'ticket_detail', ticket: ticket.ref }, { placement: 'new_tab' }),
    );
  }

  async function start(task: string, projectId: ProjectId, andOpen: boolean): Promise<void> {
    const name = projects.byId(projectId)?.name ?? projectId;
    try {
      let sessionId: SessionId | null;
      let started: { id: WorkItemId; project: string } | undefined;
      if ((projects.byId(projectId)?.repos.length ?? 0) > 0) {
        const plan = await workPlan({
          project_id: projectId,
          source: { kind: 'branch', name: '', task, repo: null },
        });
        const before = currentTab(projectId);
        const pane = focusedPane(projectId);
        const item = await workStart({ plan });
        work.upsert(item);
        if (item.state.kind === 'failed') {
          toasts.warn(t('{branch}: start failed at {step}', { branch: item.branch, step: item.state.step }));
          return;
        }
        if (before && pane && projects.activeId === projectId && ui.view === null) {
          await layout.load(projectId).catch(() => null);
          focusPaneById(projectId, before.id, pane.id);
        }
        sessionId = item.session_ids[0] ?? null;
        started = { id: item.id, project: name };
      } else {
        const created = await sessionSpawnTemplate({
          project_id: projectId,
          template_id: 'claude',
          ctx: {
            repo_id: null,
            cwd: null,
            session_id: null,
            work_item_id: null,
            ticket: null,
            review: null,
            extra: { task },
          },
          placement: 'background',
        });
        for (const s of created) sessions.upsert(s);
        sessionId = created[0]?.id ?? null;
      }
      const id = sessionId;
      log = [
        ...log,
        {
          icon: ICON_FOR.claude,
          text: startLine(null, name).text,
          open: id ? () => open(id) : null,
          session: id,
          item: started,
        },
      ];
      const rowId = id ?? started?.id;
      if (rowId) showOnHome(rowId, andOpen);
    } catch (err) {
      fail(
        err,
        toIpcError('work_start', err).message,
        t('Could not start Claude in {project}: {task}', { project: name, task }),
      );
      text = text ? `${text}\n${task}` : task;
    } finally {
      pending -= 1;
    }
  }

  async function startNow(id: WorkItemId): Promise<void> {
    try {
      work.upsert(await workStartNow({ id }));
    } catch (err) {
      toasts.error(err, t('Start now'));
    }
  }

  const refocus = (): void => wrapper?.querySelector('textarea')?.focus();

  export function startIn(id: ProjectId): void {
    pick.id = id;
    refocus();
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      submit(e.shiftKey ? 'ticket' : 'claude');
    } else if (!panel && e.altKey && e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) submit('claude', true);
    } else if (e.altKey && (e.code === 'ArrowUp' || e.code === 'ArrowDown') && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      cycle(e.code === 'ArrowUp' ? -1 : 1);
    } else if (panel && e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      onescape?.();
    }
  }

  function open(id: SessionId): void {
    onclose();
    const row = homeRows().find((r) => r.session?.id === id);
    void (row ? dispatch('decision.open', { id: row.id }) : revealSession(id));
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="capture" class:panel data-testid={prefix} aria-busy={pending > 0} bind:this={wrapper} {onkeydown}>
  <TextInput
    multiline
    rows={3}
    id="{prefix}-text"
    autofocus={!panel}
    placeholder={t('What should get done?')}
    bind:value={text}
  />
  <div class="controls">
    <div class="who">
      <div class="pick">
        <Icon name={ICON_FOR.project} />
        <Select
          id="{prefix}-project"
          label={t('Project')}
          options={rail.map((p) => ({ value: p.id, label: p.name }))}
          bind:value={pick.id}
          onchange={refocus}
        />
      </div>
      {#if panel}
        <span class="note">{hasRepo ? t('Claude, new worktree') : t('Claude, in the project folder')}</span>
      {/if}
    </div>
    <div class="start">
      <Button
        variant="primary"
        chord="mod+enter"
        data-testid="{prefix}-start"
        onclick={() => {
          submit('claude');
          refocus();
        }}
      >
        {t('Start')}
      </Button>
    </div>
  </div>
  {#if panel}
    <p class="note">{t('Project follows the row you are on.')}</p>
  {:else}
    <p class="starting" data-testid="{prefix}-keys">{keyHint}</p>
  {/if}
  <span class="k-visually-hidden" role="status" data-testid="{prefix}-project-live"
    >{t('Project: {project}', { project: projectName })}</span
  >
  {#if failure}
    <p class="fail" role="alert" data-testid="{prefix}-error">{failure}</p>
    {#if failure === noTracker}
      <button type="button" class="k-link" data-testid="{prefix}-sources" onclick={openSources}>
        {t('Open sources')}
      </button>
    {/if}
  {/if}
  {#if pending > 0}
    <p class="starting" data-testid="{prefix}-pending">
      <Spinner size={14} label={t('Starting…')} />{t('Starting…')}
    </p>
  {/if}
  {#if log.length > 0}
    <ul class="log" data-testid="{prefix}-log" aria-live="polite">
      {#each log as entry, i (i)}
        {@const item = entry.item ? work.get(entry.item.id) : null}
        {@const line = item ? startLine(item, entry.item!.project) : null}
        {@const sid = entry.session ?? item?.session_ids[0] ?? null}
        <li data-testid="{prefix}-log-line">
          <Icon name={entry.icon} size={14} />
          {#if sid}
            <button type="button" class="k-link" onclick={() => open(sid)}>{line?.text ?? entry.text}</button>
          {:else if entry.open}
            <button type="button" class="k-link" onclick={entry.open}>{entry.text}</button>
          {:else}
            {line?.text ?? entry.text}
          {/if}
          {#if line?.queued && item}
            <button
              type="button"
              class="k-link"
              data-testid="{prefix}-log-start"
              onclick={() => {
                void startNow(item.id);
                refocus();
              }}>{t('Start now')}</button
            >
          {/if}
          {#if sid}<StateIcon state={stateOfId(sid)} label />{/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .capture,
  .controls {
    display: flex;
    gap: var(--k-space-3);
  }

  .controls {
    align-items: flex-end;
  }

  .capture {
    flex-direction: column;
  }

  .capture > .k-link {
    align-self: flex-start;
  }

  .pick {
    position: relative;
    flex: 1;
    min-width: 0;
  }

  .pick :global(select) {
    width: 100%;
    min-width: 0;
    padding-left: calc(var(--k-space-3) + 16px + var(--k-space-2));
    text-overflow: ellipsis;
  }

  .starting {
    display: flex;
    align-items: center;
    gap: var(--k-space-2);
    margin: 0;
    color: var(--k-fg-subtle);
    font-size: var(--k-font-size-xs);
  }

  .pick > :global(svg) {
    position: absolute;
    bottom: calc((var(--k-control-height) - 16px) / 2);
    left: var(--k-space-3);
    color: var(--k-fg-subtle);
    pointer-events: none;
  }

  .capture :global(textarea) {
    font-size: var(--k-font-size-lg);
    resize: none;
  }

  .log {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-2);
    margin: 0;
    padding: 0;
    color: var(--k-fg-subtle);
    font-size: var(--k-font-size-xs);
    list-style: none;
  }

  .log li {
    display: flex;
    align-items: center;
    gap: var(--k-space-2);
  }

  .fail {
    margin: 0;
    padding: var(--k-space-2) var(--k-space-3);
    border-radius: var(--k-radius-sm);
    background: var(--k-bg-sunken);
    color: var(--k-danger);
  }

  .panel {
    padding: var(--k-s3);
    gap: var(--k-s2);
    border: 1px solid var(--rule-2);
    border-radius: var(--k-radius-lg);
  }

  .who {
    display: contents;
  }

  .panel .who {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
  }

  .panel .controls {
    flex-direction: column;
    align-items: stretch;
  }

  .panel .start :global(button) {
    width: 100%;
  }

  .note {
    flex: none;
    margin: 0;
    font: var(--type-meta);
    color: var(--ink-3);
  }
</style>
