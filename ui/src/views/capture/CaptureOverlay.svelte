<script lang="ts">
  // Quick capture (DIRECTION §5.4, #578): a floating panel that starts Claude in any project and stays open.
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectId, SessionId, Ticket, WorkflowInfo } from '$lib/gen';
  import {
    openExternal,
    sessionSpawnTemplate,
    trackerCreate,
    workPlan,
    workStart,
    workflowRun,
    workflowsIn,
  } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { layout, projects, sessions, settings, toasts, ui, work } from '$lib/stores';
  import { Icon, ICON_FOR, Select, Sheet, Spinner, Tabs, TextInput } from '$lib/ui';

  import {
    activateProject,
    currentTab,
    focusedPane,
    focusPaneById,
    railProjects,
    revealSession,
  } from '../../shell/nav';
  import { openContent } from '../work/nav';

  let { onclose }: { onclose: () => void } = $props();

  const rail = railProjects();
  const want = ui.captureProject ?? projects.activeId;
  let projectId = $state<ProjectId>(rail.find((p) => p.id === want)?.id ?? rail[0]?.id ?? 'home');
  // shortcut: no per-project worktree setting exists yet, so Project folder is the default; read it here once Settings › Projects has one.
  let where = $state<'folder' | 'worktree'>('folder');
  let text = $state('');
  let pending = $state(0);
  let failure = $state<string | null>(null);
  let log = $state<{ icon: string; text: string; open: (() => void) | null }[]>([]);

  // The last mode is remembered, like the template in NewSessionSheet.
  const MODE_KEY = 'kelta.capture.mode.v1';
  type Mode = 'claude' | 'ticket';
  function readMode(): Mode {
    try {
      return localStorage.getItem(MODE_KEY) === 'ticket' ? 'ticket' : 'claude';
    } catch {
      return 'claude';
    }
  }
  let mode = $state<Mode>(readMode());
  function setMode(m: Mode): void {
    mode = m;
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* storage unavailable: Claude stays the default */
    }
  }

  let then = $state('');
  let workflows = $state<WorkflowInfo[]>([]);

  const repos = $derived(projects.byId(projectId)?.repos ?? []);
  const projectName = $derived(projects.byId(projectId)?.name ?? projectId);
  const noTracker = $derived(
    projects.byId(projectId)?.tracker?.views.length
      ? null
      : t('{project} has no tracker. Add one in Settings › Projects.', { project: projectName }),
  );
  $effect(() => {
    if (repos.length === 0) where = 'folder';
  });
  $effect(() => {
    // another project has other workflows: drop the old list (and with it the chosen one) at once
    workflows = [];
    if (mode !== 'ticket' || noTracker) return;
    const id = projectId;
    workflowsIn({ project_id: id }).then(
      (l) => {
        if (projectId === id) workflows = l;
      },
      () => {
        if (projectId === id) workflows = [];
      },
    );
  });
  $effect(() => {
    if (then && !workflows.some((w) => w.name === then)) then = '';
  });

  // Submits run one after another: a second task typed while the first starts is queued, never dropped.
  let queue: Promise<void> = Promise.resolve();

  function submit(): void {
    const task = text.trim();
    if (task === '' || (mode === 'ticket' && noTracker)) return;
    text = '';
    failure = null;
    pending += 1;
    const target = { projectId, where };
    if (mode === 'ticket') {
      const wf = workflows.find((w) => w.name === then) ?? null;
      queue = queue.then(() => file(task, target.projectId, wf));
    } else {
      queue = queue.then(() => start(task, target.projectId, target.where));
    }
  }

  // First line is the title, the rest the body; then, when chosen, the workflow runs on the new ticket.
  async function file(task: string, projectId: ProjectId, wf: WorkflowInfo | null): Promise<void> {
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
        failure =
          t('Could not file the ticket: {reason}', { reason: e.message }) +
          (e.code === 'needs_auth' || e.code === 'permission_denied'
            ? ' ' + t('Check the account in Settings › Integrations.')
            : '');
        toasts.error(err, t('Could not file the ticket in {project}: {task}', { project: name, task }));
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
        },
      ];
      if (!wf) return;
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
          },
        ];
      } catch (err) {
        // the ticket is filed: giving the text back would file it twice
        failure = t('Could not start {workflow} on {key}: {reason}', {
          workflow: wf.label,
          key,
          reason: toIpcError('workflow_run', err).message,
        });
        toasts.error(err, failure);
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

  async function start(task: string, projectId: ProjectId, where: 'folder' | 'worktree'): Promise<void> {
    const name = projects.byId(projectId)?.name ?? projectId;
    try {
      let sessionId: SessionId | null;
      if (where === 'worktree' && (projects.byId(projectId)?.repos.length ?? 0) > 0) {
        const plan = await workPlan({
          project_id: projectId,
          source: { kind: 'branch', name: '', task, repo: null },
        });
        // The saga activates its new tab; capture must not take focus, so put the tab and pane back.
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
          text: t('Started Claude in {project}', { project: name }),
          open: id ? () => open(id) : null,
        },
      ];
    } catch (err) {
      failure = toIpcError('work_start', err).message;
      // The overlay may be gone (Esc) or hold newer tasks: the toast names the task, and the text is appended, never lost.
      toasts.error(err, t('Could not start Claude in {project}: {task}', { project: name, task }));
      text = text ? `${text}\n${task}` : task;
    } finally {
      pending -= 1;
    }
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void submit();
    } else if (e.key === '@' && text === '') {
      // only on an empty field: Claude prompts use @file mentions
      e.preventDefault();
      document.getElementById('capture-project')?.focus();
    }
  }

  function modeKeys(e: KeyboardEvent): void {
    // Physical keys (like the keymap): the AZERTY digit row types `&` and `é`.
    const digit = /^(?:Digit|Numpad)([12])$/.exec(e.code)?.[1];
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && digit) {
      e.preventDefault();
      if (digit === '2' && noTracker) return;
      setMode(digit === '1' ? 'claude' : 'ticket');
    }
  }

  function open(id: SessionId): void {
    onclose();
    void revealSession(id);
  }
