<script lang="ts">
  // New work (#659): one sentence, ⌘↩ starts Claude in a new worktree, ⌘⇧↩ ticket-pass on a new ticket; stays open for more.
  import { onDestroy } from 'svelte';
  import { dispatch } from '$lib/actions';
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectId, SessionId, Ticket, WorkflowInfo } from '$lib/gen';
  import { stateOf, type RunState } from '$lib/state';
  import {
    openExternal,
    sessionSpawnTemplate,
    trackerCreate,
    workPlan,
    workAttemptsStart,
    workStart,
    workflowRun,
    workflowsIn,
  } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { layout, projects, sessions, settings, toasts, ui, work } from '$lib/stores';
  import { Button, Icon, ICON_FOR, Select, Sheet, Spinner, StateIcon, TextInput, Toggle } from '$lib/ui';
  import { currentPlatform, formatChord } from '$lib/ui/format';

  import {
    activateProject,
    currentTab,
    focusedPane,
    focusPaneById,
    railProjects,
    revealSession,
  } from '../../shell/nav';
  import { homeRows } from '../home/rows';
  import { openContent } from '../work/nav';
  import { captureProject } from './lane.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const rail = railProjects();
  const want = captureProject();
  let projectId = $state<ProjectId>(rail.find((p) => p.id === want)?.id ?? rail[0]?.id ?? 'home');
  let text = $state(ui.paletteQuery);
  let tries = $state(false); // Try 3 ways (#672): one start, then off again
  const chord = (c: string) => formatChord(c).join(currentPlatform() === 'macos' ? '' : '+');
  const keyHint = t('{start} Start · {ticket} File ticket · {tries} Try 3 ways · {project} Project', {
    start: chord('mod+enter'),
    ticket: chord('mod+shift+enter'),
    tries: chord('alt+t'),
    project: `${chord('alt+up')}/${chord('alt+down')}`,
  });
  let pending = $state(0);
  let failure = $state<string | null>(null);
  let closed = false;
  onDestroy(() => (closed = true));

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
  let log = $state<{ icon: string; text: string; open: (() => void) | null; session: SessionId | null }[]>(
    [],
  );

  const hasRepo = $derived((projects.byId(projectId)?.repos.length ?? 0) > 0);
  $effect(() => {
    if (!hasRepo) tries = false;
  });
  const projectName = $derived(projects.byId(projectId)?.name ?? projectId);
  const noTracker = $derived(
    projects.byId(projectId)?.tracker?.views.length
      ? null
      : t('{project} has no tracker. Add one in Settings › Sources.', { project: projectName }),
  );
  const stateOfId = (id: SessionId): RunState | null => {
    const s = sessions.get(id);
    return s ? stateOf(s) : null;
  };
  function cycle(delta: 1 | -1): void {
    const i = rail.findIndex((p) => p.id === projectId);
    projectId = rail[(i + delta + rail.length) % rail.length]?.id ?? projectId;
  }

  // Submits run one after another: a second task typed while the first starts is queued, never dropped.
  let queue: Promise<void> = Promise.resolve();

  function submit(kind: 'claude' | 'ticket'): void {
    const task = text.trim();
    if (kind === 'ticket' && noTracker) {
      failure = noTracker; // the text stays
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
    const ways = kind === 'claude' && tries;
    if (ways) tries = false;
    queue = queue.then(() => (kind === 'ticket' ? file(task, id) : start(task, id, ways)));
  }

  // First line is the title, the rest the body; then ticket-pass runs on the new ticket.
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
      const wf = all.find((w) => w.name === 'ticket-pass') ?? all.find((w) => w.name.endsWith('ticket-pass'));
      if (!wf) {
        failure = t('No ticket-pass workflow in {project}.', { project: name });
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
      } catch (err) {
        // the ticket is filed: giving the text back would file it twice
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

  async function start(task: string, projectId: ProjectId, ways: boolean): Promise<void> {
    const name = projects.byId(projectId)?.name ?? projectId;
    try {
      let sessionId: SessionId | null;
      if ((projects.byId(projectId)?.repos.length ?? 0) > 0) {
        const plan = await workPlan({
          project_id: projectId,
          source: { kind: 'branch', name: '', task, repo: null },
        });
        // The saga activates its new tab; capture must not take focus, so put the tab and pane back.
        const before = currentTab(projectId);
        const pane = focusedPane(projectId);
        const items = ways ? await workAttemptsStart({ plan, n: 3 }) : [await workStart({ plan })];
        for (const i of items) work.upsert(i);
        const failed = items.find((i) => i.state.kind === 'failed');
        if (failed?.state.kind === 'failed') {
          toasts.warn(
            t('{branch}: start failed at {step}', { branch: failed.branch, step: failed.state.step }),
          );
          return;
        }
        if (before && pane && projects.activeId === projectId && ui.view === null) {
          await layout.load(projectId).catch(() => null);
          focusPaneById(projectId, before.id, pane.id);
        }
        sessionId = items[0]?.session_ids[0] ?? null;
      } else {
        // No repo (Home): no worktree to make, Claude starts in the project folder.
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
          text: t('Started Claude in {project}', { project: name }),
          open: id ? () => open(id) : null,
          session: id,
        },
      ];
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

  // The sheet stays open for more: after the Start button or a project pick, typing and ⌘↩ go back to the field.
  const refocus = (): void => document.getElementById('capture-text')?.focus();

  function onkeydown(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation(); // not the Sheet's ⌘↵ (modal.ts:35)
      if (e.repeat) return; // a held chord must not start one worktree per repeat
      submit(e.shiftKey ? 'ticket' : 'claude');
    } else if (e.altKey && e.code === 'KeyT' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (hasRepo) tries = !tries;
    } else if (e.altKey && (e.code === 'ArrowUp' || e.code === 'ArrowDown') && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      cycle(e.code === 'ArrowUp' ? -1 : 1);
    }
  }

  function open(id: SessionId): void {
    onclose();
    const row = homeRows().find((r) => r.session?.id === id || !!r.tries?.some((s) => s.id === id));
    void (row ? dispatch('decision.open', { id: row.id }) : revealSession(id));
  }
</script>

<Sheet title={t('New work')} side="top" width={560} top="20vh" {onclose}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="capture" data-testid="capture" aria-busy={pending > 0} {onkeydown}>
    <TextInput
      multiline
      rows={3}
      id="capture-text"
      autofocus
      placeholder={t('What should get done?')}
      bind:value={text}
    />
    <div class="row">
      <div class="pick">
        <Icon name={ICON_FOR.project} />
        <Select
          id="capture-project"
          label={t('Project')}
          options={rail.map((p) => ({ value: p.id, label: p.name }))}
          bind:value={projectId}
          onchange={refocus}
        />
      </div>
      <Toggle
        label={t('Try 3 ways')}
        bind:checked={tries}
        disabled={!hasRepo}
        title={hasRepo ? undefined : t('Needs a project with a git repository')}
        onchange={refocus}
      />
      <Button
        variant="primary"
        chord="mod+enter"
        data-testid="capture-start"
        onclick={() => {
          submit('claude');
          refocus();
        }}
      >
        {t('Start')}
      </Button>
    </div>
    <p class="starting" data-testid="capture-keys">{keyHint}</p>
    <span class="k-visually-hidden" role="status" data-testid="capture-project-live"
      >{t('Project: {project}', { project: projectName })}</span
    >
    {#if tries}<p class="starting" data-testid="capture-tries-hint">
        {t('Start tries 3 ways once. {ticket} still files one ticket.', { ticket: chord('mod+shift+enter') })}
      </p>{/if}
    {#if failure}
      <p class="fail" role="alert" data-testid="capture-error">{failure}</p>
      {#if failure === noTracker}
        <button type="button" class="k-link" data-testid="capture-sources" onclick={openSources}>
          {t('Open sources')}
        </button>
      {/if}
    {/if}
    {#if pending > 0}
      <p class="starting" data-testid="capture-pending">
        <Spinner size={14} label={t('Starting…')} />{t('Starting…')}
      </p>
    {/if}
    {#if log.length > 0}
      <ul class="log" data-testid="capture-log" aria-live="polite">
        {#each log as entry, i (i)}
          <li data-testid="capture-log-line">
            <Icon name={entry.icon} size={14} />
            {#if entry.open}
              <button type="button" class="k-link" onclick={entry.open}>{entry.text}</button>
            {:else}
              {entry.text}
            {/if}
            {#if entry.session}<StateIcon state={stateOfId(entry.session)} label />{/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</Sheet>

<style>
  .capture,
  .row {
    display: flex;
    gap: var(--k-space-3);
  }

  .row {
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
</style>
