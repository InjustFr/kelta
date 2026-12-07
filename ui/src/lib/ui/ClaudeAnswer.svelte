<script lang="ts">
  // Answer Claude (#580): its MCP `ask` question with one numbered button per option (AskBar) and a reply
  // field. The Overview detail and the session (#581) share it; it sends what the peek sends (`answer`).
  import { t } from '$lib/i18n/index.svelte';
  import type { SessionInfo } from '$lib/gen';
  import { ICON_FOR, IconButton } from '$lib/ui';

  import { answer } from '../../shell/peek.svelte';
  import AskBar from '../../views/work/AskBar.svelte';

  interface Props {
    session: SessionInfo;
    /** After an answer or Esc: the caller takes the keys back (the answered block goes away). */
    onleave?: () => void;
  }
  let { session, onleave }: Props = $props();

  let draft = $state('');
  // Kelta never types into Claude's own prompt (needs_input): the Enter would answer it.
  const busy = $derived(session.status === 'needs_input');

  async function send(): Promise<void> {
    const text = draft.trim();
    if (!text || busy) return;
    // Emptied first so a second Enter cannot send it twice; put back if it failed.
    draft = '';
    if (await answer(session.id, text)) onleave?.();
    else if (!draft) draft = text;
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') onleave?.();
    else if (e.key === 'Enter' && !e.isComposing) void send();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<div class="answer" data-testid="claude-answer" data-session-id={session.id}>
  <AskBar {session} full numbered onanswer={onleave} />
  <div class="reply">
    <input
      bind:value={draft}
      class="k-filter"
      placeholder={t('Reply to Claude')}
      aria-label={t('Reply to Claude')}
      title={busy ? t('Answer the prompt open in this session first') : undefined}
      disabled={busy}
      data-testid="claude-reply"
      {onkeydown}
    />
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
  .reply {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
  }
  .reply input {
    flex: 1;
    min-width: 0;
  }
</style>
