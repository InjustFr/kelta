<script lang="ts">
  // The Info drawer (#582, DIRECTION §5.2): 320px on the right of a session tab, open state per tab. A Claude
  // session's tasks, files, runs, worktree, model and spend; with `app.tracker_views`, also the stage track
  // and the ticket's Ticket, Changes and Pull request sections.
  import { t, tn } from '$lib/i18n/index.svelte';

  import type { ClaudeTaskState, Tab } from '$lib/gen';
  import { sessions, settings } from '$lib/stores';
  import { Icon } from '$lib/ui';
  import { ICON_FOR } from '$lib/ui/icons';

  import { liveSessionsOfTab, workItemOfTab } from '../../shell/nav';
  import { ctxHot, itemCost, latestWindow, usd } from '../../shell/usage';
  import Stage from './info/Stage.svelte';
  import WorkflowRuns from './info/WorkflowRuns.svelte';
  import { phaseNow, prOf } from './live';
  import { CLAUDE, PR, TICKET, workStage } from './stage';
  import Changes from './story/Changes.svelte';
  import PullRequest from './story/PullRequest.svelte';
  import Section from './story/Section.svelte';
  import Ticket from './story/Ticket.svelte';

  let { projectId, tab }: { projectId: string; tab: Tab } = $props();

  const MARK: Record<ClaudeTaskState, { icon: string; label: () => string }> = {
    completed: { icon: 'circle-check', label: () => t('Completed') },
    in_progress: { icon: 'circle-dot', label: () => t('In progress') },
    pending: { icon: 'circle', label: () => t('Pending') },
  };

  const claude = $derived(liveSessionsOfTab(tab).find((s) => s.kind.type === 'claude') ?? null);
  const item = $derived(workItemOfTab(tab));
  const meta = $derived(claude?.claude ?? null);
  const tasks = $derived(meta?.tasks ?? []);
  const done = $derived(tasks.filter((k) => k.state === 'completed').length);
  const files = $derived(meta?.files_touched ?? []);
  const root = $derived(item?.worktree ?? claude?.cwd ?? '');
  const usage = $derived(meta?.usage ?? null);
  const spent = $derived(item ? itemCost(item, sessions.all) : (usage?.cost_usd ?? 0));
  const budget = $derived(settings.value(projectId)?.claude.budget_usd);
  const week = $derived(latestWindow(sessions.all, 'seven_day'));
  const at = $derived(item ? workStage(item, phaseNow(item), prOf(item), false, false).at : CLAUDE);
</script>

<aside class="info" aria-label={t('Info')} data-testid="info-drawer">
  {#if settings.trackerViews && item}<Stage workItemId={item.id} />{/if}
  {#if tasks.length}
    <Section
      title={t('Tasks')}
      icon={ICON_FOR.tasks}
      testid="info-tasks"
      open
      summary={tn('{done} of {n} task', '{done} of {n} tasks', tasks.length, { done })}
    >
      <ul class="tasks">
        {#each tasks as k, i (k.id ?? i)}
          <li class={k.state} aria-current={k.state === 'in_progress' ? 'step' : undefined}>
            <Icon name={MARK[k.state].icon} size={14} label={MARK[k.state].label()} />
            <span>{k.title}</span>
          </li>
        {/each}
      </ul>
    </Section>
  {/if}
  {#if files.length}
    <Section
      title={t('Files touched')}
      icon={ICON_FOR.files}
      testid="info-files"
      open
      summary={tn('{n} file', '{n} files', files.length)}
    >
      <ul class="files">
        {#each files as f (f)}
          <li title={f}>{f.replace(`${root}/`, '')}</li>
        {/each}
      </ul>
    </Section>
  {/if}
  {#if claude}
    <Section title={t('Workflow runs')} icon={ICON_FOR.workflow} testid="info-runs" open summary="">
      <WorkflowRuns sessionId={claude.id} />
    </Section>
  {/if}
  {#if item}
    <Section
      title={t('Worktree and branch')}
      icon={ICON_FOR.branch}
      testid="info-worktree"
      summary={item.branch}
    >
      <code class="path">{item.worktree}</code>
    </Section>
  {:else}
    <Section
      title={t('Worktree and branch')}
      icon={ICON_FOR.branch}
      testid="info-worktree"
      summary={claude?.cwd ?? ''}
    />
  {/if}
  {#if meta?.model}
    <Section title={t('Model')} icon={ICON_FOR.claude} testid="info-model" summary={meta.model} />
  {/if}
  {#if claude || item}
    <Section
      title={t('Spend')}
      icon={ICON_FOR.spend}
      testid="info-spend"
      open
      summary={usd(spent) + (budget != null ? ` / ${usd(budget)}` : '')}
    >
      <dl class="spend">
        {#if usage}<div>
            <dt>{t('Spent by this session')}</dt>
            <dd>{usd(usage.cost_usd)}</dd>
          </div>{/if}
        {#if usage?.context_pct != null}
          <div>
            <dt>{t('Context')}</dt>
            <dd class:hot={ctxHot(usage)}>{Math.round(usage.context_pct)}%</dd>
          </div>
        {/if}
        {#if week}<div>
            <dt>{t('7d')}</dt>
            <dd>{Math.round(week.used_percentage)}%</dd>
          </div>{/if}
      </dl>
    </Section>
  {/if}
  {#if settings.trackerViews && item}
    <Ticket {item} open={at === TICKET} />
    <Changes {item} open={item.review_due} />
    <PullRequest {item} open={at >= PR} />
  {/if}
</aside>

<style>
  .info {
    flex: none;
    width: 320px;
    min-height: 0;
    overflow: auto;
    box-sizing: border-box;
    border-left: 1px solid var(--k-border);
    background: var(--k-raised);
    color: var(--k-fg);
    font-size: var(--k-font-size-sm);
    animation: k-drawer-in var(--k-dur-panel) var(--k-ease);
  }

  .tasks,
  .files {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .tasks li {
    display: flex;
    align-items: baseline;
    gap: var(--k-space-2);
    color: var(--k-fg-muted);
  }

  .tasks li.in_progress {
    color: var(--k-fg);
    font-weight: 600;
  }

  .tasks li.completed {
    text-decoration: line-through;
  }

  .files li,
  .path {
    overflow: hidden;
    color: var(--k-fg-muted);
    font-family: var(--k-font-mono);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .path {
    display: block;
  }

  .spend {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-1);
    margin: 0;
  }

  .spend div {
    display: flex;
    justify-content: space-between;
    gap: var(--k-space-3);
    color: var(--k-fg-muted);
  }

  .spend dd {
    margin: 0;
  }

  .hot {
    color: var(--k-state-needs);
  }
</style>
