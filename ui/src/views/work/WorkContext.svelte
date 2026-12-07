<script lang="ts">
  // The work tab's ⌘. work menu host (#404, #576), and the ticket detail its title comes from; the stage
  // strip moved into the Info drawer (#582).
  import { t } from '$lib/i18n/index.svelte';
  import { untrack } from 'svelte';

  import type { TabHeaderProps } from '$app/registry';
  import { workSeen } from '$lib/ipc/commands';
  import { tickets, ui, work } from '$lib/stores';
  import { terminalPool } from '$lib/terminal';
  import { Menu, type MenuItem } from '$lib/ui';

  import { focusedSessionId } from '../../shell/nav';
  import { pluginActions, runPluginAction, workCtx } from '../plugins/actions';
  import { runPrimary, runWorkAction, workMenu, type WorkAction } from './actions';
  import { phaseNow } from './live';
  import ReturnBrief from './story/ReturnBrief.svelte';
  import { workUi } from './ui.svelte';

  let { projectId, workItemId }: TabHeaderProps = $props();

  const item = $derived(work.get(workItemId));
  const ticketRef = $derived(item?.ticket ?? null);
  const phase = $derived(item ? phaseNow(item) : null);
  // The title (here and in the breadcrumb) comes from the ticket's detail.
  $effect(() => {
    const ref = ticketRef;
    if (ref) untrack(() => void tickets.loadDetail(ref));
  });

  // On a work tab shown in the focused window (the drawer may be closed) = Claude's reply is read (#489): Go to Claude and its pane land on this tab.
  $effect(() => {
    const w = item;
    if (w?.claude_replied && ui.focused)
      void workSeen({ id: w.id }).then(
        (x) => work.upsert(x),
        () => {},
      );
  });

  // Enabled plugins' work actions (PLUGINS §4): after the built-ins, no letters.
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

  /** ⌘. is used from inside Claude or nvim: closing the menu gives the keyboard back. */
  function closeMenu(): void {
    workUi.menu = null;
    const sid = focusedSessionId();
    if (sid) terminalPool.focus(sid);
  }
</script>

<!-- Mounted on every work tab, drawer open or not: it stamps `left_at` when the tab is left (FLOW §137). -->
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
