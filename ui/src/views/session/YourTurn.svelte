<script lang="ts">
  import type { SessionInfo } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import { Button } from '$lib/ui';

  import ClaudeCentre from './ClaudeCentre.svelte';
  import { draftOf, setDraft } from './plainSteer.svelte';

  interface Props {
    session: SessionInfo;
    heading: string;
    held: string | null;
    said: string | null;
    focus: boolean;
    paused: boolean;
    asks: boolean;
    changes: string | null;
    next: string | null;
    onleave: () => void;
    onsent: () => void;
    onresume: () => void;
    onship?: () => void;
    onnext: () => void;
    onfull?: () => void;
  }
  let {
    session,
    heading,
    held,
    said,
    focus,
    paused,
    asks,
    changes,
    next,
    onleave,
    onsent,
    onresume,
    onship,
    onnext,
    onfull,
  }: Props = $props();
</script>

<section class="turn" aria-labelledby="turn-heading" data-testid="session-turn">
  <h2 id="turn-heading" class="head" class:asks>
    <span data-testid="session-turn-heading">{heading}</span>
    {#if held}<span class="held k-num">{held}</span>{/if}
  </h2>
  {#if !said}<p class="muted">
      {asks || paused ? t('No message from Claude yet.') : t('Claude ended its turn without a message.')}
    </p>{/if}
  <ClaudeCentre
    {session}
    message={said}
    working={false}
    {focus}
    {onleave}
    {onsent}
    bind:draft={() => draftOf(session.id), (v) => setDraft(session.id, v)}
  />
  <div class="buttons">
    {#if paused}
      <Button size="sm" data-testid="session-continue" onclick={onresume}>{t('Continue')}</Button>
    {/if}
    {#if onship}
      <Button size="sm" data-testid="session-ship-open" onclick={onship}
        >{t('Looks done, open review')}</Button
      >
    {/if}
    {#if next}
      <Button size="sm" variant="ghost" data-testid="session-next" onclick={onnext}>{next}</Button>
    {/if}
  </div>
</section>
{#if changes}
  <section class="changes" aria-labelledby="changes-heading" data-testid="session-changes">
    <h2 id="changes-heading" class="head small">{t('What changed')}</h2>
    <p class="line">
      <span class="k-num">{changes}</span>
      {#if onfull}<Button size="sm" variant="ghost" data-testid="session-full-diff" onclick={onfull}
          >{t('Full diff')}</Button
        >{/if}
    </p>
  </section>
{/if}

<style>
  .turn,
  .changes {
    display: flex;
    flex-direction: column;
    gap: var(--k-s3);
    max-width: 720px;
  }
  .changes {
    margin-top: var(--k-s5);
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: var(--k-s3);
    margin: 0;
    font: var(--type-label);
    color: var(--ink-1);
  }
  .head.asks {
    color: var(--signal-text);
  }
  .head.small {
    color: var(--ink-2);
  }
  .held {
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .muted {
    margin: 0;
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .buttons {
    display: flex;
    gap: var(--k-s2);
  }
  .buttons > :global(:last-child:not(:first-child)) {
    margin-left: auto;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--k-s3);
    margin: 0;
    font: var(--type-body);
    color: var(--ink-2);
  }
</style>
