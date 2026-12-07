<script lang="ts">
  // Pane `claude_runs` (#272, #392): kept for saved layouts; nothing opens it since the Info drawer (#582).
  import { t } from '$lib/i18n/index.svelte';
  import type { PaneProps } from '$app/registry';
  import { sessions } from '$lib/stores';

  import WorkflowRuns from '../work/info/WorkflowRuns.svelte';

  let { content }: PaneProps<'claude_runs'> = $props();
</script>

<div class="body">
  <h2>{t('Workflows')} · {sessions.byId[content.session_id]?.name ?? t('session')}</h2>
  <WorkflowRuns sessionId={content.session_id} />
</div>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-4);
    height: 100%;
    padding: var(--k-space-4);
    overflow: auto;
    box-sizing: border-box;
  }

  h2 {
    margin: 0;
    font-size: var(--k-font-size-lg);
  }
</style>
