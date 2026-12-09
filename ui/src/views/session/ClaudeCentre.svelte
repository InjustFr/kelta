<script lang="ts">
  import type { SessionInfo } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import ClaudeAnswer from '$lib/ui/ClaudeAnswer.svelte';

  interface Props {
    session: SessionInfo;
    turn: boolean;
    working: boolean;
    focus: boolean;
    onleave: () => void;
  }
  let { session, turn, working, focus, onleave }: Props = $props();

  let box = $state<HTMLElement>();
  $effect(() => {
    if (focus) box?.querySelector<HTMLInputElement>('[data-testid="claude-reply"]')?.focus();
  });
</script>

<div class="claude" data-testid="session-claude" bind:this={box}>
  {#if working && session.claude?.activity}
    <p class="activity" data-testid="session-activity">{session.claude.activity}</p>
  {/if}
  {#if session.claude?.preview}
    <h2 class="label">{t("Claude's last message")}</h2>
    <p class="said" data-testid="session-said">{session.claude.preview}</p>
  {/if}
  <ClaudeAnswer
    {session}
    numbered={false}
    placeholder={turn ? undefined : t('Write to Claude while it works')}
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
    margin: 0;
    font: var(--type-body);
    color: var(--ink-2);
    white-space: pre-line;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
  }
</style>
