<script lang="ts">
  import { paneComponent, type PaneProps } from '$app/registry';
  import { tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';

  import { dispatch, type ActionHandler } from '$lib/actions';
  import type { ProjectId, ProjectInfo } from '$lib/gen';
  import { t, tn } from '$lib/i18n/index.svelte';
  import { contextFromEvent, isListKey } from '$lib/keys/manager';
  import { GLOBAL, projects, toasts, ui, workflowRuns } from '$lib/stores';
  import {
    Button,
    DURATION,
    EmptyState,
    Icon,
    IconButton,
    ICON_FOR,
    LineSwatch,
    LineTrunk,
    morph,
  } from '$lib/ui';
  import { compact } from '$lib/ui/density';
  import { confirmSentence } from '$lib/ui/InlineConfirm.svelte';
  import { stationPitch, stationX, trackBox } from '$lib/ui/lineStage';
  import { stateClock } from '$lib/ui/stateClock.svelte';

  import { inlineConfirm } from '../../shell/confirm.svelte';
  import KeyFooter, { type FooterKey } from '../../shell/KeyFooter.svelte';
  import { hud } from '../../shell/hud.svelte';
  import { chordFor } from '../../shell/labels';
  import { lazyComponents } from '../../shell/lazy.svelte';
  import { railProjects, revealSession } from '../../shell/nav';
  import { pageKeys } from '../../shell/pageKeys';
  import { spawnTemplate } from '../../shell/spawn';
  import { anchorOf, canStopRow, recentStop, stopRow } from '../../shell/stop.svelte';
  import { lane as newWork } from '../capture/lane.svelte';
  import NewWorkForm from '../capture/NewWorkForm.svelte';
  import { openPage } from '../session/page';
  import { shipBlock } from '../session/review.svelte';
  import { blockedReason, runWorkAction } from '../work/actions';
  import { armMerge, disarmMerge } from '../work/fixloop.svelte';
  import { onStop } from '../work/ui.svelte';
  import { homeKeys, pageGlobals } from '../work/shared/keymap';
  import ListKeys from '../work/shared/ListKeys.svelte';
  import DecisionPanel from './DecisionPanel.svelte';
  import LaneRow from './LaneRow.svelte';
  import {
    bucketOf,
    counts,
    idlePhrase,
    lanes,
    openOf,
    phrases,
    rowsOf,
    runningIn,
    stateTime,
    uncounted,
    wordOf,
    type Lane,
  } from './lanes';
  import {
    canDrop,
    decisions,
    dropBlocked,
    dropQuestion,
    dropped,
    dropRow,
    kindOf,
    openRow,
    sectionOf,
    shownRows,
    waitingOf,
    type HomeRow,
  } from './rows';
  import SinceYouLooked from './SinceYouLooked.svelte';
  import { expanded, home } from './state.svelte';

  let { tabId, focused, visible: shown }: PaneProps<'overview'> = $props();

  const preloadPage = () => lazyComponents.ensure('pane:work_item', paneComponent('work_item')!);
  const PRELOAD_CAP = 300;
  const preloadForMorph = () =>
    Promise.race([preloadPage(), new Promise((done) => setTimeout(done, PRELOAD_CAP))]);

  const launcherOf = (r: HomeRow): HomeRow | null =>
    (r.launcher && all.find((x) => x.id === r.launcher)) || null;
  const open = (row: HomeRow): void => {
    const r = launcherOf(row) ?? row;
    return tabId === GLOBAL && r.terminal == null
      ? morph(
          root?.querySelector<SVGElement>(`#home-row-${CSS.escape(r.id)} [data-testid="line-track"]`),
          async () => {
            openPage(r);
            await tick();
          },
          '[data-testid="strip-map"] svg',
          DURATION.open,
          preloadForMorph,
        )
      : void openRow(r);
  };

  const now = () => clock.now;
  const base = $derived(shownRows(now()));
  const clock = stateClock(() => base.map((r) => [r.id, r.state, r.since] as const), undefined, 60_000);
  const rows = $derived(
    base.map((r): HomeRow => ({
      ...r,
      at: r.terminal != null ? r.since : (clock.since.get(r.id)?.at ?? r.since),
    })),
  );

  $effect(() => {
    if (!shown) return;
    const off = workflowRuns.watch();
    void workflowRuns.settled.then(tick).then(() => {
      if (!mounting) return;
      mounting = false;
      if (over || root?.contains(document.activeElement)) hold();
    });
    return off;
  });

  $effect(() => void preloadPage());

  const rail = $derived(railProjects());
  const live = $derived(lanes(rows, rail, clock.now));
  const openIds = (ls: Lane[]) => ls.flatMap((l) => openOf(l).map((r) => r.id));
  let held = $state<string[] | null>(null);
  let heldIn = $state(new Map<string, string>());
  let heldBy = $state(new Map<string, string>());
  let over = $state(false);
  let slot = $state<number | null>(null);
  const release = (): void => {
    held = null;
    slot = null;
  };
  let mounting = true;
  const hold = (): void => {
    if (held) return;
    heldIn = new Map(live.flatMap((l) => openOf(l).map((r): [string, string] => [r.id, sectionOf(r)])));
    heldBy = new Map(
      live.flatMap((l) =>
        openOf(l).flatMap((r): [string, string][] => (r.launcher ? [[r.id, r.launcher]] : [])),
      ),
    );
    held = openIds(live);
    slot = decision?.measure() ?? 0;
  };
  const touch = (): void => {
    if (!mounting) hold();
  };
  let seen: HomeRow[] = [];
  const settled = $derived.by(() => {
    if (!held) {
      seen = [];
      return live;
    }
    const heads = new Set(heldBy.values());
    const watched = rows.filter((r) => r.terminal != null || r.id === panelId || heads.has(r.id));
    seen = [...seen.filter((r) => !watched.some((w) => w.id === r.id)), ...watched];
    const gone = seen.filter(
      (r) =>
        held!.includes(r.id) &&
        !dropped.has(r.id) &&
        !rows.some((x) => x.id === r.id || (r.item && x.item?.id === r.item.id)),
    );
    return lanes(
      [
        ...rows,
        ...gone.map((r): HomeRow =>
          r.terminal != null
            ? r
            : heads.has(r.id)
              ? { ...r, state: 'finished' }
              : { ...r, state: 'working', session: null },
        ),
      ],
      rail,
      clock.now,
      held,
      heldIn,
      heldBy,
    );
  });

  let since = $state<SinceYouLooked>();
  let decision = $state<DecisionPanel>();
  let panelId = $state<string | null>(null);
  const foldLabel = (l: Pick<Lane, 'done'>) => tn('{n} done today', '{n} done today', l.done.length);
  const doneShown = (l: Pick<Lane, 'key'>) => home.filter === 'done' || expanded.has(l.key);
  const all = $derived(settled.flatMap(rowsOf));
  const queued = $derived(decisions(rows).length);
  const headline = $derived(phrases(counts(all)));
  const view = $derived(
    settled
      .map((l) => {
        const narrowed = (rs: HomeRow[]) => {
          if (!home.filter) return rs;
          const hit = rs.filter((r) => !uncounted(r) && bucketOf(r) === home.filter);
          const heads = new Set(hit.map((r) => r.launcher));
          return rs.filter((r) => hit.includes(r) || heads.has(r.id));
        };
        return {
          ...l,
          words: phrases(counts(rowsOf(l)))
            .map((p) => p.text)
            .join(', '),
          plain: narrowed(l.plain),
          groups: l.groups
            .map((g) => ({
              ...g,
              running: runningIn(g),
              open: narrowed(g.open),
            }))
            .filter((g) => !home.filter || g.open.length),
          done: !home.filter || home.filter === 'done' ? l.done : [],
        };
      })
      .filter((l) => !home.filter || rowsOf(l).length),
  );
  const visible = $derived(
    view.flatMap((l) => [...l.plain, ...l.groups.flatMap((g) => g.open), ...(doneShown(l) ? l.done : [])]),
  );
  $effect(() => {
    if (home.filter && !headline.some((p) => p.bucket === home.filter)) home.filter = null;
  });

  const firstRun = $derived(projects.loaded && projects.list.every((p) => p.builtin));
  const own = $derived(rail.filter((p) => !p.builtin));
  const idle = $derived(all.length === 0 && !firstRun ? own.length : 0);
  const captureChord = $derived(chordFor('capture.open'));
  const startIn = (id: ProjectId): void => void dispatch('capture.open', { project: id });
  let panel = $state<NewWorkForm>();
  const starting = new SvelteSet<string>();
  async function begin(p: ProjectInfo, template: 'claude' | 'shell'): Promise<void> {
    const key = `${p.id}\n${template}`;
    if (starting.has(key)) return;
    starting.add(key);
    try {
      const created = await spawnTemplate(p.id, template);
      if (created) await revealSession(created.id);
    } finally {
      starting.delete(key);
    }
  }

  const panelRow = $derived(rows.find((r) => r.id === panelId) ?? null);
  const cur = $derived(
    visible.find((r) => r.id === home.selId) ?? visible[Math.min(home.lastIdx, visible.length - 1)] ?? null,
  );
  $effect(() => {
    const i = visible.findIndex((r) => r.id === home.selId);
    if (i >= 0) home.lastIdx = i;
  });
  let revealed = false;
  $effect(() => {
    if (revealed || !cur) return;
    const el = root?.querySelector(`#home-row-${CSS.escape(cur.id)}`);
    if (!el) return;
    revealed = true;
    el.scrollIntoView({ block: 'nearest' });
  });
  $effect(() => {
    if (!shown || !focused) return;
    newWork.project = cur?.project?.id ?? null;
    return () => (newWork.project = null);
  });

  $effect(() => {
    const want = ui.select;
    if (want?.view !== 'overview') return;
    home.selId = want.key;
    if (untrack(() => home.filter && !visible.some((r) => r.id === want.key))) home.filter = null;
    const l = untrack(() => settled.find((x) => x.done.some((r) => r.id === want.key)));
    if (l) expanded.add(l.key);
    ui.select = null;
  });

  $effect(() => {
    if (rows.some((r) => r.id === home.selId)) return;
    const next = rows.find((r) => r.item?.id === home.selId);
    if (next) home.selId = next.id;
  });

  $effect(() => {
    const want = home.started;
    if (!want || !shown || (want.open && tabId !== GLOBAL)) return;
    const row = rows.find((r) => r.id === want.id || r.item?.id === want.id);
    if (!row) return;
    home.started = null;
    ui.select = { view: 'overview', key: row.id };
    void showRow(row.id).then(() => {
      if (want.open) open(row);
    });
  });

  let root = $state<HTMLElement>();
  let listbox = $state<HTMLElement>();
  let list = $state<HTMLElement>();

  const listed = $derived(all.length > 0);

  const words = $derived([...new Set(rows.map(wordOf).filter(Boolean))]);
  let wordWidth = $state<number>();

  function focusPane(): void {
    const target = listed
      ? listbox
      : root?.querySelector<HTMLElement>('.first-run button, [data-testid="home-new-work"]');
    target?.focus({ preventScroll: true });
  }

  $effect(() => {
    if (focused && root && !root.contains(document.activeElement)) untrack(focusPane);
  });

  $effect(() => {
    void listed;
    const active = document.activeElement;
    if (untrack(() => focused) && (!active || active === document.body || active === listbox))
      untrack(focusPane);
  });

  function step(delta: number): void {
    if (visible.length === 0) return;
    const at = cur ? visible.indexOf(cur) : -1;
    const next =
      at < 0
        ? visible.at(delta > 0 ? 0 : -1)
        : visible[Math.min(visible.length - 1, Math.max(0, at + delta))];
    if (next) select(next);
  }

  async function fit(): Promise<void> {
    const need = decision?.need() ?? 0;
    if (slot !== null && need > slot) {
      slot = need;
      await tick();
    }
  }

  async function showRow(id: string): Promise<void> {
    await tick();
    const el = root?.querySelector(`#home-row-${CSS.escape(id)}`);
    if (!el) return;
    await fit();
    const under =
      (root?.querySelector('[data-testid="decision-panel"]')?.getBoundingClientRect().bottom ?? -Infinity) -
      el.getBoundingClientRect().top;
    if (under > 0) list?.scrollBy({ top: -under });
    else el.scrollIntoView({ block: 'nearest' });
  }

  function select(next: HomeRow): void {
    inlineConfirm.cancel();
    home.selId = next.id;
    void showRow(next.id);
  }

  const curItem = $derived(cur?.item ?? null);
  const approveBlocked = $derived(!!curItem && !curItem.auto_finish && !!shipBlock(curItem));
  const armed = $derived(!!curItem?.auto_finish && curItem.state.kind === 'pr_open');
  const panelDrop = $derived(
    panelRow && kindOf(panelRow) === 'failed' && canDrop(panelRow) ? panelRow : null,
  );
  const picked = $derived(visible.some((r) => r.id === home.selId));
  const dropTarget = $derived(!picked && panelDrop ? panelDrop : cur);

  const stopSelected = (): boolean =>
    !!cur &&
    cur.terminal == null &&
    (cur.id === home.selId || !recentStop()) &&
    stopRow(cur, anchorOf(root?.querySelector(`#home-row-${CSS.escape(cur.id)}`)), cur.title);

  const stoppable = $derived(
    !!cur && (cur.state === 'working' || cur.state === 'stalled') && canStopRow(cur),
  );

  $effect(() => {
    if (!shown) return;
    const keys: Record<string, ActionHandler> = {
      'lane.next': () => step(1),
      'lane.prev': () => step(-1),
      'lane.open': () => {
        if (cur) open(cur);
      },
      'page.terminal': () => {
        if (cur) void openRow(launcherOf(cur) ?? cur, true);
      },
      'lane.diff': () => {
        if (curItem) void dispatch('work.review_diff', { id: curItem.id });
      },
      'lane.approve': () => {
        if (cur && curItem && waitingOf(cur) === 'queued') return void runWorkAction('start_now', curItem);
        if (!curItem || approveBlocked) return;
        if (cur && kindOf(cur) === 'review') void armMerge(curItem, t('Approve and merge'));
        else void dispatch('work.merge', { id: curItem.id });
      },
      'lane.drop': () => {
        if (!dropTarget) return;
        const why = dropBlocked(dropTarget);
        if (why) hud.show(why);
        else if (inlineConfirm.press(dropTarget.id)) dropRow(dropTarget);
      },
      ...(armed ? { 'page.cancel': () => void (curItem && disarmMerge(curItem)) } : {}),
      'page.leave': () => {
        if (inlineConfirm.pending) inlineConfirm.cancel();
        else if (home.filter) home.filter = null;
        else since?.fold();
      },
    };
    const off = pageKeys(keys);
    return () => {
      off();
      inlineConfirm.cancel();
    };
  });

  const dropChord = $derived(chordFor('lane.drop') ?? 'mod+backspace');
  const announce = $derived.by(() => {
    const r = [...visible, ...(panelDrop ? [panelDrop] : [])].find((v) => v.id === inlineConfirm.pending);
    return r ? confirmSentence(dropQuestion(r), dropChord) : '';
  });

  const footer = $derived<FooterKey[]>([
    ...(visible.length > 1 ? [{ ids: ['lane.prev', 'lane.next'], label: t('Move') }] : []),
    ...(cur ? [{ ids: ['lane.open'] }] : []),
    ...(cur ? [{ ids: ['page.terminal'] }] : []),
    ...(stoppable ? [{ ids: ['session.stop'] }] : []),
    ...(decision?.footerKeys() ?? []),
    ...(visible.some((r) => kindOf(r)) ? [{ ids: ['decision.next'] }] : []),
    ...(curItem && !blockedReason('review_diff', curItem) ? [{ ids: ['lane.diff'] }] : []),
    ...(cur && waitingOf(cur) === 'queued' ? [{ ids: ['lane.approve'], label: t('Start now') }] : []),
    ...(curItem && !approveBlocked && !blockedReason('merge', curItem) ? [{ ids: ['lane.approve'] }] : []),
    ...(dropTarget && canDrop(dropTarget) ? [{ ids: ['lane.drop'] }] : []),
    ...(toasts.undoId !== null
      ? [{ ids: ['page.undo'], keep: true }]
      : armed
        ? [{ ids: ['page.undo'], label: t('Cancel the merge'), keep: true }]
        : []),
    { ids: ['page.leave'] },
    ...(all.length ? [{ ids: ['page.new'], keep: true }] : []),
    { ids: ['palette.open'], keep: true },
  ]);

  let keysOpen = $state(false);

  function onkeydown(e: KeyboardEvent): void {
    touch();
    if (e.key === '?' && !e.defaultPrevented && isListKey(e, contextFromEvent(e))) {
      e.preventDefault();
      keysOpen = true;
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.target !== listbox) return;
    if (e.key !== 'ArrowRight' || !cur) return;
    const l = view.find((x) => rowsOf(x).includes(cur));
    if (l?.done.length) expanded.add(l.key);
    e.preventDefault();
  }

  const branchOf = (l: Lane) => (l.project?.repos.find((r) => r.primary) ?? l.project?.repos[0])?.base;
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="k-listpane home"
  data-page
  data-testid="home-pane"
  bind:this={root}
  use:onStop={stopSelected}
  tabindex="-1"
  onfocus={focusPane}
  {onkeydown}
  onfocusin={() => !mounting && hold()}
  onfocusout={(e) => {
    if (!over && !root?.contains(e.relatedTarget as Node | null)) release();
  }}
  onpointerenter={() => {
    over = true;
    touch();
  }}
  onpointerleave={() => {
    over = false;
    if (!root?.contains(document.activeElement)) release();
  }}
>
  <p class="k-visually-hidden" aria-live="polite">{announce}</p>
  {#if all.length || idle}
    <h1 class="headline k-type-status" data-testid="home-headline">
      {#if !queued}<span class="calm">{t('Nothing needs you.') + ' '}</span>{/if}
      {#if !all.length}<span>{idlePhrase(idle)}</span>{/if}
      {#each headline as p, i (p.bucket)}
        <button
          type="button"
          data-bucket={p.bucket}
          aria-pressed={home.filter === p.bucket}
          onclick={() => (home.filter = home.filter === p.bucket ? null : p.bucket)}
          >{p.text}<span aria-hidden="true">{i === headline.length - 1 ? '.' : ','}</span></button
        >
      {/each}
    </h1>
  {/if}
  {#if !firstRun}
    <aside class="side" data-testid="home-side">
      <SinceYouLooked bind:this={since} {shown} />
      <section class="new-work-panel" data-testid="home-new-work-panel" aria-labelledby="home-new-work-title">
        <h2 id="home-new-work-title">{t('New work')}</h2>
        <NewWorkForm bind:this={panel} prefix="home-capture" panel onescape={focusPane} />
      </section>
      {@render projectsSection(false)}
    </aside>
  {/if}
  <div
    class="list"
    class:toasted={toasts.list.length > 0}
    style:--home-toasts="{toasts.height}px"
    style:--home-word={wordWidth === undefined ? undefined : `${wordWidth + 1}px`}
    data-testid="home-list"
    bind:this={list}
  >
    {#if toasts.list.length}
      <div class="word-sizer" aria-hidden="true" bind:offsetWidth={wordWidth}>
        {#each words as w (w)}<span data-word={t(w)}></span>{/each}
      </div>
    {/if}
    <DecisionPanel
      bind:this={decision}
      {rows}
      {slot}
      now={clock.now}
      {shown}
      onleave={() => {
        home.selId = null;
        focusPane();
      }}
      oncurrent={(id) => {
        panelId = id;
        void tick().then(fit);
      }}
      onstep={(id) => void showRow(id)}
    />
    {#if firstRun}
      <div class="first-run">
        <EmptyState
          icon={ICON_FOR.project}
          title={t('Add a project to start.')}
          body={t('Pick a folder with a git repository. Kelta finds its repos and remotes.')}
        >
          {#snippet actions()}
            <Button onclick={() => ui.openSheet('project_new')}>{t('Add project...')}</Button>
            <Button onclick={() => void dispatch('claude.setup')}>{t('Set up with Claude')}</Button>
          {/snippet}
        </EmptyState>
      </div>
    {:else if all.length === 0}
      <div class="new-work">
        <Button
          variant="primary"
          chord={captureChord ?? undefined}
          data-testid="home-new-work"
          onclick={() => void dispatch('capture.open')}>{t('New work')}</Button
        >
      </div>
    {/if}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      class="lanes"
      role={listed ? 'listbox' : undefined}
      tabindex={listed ? 0 : undefined}
      data-page
      data-testid="home-listbox"
      bind:this={listbox}
      aria-label={listed ? t('Home') : undefined}
      aria-activedescendant={cur ? `home-row-${cur.id}` : undefined}
    >
      {#each view as lane (lane.key)}
        <section
          class="lane"
          role="group"
          data-testid="home-lane"
          data-project={lane.key}
          aria-label={lane.project?.name ?? t('No project')}
        >
          <div class="head" data-testid="home-lane-head" data-project={lane.key}>
            <LineTrunk color={lane.project?.color} variant="head" end={!rowsOf(lane).length} />
            <span class="name">{lane.project?.name ?? t('No project')}</span>
            {#if branchOf(lane)}<span class="branch">{branchOf(lane)}</span>{/if}
            <span class="words">{lane.words}</span>
          </div>
          {#each lane.plain as row, i (row.id)}
            {@render laneRow(row, lane.plain, i)}
          {/each}
          {#each lane.groups as g (g.key)}
            {@const pitch = stationPitch(g.phases.length, compact.current)}
            {@const width = pitch || 2 * trackBox(compact.current).x0}
            <div data-testid="home-group" data-workflow={g.workflow}>
              <div class="group-head" data-testid="home-group-head" aria-hidden="true">
                <LineTrunk color={lane.project?.color} variant="through" />
                <span class="workflow"
                  >{g.workflow}{#if g.running}<span class="running">
                      · {tn('{n} running', '{n} running', g.running)}</span
                    >{/if}</span
                >
                <span class="steps"
                  >{#each g.phases as step, k (k)}<span
                      class="step"
                      title={step}
                      style:left="{stationX(k, g.phases.length, compact.current) - width / 2}px"
                      style:width="{width}px">{step}</span
                    >{/each}</span
                >
              </div>
              {#each g.open as row, i (row.id)}
                {@render laneRow(row, g.open, i)}
              {/each}
            </div>
          {/each}
          {#if lane.done.length}
            <button
              type="button"
              role="option"
              tabindex="-1"
              class="fold"
              data-testid="home-fold"
              aria-selected="false"
              aria-label={doneShown(lane)
                ? t('{label}, shown', { label: foldLabel(lane) })
                : t('{label}, hidden', { label: foldLabel(lane) })}
              onclick={() => {
                if (home.filter === 'done') return; // already shown
                if (!expanded.delete(lane.key)) expanded.add(lane.key);
              }}
            >
              <LineTrunk color={lane.project?.color} variant="through" />
              {foldLabel(lane)}
              <Icon name={doneShown(lane) ? 'chevron-down' : 'chevron-right'} size={14} />
            </button>
            {#if doneShown(lane)}
              {#each lane.done as row, i (row.id)}
                {@render laneRow(row, lane.done, i)}
              {/each}
            {/if}
          {/if}
        </section>
      {/each}
    </div>
    {#if !all.length}
      <div class="specimen" data-testid="home-specimen">
        <div aria-hidden="true">
          <div class="head">
            <LineTrunk color={null} variant="head" />
            <span class="name">{t('Project')}</span>
          </div>
          <div class="sample" style:--trunk-end="4">
            <LineTrunk color={null} />
            <span class="title">{t('Your first piece of work')}</span>
          </div>
        </div>
        <p class="hint">{t("Work you start shows up here, on its project's line.")}</p>
      </div>
    {/if}
    {#if !firstRun}{@render projectsSection(true)}{/if}
  </div>
  <div class="foot"><KeyFooter keys={footer} /></div>
</div>

{#snippet projectsSection(below: boolean)}
  {@const heading = below ? 'home-projects-below-title' : 'home-projects-title'}
  <section
    class="projects"
    class:below
    data-testid={below ? 'home-projects-below' : 'home-projects'}
    aria-labelledby={heading}
  >
    <h2 id={heading}>{t('Projects')}</h2>
    <ul>
      {#each own as p (p.id)}
        <li data-testid="home-project" data-project={p.id}>
          <LineSwatch color={p.color} />
          <span class="pname" title={p.name}>{p.name}</span>
          <IconButton
            size="sm"
            icon={ICON_FOR.new}
            label={t('New work in {project}', { project: p.name })}
            onclick={() => (below ? startIn(p.id) : panel?.startIn(p.id))}
          />
          <IconButton
            size="sm"
            icon={ICON_FOR.claude}
            label={t('Claude in {project}', { project: p.name })}
            disabled={starting.has(`${p.id}\nclaude`)}
            onclick={() => void begin(p, 'claude')}
          />
          <IconButton
            size="sm"
            icon={ICON_FOR.shell}
            label={t('Terminal in {project}', { project: p.name })}
            disabled={starting.has(`${p.id}\nshell`)}
            onclick={() => void begin(p, 'shell')}
          />
        </li>
      {/each}
    </ul>
    <button type="button" class="k-link" onclick={() => ui.openSheet('project_new')}
      >{t('Add project...')}</button
    >
  </section>
{/snippet}

{#snippet laneRow(row: HomeRow, list: HomeRow[], i: number)}
  {@const launcher = launcherOf(row)}
  <LaneRow
    {row}
    {launcher}
    nest={launcher
      ? { first: list[i - 1]?.launcher !== row.launcher, last: list[i + 1]?.launcher !== row.launcher }
      : undefined}
    selected={cur?.id === row.id}
    target={row.id === panelId}
    time={row.id.startsWith('tab:') ? '' : stateTime(clock.now - row.at)}
    confirm={inlineConfirm.pending === row.id ? dropQuestion(row) : null}
    onselect={() => {
      inlineConfirm.cancel();
      home.selId = row.id;
      listbox?.focus({ preventScroll: true });
    }}
    onopen={() => open(row)}
  />
{/snippet}

{#if keysOpen}
  <ListKeys
    hints={homeKeys()}
    globals={pageGlobals(true)}
    onclose={() => {
      keysOpen = false;
      focusPane();
    }}
  />
{/if}

<style>
  .home {
    --home-cols: 24px minmax(0, var(--k-w-lane-title)) var(--k-w-lane-track) minmax(0, 1fr)
      var(--k-w-lane-time);
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
  }
  .headline {
    grid-row: 1;
    margin: var(--k-s3) var(--k-s4);
  }
  .headline button {
    border: 0;
    padding: 0;
    margin-right: 0.3em;
    background: transparent;
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  .headline button:hover {
    color: var(--ink-1);
  }
  .headline button:focus-visible,
  .fold:focus-visible {
    outline-offset: -2px;
  }
  .headline :is([data-bucket='needs'], [data-bucket='turn'], [data-bucket='review']) {
    color: var(--signal-text);
  }
  .headline [data-bucket='failed'] {
    color: var(--fail);
  }
  .headline:has([aria-pressed='true']) button:not([aria-pressed='true']) {
    color: var(--ink-3);
  }
  .lanes {
    outline: none;
  }
  .home:focus-visible {
    box-shadow: none;
  }
  .lanes:focus-visible:not(:has(:global(.row.selected))) {
    box-shadow: inset 0 0 0 2px var(--k-focus);
  }
  .lanes:focus-visible :global(.row.selected) {
    box-shadow:
      inset 3px 0 0 var(--ink-1),
      inset 0 0 0 2px var(--k-focus);
  }
  @media (forced-colors: active) {
    .lanes:focus-visible {
      outline: 2px solid Highlight;
      outline-offset: -2px;
    }
    .home:focus-visible {
      outline: none;
    }
  }
  .list {
    grid-row: 3;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-gutter: stable;
    padding: 0 var(--k-s3);
  }
  .list.toasted {
    padding-right: calc(var(--k-w-toast) + var(--k-space-5) + var(--k-s3));
  }
  .group-head {
    display: grid;
    grid-template-columns: var(--home-cols);
    align-items: center;
    height: var(--k-h-lane);
    border-bottom: 1px solid var(--rule-1);
  }
  .workflow {
    grid-column: 2;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 var(--k-s3) 0 var(--k-s1);
    font: var(--type-meta);
    font-weight: 600;
    color: var(--ink-2);
  }
  .running {
    font-weight: 400;
    color: var(--ink-3);
  }
  .steps {
    position: relative;
    align-self: stretch;
    font: var(--type-station);
    color: var(--ink-3);
  }
  .step {
    position: absolute;
    top: 0;
    overflow: hidden;
    line-height: calc(var(--k-h-lane) - 1px);
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .lane {
    margin-bottom: 12px;
  }
  @media (max-height: 699px), (max-width: 1099px) {
    .headline {
      --k-type-status: var(--type-title);
      margin: var(--k-s1) var(--k-s4);
    }
    .calm {
      display: none;
    }
    .lane {
      margin-bottom: var(--k-s2);
    }
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    height: var(--k-h-lane);
    border-bottom: 1px solid var(--rule-1);
    white-space: nowrap;
  }
  .new-work {
    padding: var(--k-space-4) var(--k-space-6);
  }
  .side {
    grid-row: 2;
    grid-column: 1;
    display: flex;
    flex-direction: column;
  }
  .new-work-panel,
  .projects:not(.below) {
    display: none;
  }
  .side h2,
  .projects h2 {
    display: flex;
    align-items: center;
    height: 28px;
    margin: 0;
    font: var(--type-lane);
    font-weight: 700;
    color: var(--ink-1);
  }
  .new-work-panel h2 {
    margin-bottom: var(--k-s2);
  }
  .projects ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .projects li {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    height: 28px;
    border-bottom: 1px solid var(--rule-1);
  }
  .pname {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: var(--type-lane);
  }
  .projects li :global(.k-icon-button) {
    flex: none;
    color: var(--ink-3);
  }
  .projects li :global(.k-icon-button:is(:hover, :focus-visible)) {
    color: var(--ink-1);
  }
  .projects > .k-link {
    margin-top: var(--k-s2);
  }
  .projects.below {
    margin-top: var(--k-s6);
    padding-left: 24px;
  }
  .specimen {
    margin-top: var(--k-s6);
    color: var(--ink-3);
  }
  .specimen .head,
  .sample {
    border-bottom: 1px dashed var(--rule-2);
  }
  .sample {
    display: grid;
    grid-template-columns: var(--home-cols);
    grid-template-rows: minmax(0, 1fr) var(--k-h-lane);
    height: var(--k-h-lane-row);
  }
  .sample .title {
    grid-row: 1;
    grid-column: 2 / 4;
    align-self: end;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 var(--k-s3) 0 var(--k-s1);
    font: var(--type-lane);
  }
  .hint {
    margin: var(--k-s2) 0 var(--k-s4) 24px;
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font: var(--type-lane);
    font-weight: 700;
  }
  .branch {
    flex: none;
    font: var(--type-code);
    color: var(--ink-3);
  }
  .words {
    margin-left: auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    padding-right: var(--k-s2);
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .fold {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    width: 100%;
    height: var(--k-h-lane);
    padding: 0;
    border: 0;
    border-bottom: 1px solid var(--rule-1);
    background: transparent;
    color: var(--ink-2);
    font: var(--type-meta);
  }
  .fold:hover {
    background: var(--k-bg-hover);
  }
  @container (min-width: 1280px) {
    .side {
      grid-row: 1 / 4;
      grid-column: 2;
      width: 332px;
      min-height: 0;
      overflow-y: auto;
      gap: var(--k-s5);
      padding: var(--k-s3) var(--k-s4) var(--k-s3) 0;
    }
    .new-work-panel,
    .projects:not(.below) {
      display: block;
    }
    .projects.below {
      display: none;
    }
  }
  .word-sizer {
    position: absolute;
    visibility: hidden;
    display: grid;
    width: max-content;
    font: var(--type-body);
    font-weight: 600;
  }
  .word-sizer span::after {
    content: attr(data-word);
  }
  @container (min-width: 701px) {
    .list.toasted {
      --home-cols: 24px minmax(0, var(--k-w-lane-title)) var(--k-w-lane-track)
        minmax(
          min(
            var(--home-word, 96px) + var(--k-s4),
            100% - 64px - var(--k-w-lane-track) - var(--k-w-lane-time)
          ),
          1fr
        )
        var(--k-w-lane-time);
    }
  }
  @container (max-width: 700px) {
    .list {
      --home-cols: 24px minmax(0, 1fr) var(--k-w-lane-track) minmax(96px, 1fr) 64px;
    }
    .list.toasted {
      margin-bottom: calc(var(--home-toasts) + 2 * var(--k-s3));
      padding-right: var(--k-s3);
    }
    .specimen {
      --home-cols: 24px minmax(0, 1fr) var(--k-w-lane-track);
    }
  }
  .foot {
    grid-row: 4;
    grid-column: 1 / -1;
  }
</style>
