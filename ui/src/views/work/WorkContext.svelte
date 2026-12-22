<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { untrack } from 'svelte';

  import type { TabHeaderProps } from '$app/registry';
  import { workSeen } from '$lib/ipc/commands';
  import { tickets, ui, work } from '$lib/stores';
  import { terminalPool } from '$lib/terminal';
  import { Menu, type MenuItem } from '$lib/ui';

  import { focusedSessionId, panesOnScreen } from '../../shell/nav';
  import { focusPage } from '../../shell/sidebar-state.svelte';
  import { pluginActions, runPluginAction, workCtx } from '../plugins/actions';
  import { runPrimary, runWorkAction, workMenu, type WorkAction } from './actions';
  import { phaseNow } from './live';
  import ReturnBrief from './story/ReturnBrief.svelte';
  import { workUi } from './ui.svelte';

  let { projectId, workItemId }: TabHeaderProps = $props();

  const item = $derived(work.get(workItemId));
  const ticketRef = $derived(item?.ticket ?? null);
  const phase = $derived(item ? phaseNow(item) : null);
  $effect(() => {
    const ref = ticketRef;
    if (ref) untrack(() => void tickets.loadDetail(ref));
  });

  $effect(() => {
    const w = item;
    if (w?.claude_replied && ui.focused)
      void workSeen({ id: w.id }).then(
        (x) => work.upsert(x),
        () => {},
      );
  });

  const plugin = $derived(pluginActions('work'));

  async function runPlugin(commandId: string): Promise<void> {
    if (!item) return;
    await runPluginAction(commandId, workCtx(item));
  }

  const menuItems = $derived.by((): MenuItem[] => {
    if (!item || !phase) return [];
    const out = workMenu(item, phase);
    plugin.forEach((a, i) =>
      out.push({ id: `plugin:${a.command_id}`, label: a.title, detail: a.plugin, separator: i === 0 }),
    );
    return out;
  });

  const menuPos = $derived.by(() => {
    if (workUi.menu !== workItemId) return null;
    const r = document.querySelector('[data-testid="view-header"]')?.getBoundingClientRect();
    return { x: r ? r.right - 280 : 40, y: (r?.bottom ?? 40) + 2 };
  });

  function onMenu(id: string): void {
    if (!item) return;
    if (id === 'primary') void runPrimary(item);
    else if (id.startsWith('plugin:')) void runPlugin(id.slice('plugin:'.length));
    else void runWorkAction(id as WorkAction['id'], item);
  }

  let before: Element | null = null;
  $effect.pre(() => {
    if (workUi.menu === workItemId) before = untrack(() => document.activeElement);
  });

  function closeMenu(): void {
    workUi.menu = null;
    const sid = focusedSessionId();
    if (before instanceof HTMLElement && before !== document.body && before.isConnected) before.focus();
    else if (sid && panesOnScreen()) terminalPool.focus(sid);
    else focusPage();
  }
</script>

<ReturnBrief {projectId} {workItemId} />

{#if menuPos}
  <Menu
    items={menuItems}
    x={menuPos.x}
    y={menuPos.y}
    label={t('Work')}
    onselect={onMenu}
    onclose={closeMenu}
  />
{/if}
