<script lang="ts">
  import type { ProjectInfo, WorkItem } from '$lib/gen';
  import { t, tn } from '$lib/i18n/index.svelte';
  import { workArmMerge } from '$lib/ipc/commands';
  import { settings, toasts, work } from '$lib/stores';
  import { Button } from '$lib/ui';

  import { pageKeys } from '../../shell/pageKeys';
  import { tip } from '../../shell/labels';
  import { disarm, mergingWord, type ReviewDraft } from './review.svelte';

  interface Props {
    item: WorkItem;
    project: ProjectInfo | null;
    draft: ReviewDraft;
    active: boolean;
  }

  let { item, project, draft, active }: Props = $props();

  let field = $state<HTMLTextAreaElement>();
  const hasDeploy = $derived(project?.deploy_after_merge != null);
  let deploy = $derived(project?.deploy_after_merge ?? false);

  export function request(): void {
    field?.focus();
  }

  async function approve(): Promise<void> {
    const method = settings.value(item.project_id)?.work.pr.merge_method ?? 'squash';
    try {
      work.upsert(await workArmMerge({ id: item.id, method, deploy: hasDeploy && deploy }));
    } catch (err) {
      toasts.error(err, t('Approve and merge after CI'));
      return;
    }
    toasts.undoable(
      t('{name}: merges when ready, then finishes', { name: item.ticket?.key ?? item.branch }),
      () => void disarm(item),
      undefined,
      t('Cancel'),
    );
  }

  $effect(() => {
    if (!active) return;
    return pageKeys({
      'lane.approve': () => {
        if (!item.auto_finish) void approve();
      },
      ...(item.auto_finish ? { 'page.cancel': () => void disarm(item) } : {}),
    });
  });
</script>

<div class="ship">
  <section class="decision" data-testid="ship-decision" aria-label={t('Review ready')}>
    <div class="meta">{t('Review ready')}</div>
    <p>
      {item.auto_finish ? mergingWord(item) : t('Approve now and it merges as soon as CI passes.')}
    </p>
    <Button
      variant="primary"
      data-testid="ship-approve"
      title={tip(t('Approve and merge after CI'), 'lane.approve')}
      disabled={item.auto_finish}
      onclick={() => void approve()}>{t('Approve and merge after CI')}</Button
    >
    {#if hasDeploy}
      <label class="deploy">
        <input type="checkbox" data-testid="ship-deploy" bind:checked={deploy} disabled={item.auto_finish} />
        {t('Then deploy to production')}
      </label>
    {/if}
  </section>

  <label class="request">
    <span class="label">{t('Request changes')}</span>
    <textarea
      data-testid="ship-request"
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
  }

  .decision :global(.k-button) {
    height: 44px;
  }

  .meta {
    font: var(--type-meta);
    font-weight: 600;
    color: var(--signal-text);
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
    border: 1px solid var(--rule-2);
    border-radius: 6px;
    resize: vertical;
  }

  .count {
    font: var(--type-meta);
  }
</style>
