<script lang="ts">
  import { tick, untrack } from 'svelte';

  import { tabHeaderRegistry, type AnyComponent, type PaneProps } from '$app/registry';
  import { dispatch } from '$lib/actions';
  import type { WorkflowRunDetail } from '$lib/gen';
  import { formatDate, t } from '$lib/i18n/index.svelte';
  import { workflowRunDetail } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { STATE_MARK, STATE_WORD } from '$lib/state';
  import { contextFromEvent, isListKey } from '$lib/keys/manager';
  import { allPanes } from '$lib/layout';
  import { GLOBAL, projects, ui, work, workflowRuns } from '$lib/stores';
  import { Button, DURATION, EmptyState, InlineConfirm, LineSwatch, morph, Tabs } from '$lib/ui';
  import ClaudeAnswer from '$lib/ui/ClaudeAnswer.svelte';
  import { confirmSentence } from '$lib/ui/InlineConfirm.svelte';
  import { ICON_FOR } from '$lib/ui/icons';
  import { narrow } from '$lib/ui/density';
  import { stateClock } from '$lib/ui/stateClock.svelte';

  import { inlineConfirm } from '../../shell/confirm.svelte';
  import { hud } from '../../shell/hud.svelte';
  import { lazyComponents } from '../../shell/lazy.svelte';
  import KeyFooter, { type FooterKey } from '../../shell/KeyFooter.svelte';
  import { chordFor, tip } from '../../shell/labels';
  import { flushJump, navStep } from '../../shell/jumplist';
  import { openView } from '../../shell/nav';
  import { pageKeys } from '../../shell/pageKeys';
  import Workspace from '../../shell/Workspace.svelte';
  import { anchorOf, canStopRow, stopRow } from '../../shell/stop.svelte';
  import { detailOf, shownState, stateTime, statusOf, trackOf, wordOf } from '../home/lanes';
  import {
    bareWork,
    canDrop,
    decisions,
    dropBlocked,
    dropQuestion,
    dropRow,
    homeRows,
    isRunRow,
    openRow,
    shownRows,
    tabOfRow,
    waitingOf,
    type BaseRow,
  } from '../home/rows';
  import { ciGlyph } from '../work/common';
  import { runWorkAction } from '../work/actions';
  import { prOf } from '../work/live';
  import { info } from '../work/info.svelte';
  import { onStop } from '../work/ui.svelte';
  import { pageGlobals, sessionKeys } from '../work/shared/keymap';
  import ListKeys from '../work/shared/ListKeys.svelte';
  import ClaudeTasks from '../work/story/ClaudeTasks.svelte';
  import Log from '../work/story/Log.svelte';
  import PullRequest from '../work/story/PullRequest.svelte';
  import Section from '../work/story/Section.svelte';
  import ClaudeCentre from './ClaudeCentre.svelte';
  import DiffView from './DiffView.svelte';
  import FailedCentre from './FailedCentre.svelte';
  import PlainAside from './PlainAside.svelte';
  import PlainRail from './PlainRail.svelte';
  import { changeText } from './plain';
  import { lastMessage, openPage, retryLabel, stations } from './page';
  import { draftFor, reviewing, reviewKeys, shipBlock } from './review.svelte';
  import RunAside from './RunAside.svelte';
  import RunCentre from './RunCentre.svelte';
  import RunRail from './RunRail.svelte';
  import { lastOf, openLink, startedAt, stepNotes } from './run';
  import ShipPanel from './ShipPanel.svelte';
  import { paused, pause, redirecting, resume, settle } from './plainSteer.svelte';
  import SteerField from './SteerField.svelte';
  import { endSteer, pendingOf, steerUi } from './steer.svelte';
  import { successorOf } from './steer';
  import StripMap from './StripMap.svelte';
  import WaitingCentre from './WaitingCentre.svelte';
  import YourTurn from './YourTurn.svelte';

  let { content, tabId, visible, focused }: PaneProps<'work_item'> = $props();

  const held = $state<Record<string, string>>({});
  const shown = $derived(shownRows(Date.now()));
  const runId = $derived(held[content.id] ?? content.id);
  const row = $derived.by(() => {
    const mine = (rows: BaseRow[]) => {
      const own = rows.find((r) => r.id === content.id);
      const follows = !own || isRunRow(own) || own.state === 'finished';
      const id = follows ? runId : content.id;
      return (
        (follows ? rows.find((r) => r.run?.run_id === held[content.id] && isRunRow(r)) : undefined) ??
        rows.find((r) => r.id === content.id && !!r.run) ??
        rows.find((r) => r.run?.run_id === id) ??
        rows.find((r) => r.id === content.id || r.item?.id === content.id)
      );
    };
    return mine(shown) ?? mine(homeRows(Date.now(), true)) ?? null;
  });
  const place = $derived(row ? tabOfRow(row) : null);
  const tab = $derived(place?.tab ?? null);
  const paneCount = $derived(
    tab ? allPanes(tab.root).filter((p) => p.content.kind !== 'work_item').length : 0,
  );
  const onlyPanes = $derived(!!row && row.terminal != null);
  const hasPanes = $derived(paneCount > 0);
  const item = $derived(row?.item ?? work.get(content.id) ?? null);
  const session = $derived(row?.session ?? null);
  const run = $derived(row?.run ?? null);
  const runOwn = $derived(row && run && isRunRow(row) ? run : null);
  const runKey = $derived(
    runOwn
      ? [
          runOwn.session_uuid,
          runOwn.run_id,
          runOwn.last_activity_ms,
          runOwn.status ?? '',
          runOwn.outcome,
        ].join('|')
      : null,
  );
  let fetched = $state<{ detail: WorkflowRunDetail } | { id: string; error: string } | null>(null);
  const runDetail = $derived(
    fetched && 'detail' in fetched && fetched.detail.run.run_id === runOwn?.run_id ? fetched.detail : null,
  );
  const runError = $derived(
    fetched && 'error' in fetched && fetched.id === runOwn?.run_id ? fetched.error : null,
  );
  const worktree = $derived(runDetail ? (lastOf(runDetail.facts, 'worktree')?.fact ?? null) : null);
  const subjectUrl = $derived(runDetail ? (lastOf(runDetail.facts, 'subject')?.fact.url ?? null) : null);
  const project = $derived(row?.project ?? (item ? projects.byId(item.project_id) : null));
  const title = $derived(
    row
      ? [row.key, row.title].filter(Boolean).join(' ')
      : (item?.title ?? item?.ticket?.key ?? item?.branch ?? ''),
  );
  const branch = $derived(
    item?.branch ??
      row?.outside?.branch ??
      worktree?.branch ??
      worktree?.path?.split('/').findLast(Boolean) ??
      null,
  );
  const phase = $derived(row ? shownState(row) : 'working');
  const turn = $derived(phase === 'turn');
  const steer = $derived(!!session?.claude && phase !== 'failed' && phase !== 'finished');
  const detail = $derived(
    row && phase !== 'failed'
      ? (detailOf(row) ?? (runOwn && runOwn.phase !== 'Other' ? runOwn.phase : null) ?? null)
      : null,
  );
  const wordKey = $derived(row ? wordOf(row) : STATE_WORD[phase]);
  const word = $derived(wordKey ? t(wordKey) : '');
  const plainStatus = $derived(statusOf(word, detail, item));
  const clock = stateClock(() => (row ? [[row.id, row.state, row.since] as const] : []), undefined, 60_000);
  const inState = $derived(row ? stateTime(clock.now - row.since) : null);
  const said = $derived(lastMessage(item?.claude_message, session?.claude?.preview));
  const tasks = $derived(session?.claude?.tasks ?? []);
  const doneTask = $derived(tasks.findLast((k) => k.state === 'completed')?.title ?? '');
  const pr = $derived(item ? prOf(item) : null);
  const prNum = $derived(
    pr?.ref.number ?? item?.pr_url?.match(/\/(\d+)\/?$/)?.[1] ?? run?.review?.number ?? null,
  );
  const ci = $derived(pr?.ci ? ciGlyph(pr.ci).label : null);
  const shape = $derived({ state: phase, run, item });
  const strip = $derived(row || item ? stations(shape) : []);
  const line = $derived(trackOf(shape)?.state ?? 'working');
  const hhmm = (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit' });
  const passed = $derived(stepNotes(strip, runDetail?.steps ?? []));
  const notes = $derived(
    strip.map((s, i) =>
      [
        (s.state === 'now' || s.state === 'failed') && row
          ? t('Since {time}', { time: hhmm(row.since) })
          : null,
        passed[i] ?? status,
        i === 0 && (run?.started_at_ms ?? row?.started)
          ? t('started {time}', { time: hhmm((run?.started_at_ms ?? row?.started)!) })
          : null,
      ]
        .filter(Boolean)
        .join(', '),
    ),
  );
  const stoppable = $derived(!!row && canStopRow(row));
  const unslotted = $derived(row ? waitingOf(row) : null);
  const noTerminal = $derived(!!row && bareWork(row) && !hasPanes);

  const droppable = $derived(!!row && canDrop(row));
  const queue = $derived(decisions());
  const after = $derived(queue[(queue.findIndex((r) => r.id === row?.id) + 1) % queue.length]);
  const nextDecision = $derived(after && after.id !== row?.id ? after : null);
  const dropChord = $derived(chordFor('lane.drop') ?? 'mod+backspace');
  const confirming = $derived(!!row && inlineConfirm.pending === row.id && phase !== 'failed');

  const review = $derived(reviewing(item, phase));
  const answering = $derived(row?.state === 'needs' || row?.state === 'working');
  const toShip = $derived(review && row?.state !== 'needs');
  const shippable = $derived(!!item && !pr && !item.pr_url);
  const plain = $derived(steer && !!session && !runOwn && !review);
  const redirected = $derived(!!session && redirecting.has(session.id));
  const steering = $derived(plain && (phase === 'working' || phase === 'stalled' || redirected));
  const waiting = $derived(plain && !redirected && (phase === 'turn' || phase === 'needs'));
  const isPaused = $derived(!!session && paused.has(session.id));
  const kelta = $derived(!!session?.claude && !session.claude.host && !runOwn && !review);
  const pageKey = $derived(session ? `${content.id}|${session.id}` : null);
  let kept = $state<string | null>(null);
  const inPlace = $derived(
    kelta &&
      pageKey !== null &&
      hasPanes &&
      ((session?.lifecycle === 'live' && phase !== 'failed') || kept === pageKey),
  );
  const parked = $derived(kelta && !inPlace && session?.lifecycle === 'dormant');
  let forced = $state(false);
  let inTerm = $state(untrack(() => onlyPanes));
  const showPanes = $derived(hasPanes && (onlyPanes || inPlace || forced));
  const infoOpen = $derived(!!tab && info.isOpen(tab.id));
  const fold = $derived(
    narrow.current || (showPanes && !onlyPanes && !tab?.detached && (paneCount >= 2 || infoOpen)),
  );
  $effect(() => {
    if (tabId !== GLOBAL || !ui.pageTerm || !hasPanes) return;
    untrack(() => {
      pick = 'centre';
      forced = true;
      inTerm = true;
    });
    ui.pageTerm = false;
  });
  $effect(() => {
    if (tabId !== GLOBAL) return;
    ui.pagePanes = showPanes && !tab?.detached && (!fold || side === 'centre');
    return () => (ui.pagePanes = false);
  });
  const markRow = $derived.by(() => {
    if (!row) return null;
    const sid = tab?.focused_pane ? allPanes(tab.root).find((p) => p.id === tab.focused_pane) : null;
    const focusedSession = sid && sid.content.kind === 'terminal' ? sid.content.session_id : null;
    return row.terminal != null && focusedSession && shown.some((r) => r.id === focusedSession)
      ? focusedSession
      : row.id;
  });
  $effect(() => {
    if (tabId !== GLOBAL) return;
    ui.pageRow = markRow;
    return () => (ui.pageRow = null);
  });
  const status = $derived(inPlace && isPaused ? t('Paused') : plainStatus);
  const turnHeading = $derived(isPaused ? t('Paused') : word || t('Claude answered'));
  const announced = $derived(word || (waiting ? t('Claude answered') : ''));
  const turnNext = $derived(
    nextDecision
      ? [
          t('Next: {title}', { title: [nextDecision.key, nextDecision.title].filter(Boolean).join(' ') }),
          wordOf(nextDecision) ? t(wordOf(nextDecision)) : '',
        ]
          .filter(Boolean)
          .join(', ')
      : null,
  );
  const askedFor = $derived(steering || !!item?.ticket || !!session?.claude?.first_prompt?.trim());
  type Side = 'centre' | 'plan' | 'pr' | 'log' | 'run' | 'changes';
  let pick = $state<Side>('centre');
  const sides = $derived<{ id: Side; label: string }[]>([
    { id: 'centre', label: review ? t('Diff') : t('Session') },
    ...(runOwn ? [{ id: 'run' as const, label: t('Run') }] : []),
    ...(tasks.length ? [{ id: 'plan' as const, label: t("Claude's plan") }] : []),
    ...(plain ? [{ id: 'changes' as const, label: t('Tests and changes') }] : []),
    ...(item
      ? [
          { id: 'pr' as const, label: t('Pull request') },
          { id: 'log' as const, label: t('Log') },
        ]
      : []),
  ]);
  const side = $derived(sides.some((s) => s.id === pick) ? pick : 'centre');
  const here = $derived(visible && focused && (!fold || side === 'centre'));
  const centreKeys = $derived(
    phase === 'failed' && row && !showPanes
      ? noTerminal
        ? ['decision.choose.1']
        : ['decision.choose.1', 'decision.choose.2']
      : review && item
        ? reviewKeys(false)
            .slice(1)
            .flatMap((k) => k.ids)
        : [],
  );
  const draftId = $derived(item?.id ?? content.id);
  const draft = $derived(draftFor(draftId));
  let ship = $state<ReturnType<typeof ShipPanel>>();

  let replying = $state(false);
  let quote = $state('');
  let root = $state<HTMLElement>();
  let typing = $state(false);
  let keysOpen = $state(false);

  $effect(() => {
    if (inPlace) kept = pageKey;
  });
  $effect(() => {
    if (row?.run) held[content.id] = row.run.run_id;
  });
  $effect(() => {
    const prev = runId;
    const waiting = pendingOf(prev);
    if (!waiting || waiting.control === 'pause') return;
    const next = successorOf(workflowRuns.list, waiting);
    if (!next) return;
    held[content.id] = next.run_id;
    endSteer(prev);
  });
  $effect(() => {
    if (visible) return workflowRuns.watch();
  });
  $effect(() => {
    if (!runKey) return;
    const own = untrack(() => runOwn);
    if (!own) return;
    let current = true;
    workflowRunDetail({ session_uuid: own.session_uuid, run_id: own.run_id })
      .then((detail) => {
        if (current && detail.run.run_id === own.run_id) fetched = { detail };
      })
      .catch((err: unknown) => {
        if (current) fetched = { id: own.run_id, error: toIpcError('workflow_run_detail', err).message };
      });
    return () => (current = false);
  });
  $effect(() => {
    if (focused && root && !untrack(() => inTerm) && !root.contains(document.activeElement))
      root.focus({ preventScroll: true });
  });
  const unfocusable = $derived.by(() => {
    if (!onlyPanes || !tab) return null;
    const p = allPanes(tab.root).find((x) => x.id === tab.focused_pane) ?? allPanes(tab.root)[0];
    return tab.detached || p?.content.kind !== 'terminal' ? `${row?.id}` : null;
  });
  $effect(() => {
    if (unfocusable && focused && root && !root.contains(document.activeElement))
      root.focus({ preventScroll: true });
  });
  const headerItem = $derived(tabId === GLOBAL ? (tab?.work_item_id ?? item?.id ?? null) : null);
  const headerProject = $derived(place?.project ?? item?.project_id ?? null);
  const Header = $derived(lazyComponents.get('tabheader:work').component as AnyComponent | null);
  $effect(() => {
    if (headerItem) lazyComponents.ensure('tabheader:work', tabHeaderRegistry.work);
  });
  let shownId: string | undefined;
  $effect.pre(() => {
    const previous = shownId;
    shownId = content.id;
    if (previous === undefined || previous === content.id) return;
    untrack(() => {
      replying = false;
      keysOpen = false;
      quote = '';
      kept = null;
      forced = false;
      inTerm = onlyPanes;
      if (focused && root?.contains(document.activeElement)) root.focus({ preventScroll: true });
    });
  });
  $effect(() => {
    void review;
    untrack(() => {
      if (focused && !inTerm && document.activeElement === document.body)
        root?.focus({ preventScroll: true });
    });
  });
  $effect(() => {
    const id = session?.id;
    const working = phase === 'working';
    if (id) untrack(() => settle(id, working));
  });
  $effect(() => {
    void waiting;
    if (untrack(() => plain && item)) void work.refreshStatus();
  });
  function resumeHere(): void {
    pick = 'centre';
    kept = pageKey;
    inTerm = true;
  }
  async function reply(text = ''): Promise<void> {
    pick = 'centre';
    if (parked) return resumeHere();
    if (inPlace && !steering) {
      inTerm = true;
      return;
    }
    quote = text;
    if (!steer) replying = true;
    await tick();
    const field = root?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      steering ? '[data-testid="steer-field"]' : '[data-testid="claude-reply"]',
    );
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }
  function openTerminal(): void {
    if (parked) resumeHere();
    else if (hasPanes) {
      pick = 'centre';
      forced = true;
      inTerm = true;
    } else if (row && !noTerminal) void openRow(row, true);
  }
  function hideTerminal(): void {
    forced = false;
    inTerm = false;
    root?.focus({ preventScroll: true });
  }
  async function leave(): Promise<void> {
    if (!(row?.session || row?.item || row?.run)) {
      flushJump();
      if (navStep(-1)) return;
    }
    back();
  }
  function back(): void {
    const id = row?.id;
    morph(
      root?.querySelector<SVGElement>('[data-testid="strip-map"] svg'),
      async () => {
        openView('overview', id);
        await tick();
      },
      `#home-row-${CSS.escape(id ?? '')} [data-testid="line-track"]`,
      DURATION.close,
    );
  }
  function leaveReply(): void {
    replying = false;
    root?.focus();
  }
  function drop(): void {
    if (!row) return;
    const why = dropBlocked(row);
    if (why) hud.show(why);
    else if (inlineConfirm.press(row.id)) {
      dropRow(row);
      if (tabId === GLOBAL) back();
    }
  }
  $effect(() => {
    if (!visible || !focused) return;
    const off = pageKeys({
      'page.leave': () => {
        if (steerUi.close) steerUi.close();
        else if (inlineConfirm.pending) inlineConfirm.cancel();
        else if (forced && !inPlace && !onlyPanes) hideTerminal();
        else if (tabId === GLOBAL) void leave();
      },
      'page.terminal': () => {
        openTerminal();
      },
      'lane.reply': () => {
        if (toShip) ship?.request();
        else if (session) void reply();
      },
      'lane.drop': drop,
      ...(showPanes ? { 'page.focus': () => root?.focus() } : {}),
      'page.ship': () => {
        if (shippable && item) void runWorkAction('ship', item);
      },
      'page.pause': () => {
        if (!session) return;
        if (isPaused) void resume(session.id);
        else if (steering) void pause(session.id);
      },
      ...(plain && item ? { 'lane.diff': () => void runWorkAction('review_diff', item) } : {}),
      'decision.next': () => {
        if (!nextDecision) return;
        if (tabId === GLOBAL) openPage(nextDecision);
        else void openRow(nextDecision);
      },
    });
    return () => {
      off();
      inlineConfirm.cancel();
    };
  });

  $effect(() => {
    if (here || !visible || !focused) return;
    const off = pageKeys(
      Object.fromEntries(
        centreKeys.map((id) => [
          id,
          async () => {
            off();
            pick = 'centre';
            await tick();
            await dispatch(id);
          },
        ]),
      ),
    );
    return off;
  });

  const fieldKeys = $derived<FooterKey[]>(
    steering
      ? [
          { ids: [], chords: ['enter'], label: t('Send note'), keep: true },
          { ids: [], chords: ['mod+enter'], label: t('Redirect'), keep: true },
          { ids: [], chords: ['shift+enter'], label: t('New line') },
          { ids: [], chords: ['escape'], label: t('Leave the field, draft kept'), keep: true },
        ]
      : [
          { ids: [], chords: ['enter'], label: t('Send'), keep: true },
          { ids: [], chords: ['escape'], label: t('Leave the field, draft kept'), keep: true },
        ],
  );
  const footer = $derived<FooterKey[]>(
    onlyPanes
      ? [
          { ids: ['page.focus'], keep: true },
          { ids: ['pane.split_right'] },
          { ids: ['pane.close'] },
          { ids: ['palette.open'], keep: true },
        ]
      : inTerm && showPanes
        ? [
            { ids: ['page.focus'], keep: true },
            { ids: ['overview.open'], label: t('Back to Home') },
            { ids: ['terminal.search'] },
            { ids: ['palette.open'], keep: true },
          ]
        : typing && plain
          ? fieldKeys
          : [
              ...(phase === 'failed' && row && !showPanes
                ? [
                    { ids: ['decision.choose.1'], label: retryLabel(row), keep: true },
                    ...(noTerminal ? [] : [{ ids: ['decision.choose.2'], label: t('Open terminal') }]),
                  ]
                : []),
              ...(review ? reviewKeys(!!item?.auto_finish, !item || !shipBlock(item)) : []),
              ...(session || toShip
                ? [{ ids: ['lane.reply'], label: toShip ? t('Request changes') : undefined, keep: true }]
                : []),
              ...(shippable
                ? [{ ids: ['page.ship'], label: waiting ? t('Looks done, open review') : undefined }]
                : []),
              ...(steering || isPaused
                ? [{ ids: ['page.pause'], label: isPaused ? t('Continue') : t('Pause') }]
                : []),
              ...(waiting && item ? [{ ids: ['lane.diff'], label: t('Full diff') }] : []),
              ...(droppable ? [{ ids: ['lane.drop'] }] : []),
              ...(nextDecision ? [{ ids: ['decision.next'] }] : []),
              { ids: ['page.leave'], keep: true },
              ...(inPlace || parked || showPanes
                ? [{ ids: ['page.terminal'], label: parked ? t('Resume') : t('Focus terminal') }]
                : phase !== 'failed' && row && !noTerminal
                  ? [{ ids: ['page.terminal'] }]
                  : []),
              ...(stoppable ? [{ ids: ['session.stop'] }] : []),
              { ids: ['palette.open'], keep: true },
            ],
  );
