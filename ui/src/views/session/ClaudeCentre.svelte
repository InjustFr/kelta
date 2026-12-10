<script lang="ts">
  import type { SessionInfo } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import { Button } from '$lib/ui';
  import ClaudeAnswer from '$lib/ui/ClaudeAnswer.svelte';

  interface Props {
    session: SessionInfo;
    message: string | null;
    working: boolean;
    focus: boolean;
    onleave: () => void;
  }
  let { session, message, working, focus, onleave }: Props = $props();

  let said = $state<HTMLElement>();
  let text = $state<HTMLElement>();
  let expanded = $state(false);
  let width = $state(0);
  let overflows = $state(false);
  $effect(() => {
    void message;
    void width;
    if (said && text && !expanded) overflows = text.offsetHeight > said.clientHeight + 1;
  });

  const HEARD_EVERY_MS = 10_000;
  let heard = $state('');
  let heardAt = 0;
  $effect(() => {
    const a = working ? session.claude?.activity : null;
    const now = Date.now();
    if (a && now - heardAt >= HEARD_EVERY_MS) [heard, heardAt] = [a, now];
  });

  let box = $state<HTMLElement>();
  $effect(() => {
    if (focus) box?.querySelector<HTMLInputElement>('[data-testid="claude-reply"]')?.focus();
  });
</script>

<div class="claude" data-testid="session-claude" bind:this={box}>
  <span class="k-visually-hidden" aria-live="polite" data-testid="session-activity-heard">{heard}</span>
  {#if working && session.claude?.activity}
    <p class="activity" data-testid="session-activity">{session.claude.activity}</p>
  {/if}
  {#if message}
    <h2 class="label">{t("Claude's last message")}</h2>
    <div
      class="said"
      class:clamped={!expanded}
      bind:this={said}
      bind:clientWidth={width}
      data-testid="session-said"
    >
      <p bind:this={text}>{message}</p>
    </div>
    {#if overflows || expanded}
      <div>
        <Button
          size="sm"
          variant="ghost"
          data-testid="session-said-more"
          onclick={() => (expanded = !expanded)}
          >{expanded ? t('Show less') : t('Show the full message')}</Button
        >
      </div>
    {/if}
  {/if}
  <ClaudeAnswer
    {session}
    numbered={false}
    placeholder={working ? t('Write to Claude while it works') : undefined}
    {onleave}
  />
</div>

<style>
  .claude {
    display: flex;
    flex-direction: column;
    gap: var(--k-s3);
    max-width: 720px;
  }

  .activity {
    margin: 0;
    font: var(--type-body);
    font-weight: 600;
    color: var(--ink-1);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .label {
    margin: 0;
    font: var(--type-meta);
    color: var(--ink-3);
  }

  .said {
    font: var(--type-body);
    color: var(--ink-2);
  }

  .said p {
    margin: 0;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }

  .said.clamped {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    max-height: 8lh;
    overflow: hidden;
  }

  .said.clamped p {
    flex: none;
  }
</style>