</script>

<svelte:window onkeydown={modeKeys} />

<Sheet title={t('New')} side="top" width={560} top="20vh" {onclose}>
  <div class="capture" data-testid="capture" aria-busy={pending > 0}>
    <Tabs
      label={t('What to start')}
      items={[
        { id: 'claude', label: t('Claude session'), icon: ICON_FOR.claude },
        {
          id: 'ticket',
          label: t('Ticket'),
          icon: ICON_FOR.ticket,
          disabled: noTracker !== null,
          title: noTracker ?? undefined,
        },
      ]}
      value={mode}
      onchange={setMode}
    />
    {#if mode === 'ticket' && noTracker}<p class="reason" data-testid="capture-no-tracker">
        {noTracker}
      </p>{/if}
    <div class="row">
      <div class="pick">
        <Icon name={ICON_FOR.project} />
        <Select
          id="capture-project"
          label={t('Project')}
          options={rail.map((p) => ({ value: p.id, label: p.name }))}
          bind:value={projectId}
        />
      </div>
      {#if mode === 'claude'}
        <div class="pick">
          <Icon name={ICON_FOR.branch} />
          <Select
            id="capture-where"
            label={t('Where')}
            options={[
              { value: 'folder', label: t('Project folder') },
              { value: 'worktree', label: t('New worktree'), disabled: repos.length === 0 },
            ]}
            bind:value={where}
          />
        </div>
      {:else}
        <div class="pick">
          <Icon name={ICON_FOR.workflow} />
          <Select
            id="capture-then"
            label={t('Then')}
            options={[
              { value: '', label: t('Nothing') },
              ...workflows.map((w) => ({ value: w.name, label: t('Run {workflow}', { workflow: w.label }) })),
            ]}
            bind:value={then}
            disabled={noTracker !== null}
          />
        </div>
      {/if}
    </div>
    <TextInput
      multiline
      rows={3}
      id="capture-text"
      autofocus
      placeholder={mode === 'ticket'
        ? t('Title, then details on the next lines')
        : t('What should Claude do?')}
      bind:value={text}
      {onkeydown}
    />
    {#if failure}<p class="fail" role="alert" data-testid="capture-error">{failure}</p>{/if}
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

  .capture {
    flex-direction: column;
  }

  .pick {
    display: flex;
    flex: 1;
    align-items: flex-end;
    gap: var(--k-space-2);
  }

  .pick {
    min-width: 0;
  }

  .pick :global(select) {
    width: 100%;
    min-width: 0;
    text-overflow: ellipsis;
  }

  .reason {
    margin: 0;
    color: var(--k-fg-subtle);
    font-size: var(--k-font-size-xs);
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
    margin-bottom: var(--k-space-2);
    color: var(--k-fg-subtle);
  }

  .pick :global(.k-select) {
    flex: 1;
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