</script>

{#snippet backButton()}
  <Button
    size="sm"
    variant="ghost"
    icon="arrow-left"
    aria-label={t('Back to Home')}
    title={tip(t('Back to Home'), 'page.leave')}
    data-testid="session-back"
    onclick={back}>{t('Home')}</Button
  >
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section
  class="session"
  class:empty={!row && !item}
  class:no-strip={!strip.length || onlyPanes}
  class:fold
  class:narrow={narrow.current}
  class:only={onlyPanes}
  class:steering={steering && !onlyPanes}
  data-page
  data-testid="session-page"
  data-id={row?.id ?? content.id}
  bind:this={root}
  use:onStop={() => !!row && stopRow(row, anchorOf(root?.querySelector('[data-testid="session-stop"]')))}
  tabindex="0"
  role="group"
  aria-label={title}
  onfocusin={(e) => {
    const target = e.target as Element;
    typing = target.matches('[data-testid="steer-field"], [data-testid="claude-reply"]');
    inTerm = !!target.closest('[data-terminal]');
  }}
  onfocusout={() => {
    typing = false;
    inTerm = false;
  }}
  onkeydown={(e) => {
    if (e.key !== '?' || e.defaultPrevented || !isListKey(e, contextFromEvent(e))) return;
    e.preventDefault();
    keysOpen = true;
  }}
>
  {#if row || item}
    <header class="head" data-testid="session-header">
      {#if tabId === GLOBAL}{@render backButton()}{/if}
      <div class="id">
        <h1 class="title k-type-display" data-testid="session-title" {title}>
          {#if subjectUrl && row?.key}<a
              class="key"
              href={subjectUrl}
              title={subjectUrl}
              onclick={(e) => openLink(e, subjectUrl)}>{row.key}</a
            >{row.title}{:else}{title}{/if}
        </h1>
        <p class="meta">
          {#if !onlyPanes}
            <span class="status" data-testid="session-status" data-mark={STATE_MARK[phase]}>{status}</span>
            {#if inState}<span class="held k-num" data-testid="session-time">{inState}</span>{/if}
          {/if}
          {#if project}
            <span class="project"><LineSwatch color={project.color} />{project.name}</span>
          {/if}
          {#if onlyPanes && row}
            <span class="held" data-testid="session-kind">{row.terminal}</span>
          {/if}
          {#if runOwn}
            <span class="held" data-testid="session-workflow"
              >{t('{workflow}, started {time}', {
                workflow: runOwn.workflow,
                time: startedAt(runOwn.started_at_ms),
              })}</span
            >
          {/if}
          {#if branch}
            <span class="branch" data-testid="session-branch" title={worktree?.path ?? branch}>{branch}</span>
          {/if}
        </p>
      </div>
      {#if steering && session && !onlyPanes}
        <SteerField
          {session}
          {stoppable}
          onterminal={inPlace ? undefined : openTerminal}
          onstop={(anchor) => row && stopRow(row, anchorOf(anchor))}
          onleave={leaveReply}
        />
      {/if}
      {#if !onlyPanes}
        <div class="actions">
          {#if confirming && row}<InlineConfirm question={dropQuestion(row)} chord={dropChord} />{/if}
          <span class="k-visually-hidden" aria-live="polite"
            >{confirming && row ? confirmSentence(dropQuestion(row), dropChord) : ''}</span
          >
          {#key content.id}
            <span class="k-visually-hidden" aria-live="polite" data-testid="session-announce"
              >{announced}</span
            >
            <span class="k-visually-hidden" aria-live="polite" data-testid="session-task-announce"
              >{doneTask && t('{label}: {why}', { label: doneTask, why: t('Completed') })}</span
            >
          {/key}
          {#if inPlace && session && isPaused}
            <Button
              size="sm"
              title={tip(t('Continue'), 'page.pause')}
              data-testid="session-continue"
              onclick={() => void resume(session.id)}>{t('Continue')}</Button
            >
          {/if}
          {#if inPlace && waiting && shippable && item}
            <Button size="sm" data-testid="session-ship-open" onclick={() => void runWorkAction('ship', item)}
              >{t('Looks done, open review')}</Button
            >
          {/if}
          {#if !steering && !inPlace}
            <Button
              size="sm"
              variant="ghost"
              icon={ICON_FOR.shell}
              title={tip(showPanes ? t('Hide terminal') : t('Open terminal'), 'page.terminal')}
              data-testid="session-terminal"
              disabled={!row || noTerminal}
              onclick={showPanes && forced ? hideTerminal : openTerminal}
              >{showPanes && forced ? t('Hide terminal') : t('Open terminal')}</Button
            >
          {/if}
          {#if !plain}
            <Button
              size="sm"
              variant="ghost"
              icon={ICON_FOR.send}
              title={tip(toShip ? t('Request changes') : t('Write to Claude'), 'lane.reply')}
              data-testid="session-reply"
              disabled={!session && !toShip}
              onclick={() => (toShip ? ship?.request() : void reply())}
              >{toShip ? t('Request changes') : t('Write to Claude')}</Button
            >
          {/if}
          {#if !steering}
            {#if stoppable || phase !== 'failed'}
              <Button
                size="sm"
                variant="ghost"
                icon={ICON_FOR.stop}
                title={tip(t('Stop'), 'session.stop')}
                data-testid="session-stop"
                disabled={!stoppable}
                onclick={(e) => row && stopRow(row, anchorOf(e.currentTarget))}>{t('Stop')}</Button
              >
            {/if}
          {/if}
        </div>
      {/if}
    </header>
    {#if strip.length && !onlyPanes}
      <StripMap color={project?.color} state={line} stations={strip} {notes} pr={prNum} {ci} />
    {/if}
    <div class="page-body">
      {#if headerItem && headerProject && Header}
        <Header projectId={headerProject} workItemId={headerItem} />
      {/if}
      {#if onlyPanes && place}
        <section class="centre terminal" data-testid="session-centre">
          <Workspace embedded projectId={place.project} tabId={place.tab.id} active={visible && focused} />
        </section>
      {:else}
        <div class="cols">
          {#if fold && sides.length > 1}
            <Tabs items={sides} bind:value={pick} label={t('Session')} />
          {/if}
          <section class="left" data-testid="session-left" hidden={fold && side === 'centre'}>
            {#if runOwn && runDetail && (!fold || side === 'run')}
              <RunRail detail={runDetail} run={runOwn} />
            {/if}
            {#if runOwn && runDetail && row && fold && side === 'run'}
              <RunAside detail={runDetail} run={runOwn} {row} />
            {/if}
            {#if runOwn && !runDetail && fold && side === 'run'}
              <p class="muted" data-testid="run-left-state">
                {runError ? t("Kelta can't read this run's files.") : t('Reading the run…')}
              </p>
            {/if}
            {#if tasks.length && (!fold || side === 'plan')}
              <Section
                title={t("Claude's plan")}
                icon={ICON_FOR.tasks}
                testid="session-tasks"
                open
                summary={t('{done} of {n} done', {
                  done: tasks.filter((k) => k.state === 'completed').length,
                  n: tasks.length,
                })}
              >
                <ClaudeTasks {tasks} testid="session-task-list" />
              </Section>
            {/if}
            {#if plain && session && (!fold || side === 'changes')}
              <PlainRail tests={session.claude?.tests ?? []} {item} changes={steering || fold || inPlace} />
            {/if}
            {#if item}
              {#if !fold || side === 'pr'}<PullRequest
                  {item}
                  open
                  lead={!review && (phase === 'turn' || phase === 'finished')}
                  merge={!review}
                />{/if}
              {#if !fold || side === 'log'}<Log {item} />{/if}
            {/if}
          </section>
          <section
            class="centre"
            class:terminal={showPanes}
            data-testid="session-centre"
            hidden={fold && side !== 'centre'}
          >
            {#if showPanes && place}
              <Workspace
                embedded
                projectId={place.project}
                tabId={place.tab.id}
                active={visible && focused && inTerm && (!fold || side === 'centre')}
              />
            {:else if parked}
              <h2 class="label">{t('Parked.')}</h2>
              <p class="said">{t('Resume it to keep working here.')}</p>
              <Button data-testid="session-resume" onclick={resumeHere}>{t('Resume')}</Button>
              {#if said}<p class="said" data-testid="session-said">{said}</p>{/if}
            {:else if unslotted && item}
              <WaitingCentre {item} onleave={() => tabId === GLOBAL && back()} />
            {:else if phase === 'failed' && row}
              <FailedCentre
                {row}
                detail={runDetail}
                keys={here}
                {noTerminal}
                onreply={(text) => void reply(text)}
                onterminal={openTerminal}
                onleave={() => tabId === GLOBAL && back()}
              />
            {:else if review && item}
              <DiffView {item} {draft} active={here} />
            {:else if !steer && said && !runOwn}
              <h2 class="label">{t("Claude's last message")}</h2>
              <p class="said" data-testid="session-said">{said}</p>
            {/if}
            {#if runOwn}
              <RunCentre detail={runDetail} error={runError} run={runOwn} />
            {/if}
            {#if !showPanes && !parked}
              {#key session?.id}
                {#if steering && session}
                  <ClaudeCentre
                    {session}
                    message={said}
                    working={phase === 'working'}
                    focus={false}
                    reply={false}
                    onleave={leaveReply}
                  />
                {:else if waiting && session}
                  <YourTurn
                    {session}
                    heading={turnHeading}
                    held={inState}
                    {said}
                    focus={here && phase === 'turn'}
                    paused={isPaused}
                    asks={phase === 'needs'}
                    changes={item ? changeText(item) : null}
                    next={turnNext}
                    onleave={leaveReply}
                    onsent={() => paused.delete(session.id)}
                    onresume={() => void resume(session.id)}
                    onship={shippable && item ? () => void runWorkAction('ship', item) : undefined}
                    onnext={() => dispatch('decision.next')}
                    onfull={item ? () => void runWorkAction('review_diff', item) : undefined}
                  />
                {:else if steer && session && (!review || answering)}
                  <ClaudeCentre
                    {session}
                    message={said}
                    working={phase === 'working'}
                    focus={here && turn}
                    onleave={leaveReply}
                  />
                {:else if replying && session}
                  <ClaudeAnswer {session} draft={quote} numbered={false} onleave={leaveReply} />
                {/if}
              {/key}
            {/if}
          </section>
          {#if review && item}
            <aside class="right" data-testid="session-ship">
              <ShipPanel bind:this={ship} {item} {project} {draft} active={visible && focused} />
            </aside>
          {:else if plain && askedFor && !fold}
            <aside class="right plain" aria-label={t('About this session')} data-testid="session-aside">
              <PlainAside
                ticket={item?.ticket ?? null}
                prompt={session?.claude?.first_prompt ?? null}
                key={row?.key ?? item?.ticket?.key ?? null}
                title={row?.title ?? ''}
                {steering}
              />
            </aside>
          {:else if runOwn && !fold}
            <aside class="right run" aria-label={t('Decisions and findings')} data-testid="run-aside">
              {#if runDetail && row}<RunAside detail={runDetail} run={runOwn} {row} />{/if}
            </aside>
          {/if}
        </div>
      {/if}
    </div>
    <KeyFooter keys={footer} />
  {:else}
    <EmptyState
      icon="git-branch"
      title={t('Work item not found')}
      body={t('It was finished and removed, or it belongs to another project.')}
      actions={tabId === GLOBAL ? backButton : undefined}
    />
  {/if}
</section>

{#if keysOpen}
  <ListKeys
    hints={sessionKeys({
      panes: showPanes,
      terminal: !!row && !noTerminal,
      session: !!session && !onlyPanes,
      reply: !!session && !showPanes && !parked,
      toShip,
      shippable,
      plain: plain && !!item,
      steering,
      review,
      failed: phase === 'failed' && !!row && !showPanes,
      droppable,
    })}
    globals={pageGlobals()}
    onclose={() => {
      keysOpen = false;
      root?.focus({ preventScroll: true });
    }}
  />
{/if}

<style>
  .session {
    display: grid;
    grid-template-rows: 72px var(--k-h-strip) minmax(0, 1fr) auto;
    height: 100%;
    min-height: 0;
    background: var(--ground);
    color: var(--ink-1);
  }

  .session:focus-visible {
    outline: none;
  }

  .session.no-strip {
    grid-template-rows: 72px minmax(0, 1fr) auto;
  }

  .session.steering {
    grid-template-rows: 112px var(--k-h-strip) minmax(0, 1fr) auto;
  }

  .session.steering.no-strip {
    grid-template-rows: 112px minmax(0, 1fr) auto;
  }

  .session.empty {
    grid-template-rows: minmax(0, 1fr);
  }

  .head > :global([data-testid='session-back']) {
    flex: none;
  }

  .head {
    display: flex;
    align-items: center;
    gap: var(--k-s5);
    padding: 0 var(--k-s5);
    min-width: 0;
  }

  .id {
    flex: 1;
    min-width: 0;
  }

  .title {
    margin: 0;
    font-size: 30px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .meta {
    display: flex;
    align-items: center;
    gap: var(--k-s3);
    margin: 0;
    min-width: 0;
    font: var(--type-body);
    color: var(--ink-2);
    white-space: nowrap;
  }

  .status {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
  }

  .status[data-mark='needs'] {
    color: var(--signal-text);
  }

  .status[data-mark='failed'] {
    color: var(--fail);
  }

  .held {
    flex: none;
    color: var(--ink-3);
  }

  .label {
    margin: 0 0 var(--k-s3);
    font: var(--type-meta);
    color: var(--ink-3);
  }

  .said {
    margin: 0 0 var(--k-s3);
    max-width: 720px;
    font: var(--type-body);
    color: var(--ink-2);
    white-space: pre-line;
    overflow-wrap: anywhere;
  }

  .project {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
  }

  .branch {
    flex-shrink: 1000;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font: var(--type-code);
    color: var(--ink-3);
  }

  .actions {
    flex: 0 1 auto;
    min-width: 0;
    display: flex;
    gap: var(--k-s1);
  }

  .actions > :global(.k-inline-confirm) {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 40ch;
  }

  .page-body {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .cols {
    flex: 1;
    display: grid;
    grid-template-columns: 316px minmax(0, 1fr);
    min-height: 0;
  }

  .cols:has(> .right) {
    grid-template-columns: 316px minmax(0, 1fr) 340px;
  }

  .cols:has(> .left[hidden]) {
    grid-template-columns: minmax(0, 1fr);
  }

  .left {
    overflow: auto;
    padding: var(--k-s3) var(--k-s5);
    border-right: 1px solid var(--rule-1);
  }

  .left .muted {
    margin: 0;
    font: var(--type-meta);
    color: var(--ink-3);
  }

  .centre {
    overflow: auto;
    min-width: 0;
    padding: var(--k-s3) var(--k-s5);
  }

  .centre.terminal {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 0;
  }

  .centre[hidden] {
    display: none;
  }

  .right {
    overflow: auto;
    background: var(--surface-1);
    border-left: 1px solid var(--rule-1);
  }

  @media (max-height: 699px) {
    .cols:has(> .right) {
      grid-template-columns: 316px minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) auto;
    }

    .left {
      grid-row: 1 / -1;
    }

    .right {
      grid-area: 2 / 2;
      height: 56px;
      overflow: hidden;
      border-left: 0;
      border-top: 1px solid var(--rule-1);
    }
  }

  :global(:where(.shell[data-fit~='narrow'])) .cols,
  :global(:where(.shell[data-fit~='narrow'])) .cols:has(> .right) {
    grid-template-columns: 260px minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) fit-content(50%);
  }

  :global(:where(.shell[data-fit~='narrow'])) .left {
    grid-row: 1 / -1;
  }

  :global(:where(.shell[data-fit~='narrow'])) .right {
    grid-area: 2 / 2;
    border-left: 0;
    border-top: 1px solid var(--rule-1);
  }

  :global(:where(.shell[data-fit])) .right {
    height: 56px;
    overflow: hidden;
  }

  :global(:where(.shell[data-fit])) .right.run,
  :global(:where(.shell[data-fit])) .right.plain {
    height: auto;
    max-height: 40vh;
    overflow: auto;
  }

  .key {
    margin-right: 0.3em;
    color: inherit;
  }

  .key:hover {
    text-decoration: underline;
  }

  .session.narrow.steering,
  .session.narrow.steering.no-strip {
    grid-template-rows: auto minmax(0, 1fr) auto;
  }

  .session.narrow.steering:not(.no-strip) {
    grid-template-rows: auto var(--k-h-strip) minmax(0, 1fr) auto;
  }

  .session.narrow.steering .head {
    flex-direction: column;
    align-items: stretch;
    gap: var(--k-s2);
    padding: var(--k-s2) var(--k-s5);
  }

  .session.narrow.steering .head > :global([data-testid='session-back']) {
    align-self: flex-start;
  }

  .session.fold .cols,
  .session.fold .cols:has(> .right) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
  }

  .session.fold .cols > :global(.k-tabs) {
    padding: 0 var(--k-s5);
    border-bottom: 1px solid var(--rule-1);
  }

  .session.fold .left,
  .session.fold .centre {
    grid-area: 2 / 1;
    border-right: 0;
  }

  .session.fold .right {
    grid-area: 3 / 1;
    height: 56px;
    overflow: hidden;
  }
</style>
