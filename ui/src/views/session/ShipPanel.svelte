<script lang="ts">
  import type { ProjectInfo, WorkItem } from '$lib/gen';
  import { t, tn } from '$lib/i18n/index.svelte';
  import { Button } from '$lib/ui';

  import { pageKeys } from '../../shell/pageKeys';
  import { tip } from '../../shell/labels';
  import { armMerge, disarmMerge, fixChecks, rebase } from '../work/fixloop.svelte';
  import { prOf } from '../work/live';
  import { checkList } from '../work/phase';
  import { mergingWord, shipBlock, shipOf, type ReviewDraft } from './review.svelte';

  interface Props {
    item: WorkItem;
    project: ProjectInfo | null;
    draft: ReviewDraft;
    active: boolean;
  }

  let { item, project, draft, active }: Props = $props();

  let field = $state<HTMLTextAreaElement>();
  const hasDeploy = $derived(project?.deploy_after_merge != null);
  const deployDefault = $derived(project?.deploy_after_merge ?? false);
  let deploy = $derived(deployDefault);
  const ship = $derived(shipOf(item));
  const block = $derived(shipBlock(item, ship));
  const failing = $derived(checkList(prOf(item)?.failed_check_names ?? []));
  const title = $derived(
    item.auto_finish
      ? mergingWord(item)
      : (block ?? (ship === 'checks_running' ? t('Checks running') : t('Review ready'))),
  );
  const approve = $derived(
    ship === 'checks_running' ? t('Approve and merge after CI') : t('Approve and merge'),
  );
  const says = $derived({
    ready_to_merge: t('Approve now and it merges right away.'),
    checks_running: t('Approve now and it merges as soon as CI passes.'),
    checks_failed: failing ? t('Failing: {checks}.', { checks: failing }) : t('A check failed.'),
    conflicts: t('Rebase onto {base}, then approve.', { base: item.base }),
  });

  export function request(): void {
    field?.focus();
  }

  $effect(() => {
    if (!active) return;
    return pageKeys({
      'lane.approve': () => {
        if (!item.auto_finish && !block) void armMerge(item, approve, hasDeploy && deploy);
      },
      ...(item.auto_finish ? { 'page.cancel': () => void disarmMerge(item) } : {}),
    });
  });
</script>

