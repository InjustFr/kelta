<script module lang="ts">
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once on mount, never rendered
  const left = new Map<string, number>();
</script>

<script lang="ts">
  import { untrack } from 'svelte';

  import type { SessionInfo } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import { sessions } from '$lib/stores';
  import { RECENT_MAX } from '$lib/stores/reducers';
  import { Button } from '$lib/ui';
  import ClaudeAnswer from '$lib/ui/ClaudeAnswer.svelte';
  import { ageAgo } from '$lib/ui/format';

  interface Props {
    session: SessionInfo;
    message: string | null;
    working: boolean;
    focus: boolean;
    onleave: () => void;
    onsent?: () => void;
    reply?: boolean;
    draft?: string;
  }
  let {
    session,
    message,
    working,
    focus,
    onleave,
    onsent,
    reply = true,
    draft = $bindable(''),
  }: Props = $props();

  const AWAY_MS = 120_000;
  const DWELL_MS = 3000;
  const id = untrack(() => session.id);
  const was = left.get(id);
  let fresh = $state(was !== undefined && Date.now() - was > AWAY_MS ? was : null);
  $effect(() => () => left.set(id, Date.now()));
  $effect(() => {
    if (fresh === null) return;
    const timer = setTimeout(() => (fresh = null), DWELL_MS);
    return () => clearTimeout(timer);
  });

  const recent = $derived(sessions.recent[session.id] ?? []);
  const live = $derived(
    working ? recent.find((r) => !r.done && r.text === session.claude?.activity) : undefined,
  );
  const shown = $derived(recent.filter((r) => r !== live).slice(0, RECENT_MAX));
  let now = $state(Date.now());
  $effect(() => {
    const newest = recent[0]?.at;
    if (newest === undefined) return;
    const timer = setTimeout(() => (now = Date.now()), now - newest < 60_000 ? 1000 : 60_000);
    return () => clearTimeout(timer);
  });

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
  {#snippet activityLine()}
    {#if working && session.claude?.activity}
      <p class="activity" data-testid="session-activity-line">
        <span data-testid="session-activity">{session.claude.activity}</span>{#if live}<span class="age k-num"
            >, {ageAgo(live.at, now)}</span
          >{#if fresh !== null && live.at > fresh}
            <span class="new" data-testid="session-recent-new">{t('new')}</span>{/if}{/if}
      </p>
    {:else if !reply}
      <p class="idle" data-testid="session-activity-line">{t('No tool running right now.')}</p>
    {/if}
  {/snippet}
  {#snippet recentList(title: string)}
    {#if shown.length}
      <h2 class="label">{title}</h2>
      <ol class="recent" aria-label={title} data-testid="session-recent">
        {#each shown as r (r)}
          <li>
            <span class="what">{r.done ? t('Done: {task}', { task: r.text }) : r.text}</span>
            {#if fresh !== null && r.at > fresh}<span class="new" data-testid="session-recent-new"
                >{t('new')}</span
              >{/if}
            <span class="age k-num">{ageAgo(r.at, now)}</span>
          </li>
        {/each}
      </ol>
    {:else if !reply}
      <h2 class="label">{title}</h2>
      <p class="idle" data-testid="session-recent">
        {t('Nothing yet. Steps show here as Claude reads, edits and runs commands.')}
      </p>
    {/if}
  {/snippet}
  {#snippet saidBlock(title: string)}
    {#if message}
      <h2 class="label">{title}</h2>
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
  {/snippet}
  {#if reply}
    {@render activityLine()}
    {@render recentList(t('Recent steps'))}
    {@render saidBlock(t("Claude's last message"))}
    <ClaudeAnswer
      {session}
      numbered={false}
      placeholder={working ? t('Write to Claude while it works') : undefined}
      {onleave}
      {onsent}
      bind:draft
    />
  {:else}
    <h2 class="label strong">{t('What Claude is doing')}</h2>
    {@render activityLine()}
    {@render saidBlock(t("Claude's last message"))}
    {@render recentList(t('Activity, newest first'))}
  {/if}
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
    display: flex;
    min-width: 0;
    font: var(--type-body);
    font-weight: 600;
    color: var(--ink-1);
    white-space: nowrap;
  }

  .activity > span:first-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .age {
    flex: none;
    font-weight: 400;
    color: var(--ink-3);
  }

  .recent {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--k-s1);
    font: var(--type-meta);
    color: var(--ink-2);
  }

  .recent li {
    display: flex;
    gap: var(--k-s2);
    min-width: 0;
  }

  .recent .what {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .recent .age {
    margin-left: auto;
  }

  .activity .new {
    margin-left: var(--k-s2);
  }

  .new {
    flex: none;
    font-weight: 600;
    color: var(--ink-1);
  }

  .label {
    margin: 0;
    font: var(--type-meta);
    color: var(--ink-3);
  }

  .label.strong {
    font: var(--type-label);
    color: var(--ink-2);
  }

  .idle {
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
