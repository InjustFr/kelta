<script lang="ts">
  import { msg, t } from '$lib/i18n/index.svelte';
  import { Dialog, Kbd } from '$lib/ui';

  import KeyPanel from '../../../shell/KeyPanel.svelte';
  import { chordFor } from '../../../shell/labels';
  import { panelGroups, type ListKey } from './keymap';

  type Hint = readonly [string, string, ...unknown[]];

  interface Props {
    hints: readonly ListKey[];
    onclose?: () => void;
    onopen?: () => void;
    globals?: readonly ListKey[];
  }

  let { hints, onclose, onopen, globals }: Props = $props();

  const GLOBAL: readonly Hint[] = [
    ['palette.open', msg('Commands')],
    ['session.new', msg('New session')],
    ['pane.split_right', msg('Split')],
    ['pane.close', msg('Close pane')],
    ['attention.next', msg('Next waiting')],
  ];
  const global = $derived(
    globals ??
      GLOBAL.flatMap(([id, label]): Hint[] => {
        const chord = chordFor(id);
        return chord ? [[chord, label]] : [];
      }),
  );
  const panel = $derived(
    panelGroups(hints).map(({ title, keys }) => ({
      id: title,
      title: t(title),
      lines: keys.map(([k, label]) => ({ key: k, chord: true, label: t(label) })),
    })),
  );
</script>

{#snippet keys(k: string)}
  {#each k.split(' ') as part (part)}{#if part === 'then' || part === '–'}<span class="then"
        >{part === 'then' ? t('then') : part}</span
      >{:else}<Kbd chord={part} />{/if}{/each}
{/snippet}

{#if onclose}
  <Dialog title={t('All keys')} width={420} {onclose}>
    <!-- svelte-ignore a11y_autofocus, a11y_no_noninteractive_tabindex -->
    <div class="scroll" tabindex="0" autofocus>
      {#each [hints, global] as list, i (i)}
        {#if i === 1 && list.length}<h3>{t('Global')}</h3>{/if}
        <dl class="keys">
          {#each list as [k, label] (`${k} ${label}`)}
            <dt>{@render keys(k)}</dt>
            <dd>{t(label)}</dd>
          {/each}
        </dl>
      {/each}
    </div>
  </Dialog>
{:else}
  <KeyPanel label={t('Keys')} groups={panel} data-testid="list-keys">
    {#snippet foot()}<span>{t('Esc closes')}</span><button
        type="button"
        class="all"
        tabindex="-1"
        onclick={onopen}><Kbd chord="?" /> {t('All keys')}</button
      >{/snippet}
  </KeyPanel>
{/if}

<style>
  .all {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0 var(--k-space-1);
    border: 0;
    border-radius: var(--k-radius-sm);
    background: none;
    font: inherit;
    color: inherit;
    cursor: pointer;
  }

  .all:hover {
    background: var(--surface-3);
    color: var(--ink-1);
  }

  .scroll {
    max-height: calc(70vh - 6rem);
    overflow: auto;
  }

  .then {
    padding: 0 2px;
    font-size: var(--k-font-size-xs);
    color: var(--ink-3);
  }

  h3 {
    margin: var(--k-space-5) 0 var(--k-space-3);
    font-size: var(--k-font-size-sm);
    font-weight: var(--k-weight-strong);
    color: var(--ink-2);
  }

  .keys {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--k-space-3) var(--k-space-5);
    margin: 0;
    align-items: center;
  }

  .keys dt {
    display: inline-flex;
    gap: var(--k-space-1);
    justify-self: end;
  }

  .keys dd {
    margin: 0;
    color: var(--ink-2);
  }
</style>
