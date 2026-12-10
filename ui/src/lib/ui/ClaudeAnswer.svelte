<script lang="ts">
  // Answer Claude (#580): its MCP `ask` question with one numbered button per option (AskBar) and a reply
  // field. The Overview detail and the session (#581) share it; it sends through `answer` (lib/claudeAnswer).
  import { t } from '$lib/i18n/index.svelte';
  import type { SessionInfo } from '$lib/gen';
  import { sessionWrite } from '$lib/ipc/commands';
  import { toasts } from '$lib/stores';
  import { Button, Icon, ICON_FOR, IconButton } from '$lib/ui';

  import { answer, detectMenu } from '$lib/claudeAnswer';
  import AskBar from '../../views/work/AskBar.svelte';
  import { questionOf } from '../../views/work/phase';

  interface Props {
    session: SessionInfo;
    /** After an answer or Esc: the caller takes the keys back (the answered block goes away). */
    onleave?: () => void;
    onsent?: () => void;
    /** The session's last lines: Claude's own numbered prompt (needs_input) is read from them. */
    tail?: string;
    /** Digit hints on the option buttons: off where nothing handles the keys (the terminal owns the digits). */
    numbered?: boolean;
    placeholder?: string;
    draft?: string;
  }
  let {
    session,
    onleave,
    onsent,
    tail = '',
    numbered = true,
    placeholder,
    draft = $bindable(''),
  }: Props = $props();

  // Kelta never types into Claude's own prompt (needs_input): the Enter would answer it.
  const busy = $derived(session.status === 'needs_input');

  // Claude's own permission / elicitation prompt (no MCP question): its options, picked by the raw digit.
  const menu = $derived(busy && !questionOf(session) ? detectMenu(tail) : null);

  async function pick(key: string): Promise<void> {
    try {
      await sessionWrite(session.id, key); // digits go raw: never paste over a menu
      onleave?.();
    } catch (err) {
      toasts.error(err, t('Sending to the session failed'));
    }
  }

  async function send(): Promise<void> {
    const text = draft.trim();
    if (!text || busy) return;
    // Emptied first so a second Enter cannot send it twice; put back if it failed.
    draft = '';
    if (await answer(session.id, text)) {
      onsent?.();
      onleave?.();
    } else if (!draft) draft = text;
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') onleave?.();
    else if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) void send();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<div class="answer" data-testid="claude-answer" data-session-id={session.id}>
  <AskBar {session} full {numbered} onanswer={onleave} />
  {#if menu}
    <div class="menu" data-testid="claude-menu">
      <p class="q"><Icon name={ICON_FOR.needs} size={16} />{t('Asks you')}</p>
      <div class="opts" role="group" aria-label={t('Asks you')}>
        {#each menu as o (o.key)}
          <Button size="sm" chord={o.key} onclick={() => void pick(o.key)}>{o.label}</Button>
        {/each}
      </div>
    </div>
  {/if}
  <div class="reply">
    <textarea
      bind:value={draft}
      rows={draft.includes('\n') ? 2 : 1}
      class="k-filter"
      placeholder={placeholder ?? t('Reply to Claude')}
      aria-label={placeholder ?? t('Reply to Claude')}
      title={busy ? t('Answer the prompt open in this session first') : undefined}
      disabled={busy}
      data-testid="claude-reply"
      {onkeydown}></textarea>
    <IconButton
      icon={ICON_FOR.send}
      label={t('Send')}
      chord="Enter"
      size="sm"
      disabled={busy || !draft.trim()}
      onclick={() => void send()}
    />
  </div>
</div>

<style>
  .answer {
    display: flex;
    flex-direction: column;
    gap: var(--k-s2);
    min-width: 0;
  }
  .menu {
    display: flex;
    flex-direction: column;
    gap: var(--k-s2);
  }
  .q {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    margin: 0;
  }
  .opts {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--k-s1);
  }
  .opts :global(.k-button) {
    justify-content: space-between;
    height: auto;
    min-height: var(--k-control-height-sm);
    padding-block: var(--k-space-2);
    white-space: normal;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .reply {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
  }
  .reply textarea {
    flex: 1;
    min-width: 0;
    resize: none;
    font: var(--type-body);
    box-sizing: border-box;
  }
</style>
