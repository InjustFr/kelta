<script lang="ts">
  // Claude's task list with a state mark per task: the Story panel and the Overview detail (#580) share it,
  // so a new ClaudeTaskState changes its icon and label in one place.
  import { t } from '$lib/i18n/index.svelte';
  import type { ClaudeTask, ClaudeTaskState } from '$lib/gen';
  import { Icon } from '$lib/ui';

  let { tasks, testid }: { tasks: ClaudeTask[]; testid: string } = $props();

  const MARK: Record<ClaudeTaskState, { icon: string; label: () => string }> = {
    completed: { icon: 'circle-check', label: () => t('Completed') },
    in_progress: { icon: 'circle-dot', label: () => t('In progress') },
    pending: { icon: 'circle', label: () => t('Pending') },
  };
</script>

<ul class="tasks" aria-label={t('Tasks')} data-testid={testid}>
  {#each tasks as k, i (k.id ?? i)}
    <li class={k.state} aria-current={k.state === 'in_progress' ? 'step' : undefined}>
      <Icon name={MARK[k.state].icon} size={14} label={MARK[k.state].label()} />
      <span>{k.title}</span>
    </li>
  {/each}
</ul>

<style>
  .tasks {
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
</style>
