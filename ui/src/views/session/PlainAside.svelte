<script lang="ts">
  import { untrack } from 'svelte';

  import type { TicketRef } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import { tickets } from '$lib/stores';
  import { ticketKey } from '$lib/stores/tickets.svelte';

  import { askedExcerpt } from './plain';

  interface Props {
    ticket: TicketRef | null;
    prompt: string | null;
    key: string | null;
    title: string;
    steering: boolean;
  }
  let { ticket, prompt, key, title, steering }: Props = $props();

  const id = $derived(ticket ? ticketKey(ticket) : null);
  $effect(() => {
    if (id) untrack(() => ticket && void tickets.loadDetail(ticket));
  });
  const body = $derived(id ? (tickets.details[id]?.data?.body_md.trim() ?? '') : '');
  const asked = $derived(ticket ? body : (prompt?.trim() ?? ''));
</script>

{#if ticket || asked}
  <section class="block" data-testid="session-asked">
    <h2 class="label">{t('What you asked for')}</h2>
    {#if ticket}
      <p class="line">
        {#if key}<span class="mono">{key}</span>{/if}
        {#if title}<span class="wrap">{title}</span>{/if}
      </p>
    {/if}
    {#if asked}
      <p class="asked k-selectable" title={asked}>{askedExcerpt(asked)}</p>
    {/if}
  </section>
{/if}
{#if steering}
  <section class="block" data-testid="session-howto">
    <h2 class="label">{t('How to steer')}</h2>
    <ul>
      <li>{t('Send note: Claude reads it at its next step and keeps its plan.')}</li>
      <li>{t('Redirect: stops the current step and sends your text instead.')}</li>
      <li>{t('Pause: stops Claude now. Continue picks up where it stopped.')}</li>
    </ul>
  </section>
{/if}

<style>
  .block {
    padding: var(--k-s3) var(--k-s5);
    min-width: 0;
  }
  .label {
    margin: 0 0 var(--k-s2);
    font: var(--type-label);
    color: var(--ink-2);
  }
  .line {
    display: flex;
    gap: var(--k-s2);
    margin: 0 0 var(--k-s1);
    min-width: 0;
    font: var(--type-body);
  }
  .mono {
    flex: none;
    font: var(--type-code);
  }
  .wrap {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .asked {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    font: var(--type-body);
    color: var(--ink-2);
    white-space: pre-line;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    line-clamp: 4;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding: var(--k-s1) 0;
    font: var(--type-body);
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
</style>
