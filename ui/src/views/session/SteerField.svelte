<script lang="ts">
  import type { SessionInfo } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import { Button } from '$lib/ui';
  import { ICON_FOR } from '$lib/ui/icons';

  import { tip } from '../../shell/labels';
  import { draftOf, pause, redirect, sendNote, setDraft } from './plainSteer.svelte';

  interface Props {
    session: SessionInfo;
    stoppable: boolean;
    onterminal?: () => void;
    onstop: (anchor: HTMLElement) => void;
    onleave: () => void;
  }
  let { session, stoppable, onterminal, onstop, onleave }: Props = $props();

  const busy = $derived(session.status === 'needs_input');
  const blank = $derived(!draftOf(session.id).trim());

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') onleave();
    else if (e.key === 'Enter' && !e.isComposing && !e.shiftKey && !busy) {
      void (e.metaKey || e.ctrlKey ? redirect : sendNote)(session.id, draftOf(session.id));
    } else {
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<div class="steer" data-testid="session-steer">
  <label class="label" for="steer-{session.id}">{t('Write to Claude')}</label>
  <textarea
    id="steer-{session.id}"
    class="k-filter"
    rows="2"
    value={draftOf(session.id)}
    oninput={(e) => setDraft(session.id, e.currentTarget.value)}
    placeholder={t('Write to Claude while it works')}
    aria-label={t('Write to Claude')}
    title={busy ? t('Answer the prompt open in this session first') : undefined}
    disabled={busy}
    data-testid="steer-field"
    {onkeydown}></textarea>
  <div class="row">
    <Button
      size="sm"
      icon={ICON_FOR.send}
      disabled={busy || blank}
      data-testid="steer-note"
      onclick={() => void sendNote(session.id, draftOf(session.id))}>{t('Send note')}</Button
    >
    <Button
      size="sm"
      title={t('Stops the current step and sends this instead')}
      disabled={busy || blank}
      data-testid="steer-redirect"
      onclick={() => void redirect(session.id, draftOf(session.id))}>{t('Redirect')}</Button
    >
    <Button
      size="sm"
      variant="ghost"
      title={tip(t('Pause'), 'page.pause')}
      disabled={busy || session.lifecycle !== 'live'}
      data-testid="steer-pause"
      onclick={() => void pause(session.id)}>{t('Pause')}</Button
    >
    <Button
      size="sm"
      variant="ghost"
      icon={ICON_FOR.stop}
      title={tip(t('Stop'), 'session.stop')}
      data-testid="session-stop"
      disabled={!stoppable}
      onclick={(e) => onstop(e.currentTarget)}>{t('Stop')}</Button
    >
    <span class="hint">{t('Claude reads a note at its next step.')}</span>
    {#if onterminal}
      <Button
        size="sm"
        variant="ghost"
        icon={ICON_FOR.shell}
        title={tip(t('Open terminal'), 'page.terminal')}
        data-testid="session-terminal"
        onclick={onterminal}>{t('Open terminal')}</Button
      >
    {/if}
  </div>
</div>

<style>
  .steer {
    flex: none;
    width: min(560px, 50%);
    display: flex;
    flex-direction: column;
    gap: var(--k-s1);
    min-width: 0;
  }
  .label {
    font: var(--type-label);
    color: var(--ink-2);
  }
  textarea {
    resize: none;
    width: 100%;
    height: auto;
    padding: var(--k-s1) var(--k-space-3);
    font: var(--type-body);
    box-sizing: border-box;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    min-width: 0;
  }
  .hint {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: var(--type-meta);
    color: var(--ink-3);
    padding-left: var(--k-s2);
  }
  .row > :global(.k-button:last-child) {
    margin-left: auto;
  }
  @media (max-width: 1099px) {
    .steer {
      width: 100%;
    }
  }
</style>
