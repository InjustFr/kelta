<!-- The kill path's inline confirm (#654): one entry where the stop was asked, naming the session; Esc keeps it.
     #661 brings the in-place confirm. -->
<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { sessions } from '$lib/stores';
  import { Menu } from '$lib/ui';

  import { sessionTitle } from './labels';
  import { confirmStop, stopUi } from './stop.svelte';

  const c = $derived(stopUi.confirm);
  const s = $derived(c ? sessions.get(c.id) : null);

  // A confirm whose session is gone is closed: otherwise it would block every later Stop.
  $effect(() => {
    if (stopUi.confirm && !s) stopUi.confirm = null;
  });
</script>

{#if c && s}
  <Menu
    items={[{ id: 'kill', label: t('Stop and close'), icon: 'x', danger: true }]}
    x={c.x}
    y={c.y}
    lit
    label={t('Stop and close')}
    onselect={() => void confirmStop()}
    onclose={() => (stopUi.confirm = null)}
  >
    {#snippet header()}
      <p class="ask" data-testid="stop-confirm">
        {t('Stop and close {name}? Esc to keep', { name: sessionTitle(s) })}
      </p>
    {/snippet}
  </Menu>
{/if}

<style>
  .ask {
    margin: 0;
    padding: var(--k-space-2) var(--k-space-3);
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-subtle);
    overflow-wrap: anywhere; /* a path or URL title must wrap, not scroll */
  }
</style>
