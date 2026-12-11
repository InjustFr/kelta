<script lang="ts" module>
  export interface BriefAction {
    key: string;
    label: string;
    run: () => unknown;
  }

  export interface Fact {
    label: string;
    value: string;
    tone?: 'warn' | 'danger';
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';

  import { t, tn } from '$lib/i18n/index.svelte';
  import { Button, LineTrack, Spinner } from '$lib/ui';

  import { lineOf, type Stage } from '../stage';

  interface Props {
    id?: string;
    project?: string | null;
    title: string;
    stage?: Stage;
    color?: string | null;
    where?: string;
    primary?: BriefAction | null;
    quiet?: boolean;
    actions?: BriefAction[];
    more?: boolean;
    message?: string;
    facts?: Fact[];
    busy?: boolean;
    testid?: string;
    sub?: Snippet;
    reply?: Snippet;
    children?: Snippet;
  }

  let {
    id,
    project = null,
    title,
    stage,
    color = null,
    where = '',
    primary = null,
    quiet = false,
    actions = [],
    more = $bindable(false),
    message = '',
    facts = [],
    busy = false,
    testid = 'brief',
    sub,
    reply,
    children,
  }: Props = $props();

  const SHOWN = 2;
  const rest = $derived(actions.length - SHOWN);

  let openFor = $state<string | null>(null);
  const expanded = $derived(openFor === message);
  let overflows = $state(false);
  export function toggleMessage(): void {
    openFor = expanded ? null : message;
  }
  let msgEl = $state<HTMLElement>();
  $effect(() => {
    void message;
    if (msgEl && !expanded) overflows = msgEl.scrollHeight > msgEl.clientHeight + 1;
  });
</script>

<aside class="brief" aria-label={title} data-testid={testid}>
  <div class="head">
    {#if id || project}<span class="id"
        >{#if id}<span class="key">{id}</span>{/if}{#if project}<span class="project">{project}</span
          >{/if}</span
      >{/if}
    <h3>{title}</h3>
    {#if stage}<div class="track"><LineTrack {color} {...lineOf(stage)} /></div>{/if}
    {#if where}<p class="where">{where}</p>{/if}
    {@render sub?.()}
  </div>
  {#if primary || actions.length}
    <div class="actions">
      {#if primary}
        {@const a = primary}
        <button type="button" class="btn" class:primary={!quiet} data-key={a.key} onclick={() => void a.run()}
          ><span
            >{#if busy}<Spinner size={10} />{/if}{a.label}</span
          ></button
        >
      {/if}
      {#each more ? actions : actions.slice(0, SHOWN) as a (a.key)}
        <button type="button" class="btn" data-key={a.key} onclick={() => void a.run()}
          ><span>{a.label}</span></button
        >
      {/each}
      {#if !more && rest > 0}
        <button type="button" class="btn more" aria-expanded="false" onclick={() => (more = true)}
          ><span>{tn('{n} more action', '{n} more actions', rest)}</span></button
        >
      {/if}
    </div>
  {/if}
  {#if message}
    <blockquote>
      <cite>{t('Claude, last message')}</cite>
      <span class="msg" class:clamped={!expanded} bind:this={msgEl}>{message}</span>
      {#if overflows || expanded}
        <Button size="sm" variant="ghost" onclick={toggleMessage}
          >{expanded ? t('Show less') : t('Show more')}</Button
        >
      {/if}
    </blockquote>
  {/if}
  {@render reply?.()}
  {#if facts.length}
    <dl class="facts">
      {#each facts as f (f.label)}
        <dt>{f.label}</dt>
        <dd class={f.tone ?? ''}>{f.value}</dd>
      {/each}
    </dl>
  {/if}
  {@render children?.()}
</aside>

<style>
  .brief {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-4);
    min-width: 0;
    padding: var(--k-space-4);
    background: var(--surface-3);
    color: var(--ink-1);
    font-size: var(--k-font-size);
  }

  .id {
    display: flex;
    gap: var(--k-space-3);
    margin-bottom: var(--k-space-1);
    font-size: var(--k-font-size-sm);
    color: var(--ink-2);
  }

  .key {
    font-family: var(--k-font-mono);
  }

  .track {
    margin-block: var(--k-space-3) var(--k-space-2);
  }

  h3 {
    margin: 0;
    font-size: var(--k-font-size-lg);
    font-weight: var(--k-weight-strong);
    color: var(--ink-1);
    text-wrap: balance;
    overflow-wrap: anywhere;
  }

  .where {
    margin: var(--k-space-1) 0 0;
    color: var(--ink-2);
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: var(--k-space-1);
  }

  .btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--k-space-3);
    width: 100%;
    padding: var(--k-space-1) var(--k-space-2);
    min-height: 30px;
    border: 1px solid var(--rule-control);
    border-radius: var(--k-radius-sm);
    background: var(--ground);
    color: var(--ink-1);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .btn > span {
    display: inline-flex;
    align-items: center;
    gap: var(--k-space-1);
    min-width: 0;
  }

  .btn:hover {
    border-color: var(--ink-3);
  }

  .btn:focus-visible {
    outline: 2px solid var(--k-focus);
    outline-offset: 1px;
  }

  .primary {
    border-color: var(--ink-1);
    background: var(--ink-1);
    color: var(--ground);
    font-weight: var(--k-weight-strong);
  }

  .primary:hover {
    border-color: var(--ink-1);
    filter: brightness(1.1);
  }

  .btn :global(.k-kbd) {
    flex: none;
    color: inherit;
    border-color: currentColor;
  }

  .more {
    border-style: dashed;
    color: var(--ink-2);
  }

  blockquote {
    margin: 0;
    padding: var(--k-space-2) var(--k-space-3);
    border-left: 2px solid var(--ink-1);
    border-radius: 0 var(--k-radius-sm) var(--k-radius-sm) 0;
    background: var(--ground);
  }

  cite {
    display: block;
    margin-bottom: var(--k-space-1);
    font-style: normal;
    font-size: var(--k-font-size-sm);
    color: var(--ink-2);
  }

  .msg {
    display: block;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .msg.clamped {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 6;
    line-clamp: 6;
    overflow: hidden;
  }

  .facts {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 2px var(--k-space-4);
    margin: 0;
  }

  dt {
    color: var(--ink-2);
  }

  dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  dd.warn {
    color: var(--ink-1);
  }

  dd.danger {
    color: var(--fail);
  }
</style>
