<script lang="ts">
  // Quick capture (DIRECTION §5.4, #578): a floating panel that starts Claude in any project and stays open.
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectId, SessionId } from '$lib/gen';
  import { sessionSpawnTemplate, workPlan, workStart } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { projects, sessions, toasts, work } from '$lib/stores';
  import { Icon, ICON_FOR, Select, Sheet, Tabs, TextInput } from '$lib/ui';

  import { railProjects, revealSession } from '../../shell/nav';

  let { onclose }: { onclose: () => void } = $props();

  const rail = railProjects();
  let projectId = $state<ProjectId>(
    rail.find((p) => p.id === projects.activeId)?.id ?? rail[0]?.id ?? 'home',
  );
  // shortcut: no per-project worktree setting exists yet, so Project folder is the default; read it here once Settings › Projects has one.
  let where = $state<'folder' | 'worktree'>('folder');
  let text = $state('');
  let busy = $state(false);
  let failure = $state<string | null>(null);
  let log = $state<{ text: string; sessionId: SessionId | null }[]>([]);

  const repos = $derived(projects.byId(projectId)?.repos ?? []);
  $effect(() => {
    if (repos.length === 0) where = 'folder';
  });

  async function submit(): Promise<void> {
    const task = text.trim();
    if (task === '' || busy) return;
    busy = true;
    failure = null;
    const name = projects.byId(projectId)?.name ?? projectId;
    try {
      let sessionId: SessionId | null;
      if (where === 'worktree' && repos.length > 0) {
        const plan = await workPlan({
          project_id: projectId,
          source: { kind: 'branch', name: '', task, repo: null },
        });
        const item = await workStart({ plan });
        work.upsert(item);
        if (item.state.kind === 'failed') {
          toasts.warn(t('{branch}: start failed at {step}', { branch: item.branch, step: item.state.step }));
          return;
        }
        // shortcut: the work_start saga focuses its new tab inside its project, so New worktree in the project on screen switches to that tab; pass a background flag through WorkPlan if that matters.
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
      log = [...log, { text: t('Started Claude in {project}', { project: name }), sessionId }];
      text = '';
    } catch (err) {
      failure = toIpcError('work_start', err).message;
    } finally {
      busy = false;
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

  function open(id: SessionId): void {
    onclose();
    void revealSession(id);
  }
</script>

<Sheet title={t('New')} side="top" width={560} top="20vh" {onclose}>
  <div class="capture" data-testid="capture">
    <Tabs
      label={t('What to start')}
      items={[{ id: 'claude', label: t('Claude session'), icon: ICON_FOR.claude }]}
      value="claude"
    />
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
    </div>
    <TextInput
      multiline
      rows={3}
      id="capture-text"
      autofocus
      placeholder={t('What should Claude do?')}
      bind:value={text}
      {onkeydown}
    />
    {#if failure}<p class="fail" role="alert" data-testid="capture-error">{failure}</p>{/if}
    {#if log.length > 0}
      <ul class="log" data-testid="capture-log" aria-live="polite">
        {#each log as entry, i (i)}
          {@const id = entry.sessionId}
          <li data-testid="capture-log-line">
            <Icon name={ICON_FOR.claude} size={14} />
            {#if id}
              <button type="button" class="k-link" onclick={() => open(id)}>{entry.text}</button>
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