<div class="ship">
  <section
    class="decision"
    class:open={!item.auto_finish && !block}
    data-testid="ship-decision"
    aria-label={title}
  >
    <div class="meta" data-testid="ship-title">{title}</div>
    <p class="say">
      {#each Object.entries(says) as [k, text] (k)}
        <span class:off={item.auto_finish || k !== ship}>{text}</span>
      {/each}
      <span class:off={!item.auto_finish} data-testid="ship-cancels"
        >{t('Sending changes back cancels the merge.')}</span
      >
    </p>
    {#if item.auto_finish}
      <Button
        data-testid="ship-merge-cancel"
        title={tip(t('Cancel the merge'), 'page.undo')}
        onclick={() => void disarmMerge(item)}>{t('Cancel the merge')}</Button
      >
    {:else if ship === 'checks_failed'}
      <Button variant="primary" data-testid="ship-fix" onclick={() => void fixChecks(item)}
        >{t('Send failures to Claude')}</Button
      >
    {:else if ship === 'conflicts'}
      <Button variant="primary" data-testid="ship-rebase" onclick={() => void rebase(item, 'base')}
        >{t('Rebase')}</Button
      >
    {:else}
      <Button
        variant="primary"
        data-testid="ship-approve"
        title={tip(approve, 'lane.approve')}
        onclick={() => void armMerge(item, approve, hasDeploy && deploy)}>{approve}</Button
      >
    {/if}
    {#if hasDeploy}
      <label class="deploy">
        <input
          type="checkbox"
          data-testid="ship-deploy"
          aria-label={t('Then deploy to production')}
          checked={item.auto_finish ? item.deploy_after_merge : deploy}
          onchange={(e) => (deploy = e.currentTarget.checked)}
          disabled={item.auto_finish}
        />
        <span class="full">{t('Then deploy to production')}</span>
        <span class="short" aria-hidden="true">{t('Then deploy')}</span>
      </label>
    {/if}
  </section>

  <label class="request">
    <span class="label">{t('Request changes')}</span>
    <textarea
      data-testid="ship-request"
      aria-label={t('Request changes')}
      rows="3"
      bind:this={field}
      bind:value={draft.text}
      placeholder={t('What should change? It goes back to Claude on the same branch.')}
      onkeydown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void draft.send();
        }
      }}></textarea>
  </label>
  {#if draft.comments.length}
    <p class="count">
      {tn('{n} line comment goes with it', '{n} line comments go with it', draft.comments.length)}
    </p>
  {/if}
  <Button
    data-testid="ship-send"
    disabled={!draft.text.trim() && !draft.comments.length}
    onclick={() => void draft.send()}>{t('Send back to Claude')}</Button
  >
</div>

<style>
  .ship {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 14px;
    padding: var(--k-s4) var(--k-s5);
  }

  .decision {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    gap: var(--k-s3);
    padding: var(--k-s3) var(--k-s4);
    border-left: 2px solid transparent;
  }

  .decision.open {
    background: var(--signal-wash);
    border-left-color: var(--signal);
  }

  .decision :global(.k-button) {
    height: 44px;
  }

  .meta {
    overflow: hidden;
    font: var(--type-meta);
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .open .meta {
    color: var(--signal-text);
  }

  .say {
    display: grid;
  }

  .say > span {
    grid-area: 1 / 1;
  }

  .off {
    visibility: hidden;
  }

  p {
    margin: 0;
    font: var(--type-body);
    color: var(--ink-2);
  }

  .deploy {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    font: var(--type-body);
    color: var(--ink-1);
  }

  .short {
    display: none;
  }

  .request {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    gap: var(--k-s2);
  }

  .label {
    font: var(--type-label);
    color: var(--ink-3);
  }

  textarea {
    padding: var(--k-s2);
    font: var(--type-body);
    color: var(--ink-1);
    background: var(--surface-1);
    border: 1px solid var(--rule-control);
    border-radius: 6px;
    resize: vertical;
  }

  .count {
    font: var(--type-meta);
  }

  :global(:where(.shell[data-fit])) .ship {
    flex-direction: row;
    align-items: center;
    gap: var(--k-s3);
    box-sizing: border-box;
    height: 100%;
    padding: 0 var(--k-s5);
  }

  :global(:where(.shell[data-fit])) .decision {
    flex: 0 1 auto;
    flex-direction: row;
    align-items: center;
    align-self: stretch;
    min-width: 0;
    padding: 0 var(--k-s3);
  }

  :global(:where(.shell[data-fit])) .meta,
  :global(:where(.shell[data-fit])) .decision p,
  :global(:where(.shell[data-fit])) .count {
    display: none;
  }

  :global(:where(.shell[data-fit])) .decision :global(.k-button) {
    height: var(--k-h-control);
  }

  :global(:where(.shell[data-fit])) .decision :global(.k-button) {
    min-width: 0;
  }

  :global(:where(.shell[data-fit])) .decision :global(.k-button .label) {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :global(:where(.shell[data-fit])) .deploy {
    white-space: nowrap;
  }

  :global(:where(.shell[data-fit])) .deploy .full {
    display: none;
  }

  :global(:where(.shell[data-fit])) .deploy .short {
    display: inline;
  }

  :global(:where(.shell[data-fit])) .request {
    flex: 1;
    flex-direction: row;
    align-items: center;
    min-width: 0;
  }

  :global(:where(.shell[data-fit])) .label {
    display: none;
  }

  :global(:where(.shell[data-fit])) textarea {
    flex: 1 1 120px;
    min-width: 16ch;
    height: var(--k-h-control);
    resize: none;
    white-space: pre;
    text-overflow: ellipsis;
  }

  :global(:where(.shell[data-fit])) .ship > :global([data-testid='ship-send']:disabled) {
    display: none;
  }
</style>
