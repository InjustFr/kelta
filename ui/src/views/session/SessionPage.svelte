<script lang="ts">
  // The work session page (#657): where one piece of work stands, over Home; the terminal is its drill-down.
  import { tick, untrack } from 'svelte';

  import type { PaneProps } from '$app/registry';
  import { dispatch } from '$lib/actions';
  import type { SessionInfo, WorkflowRunDetail } from '$lib/gen';
  import { formatDate, t } from '$lib/i18n/index.svelte';
  import { workflowRunDetail } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { isRunning, STATE_MARK, STATE_WORD, stateOf } from '$lib/state';
  import { GLOBAL, projects, work, workflowRuns } from '$lib/stores';
  import { Button, DURATION, EmptyState, InlineConfirm, LineSwatch, morph, Tabs } from '$lib/ui';
  import ClaudeAnswer from '$lib/ui/ClaudeAnswer.svelte';
  import { confirmSentence } from '$lib/ui/InlineConfirm.svelte';
  import { ICON_FOR } from '$lib/ui/icons';
  import { narrow } from '$lib/ui/density';
  import { stateClock } from '$lib/ui/stateClock.svelte';

  import { inlineConfirm } from '../../shell/confirm.svelte';
  import { hud } from '../../shell/hud.svelte';
  import KeyFooter, { type FooterKey } from '../../shell/KeyFooter.svelte';
  import { chordFor, tip } from '../../shell/labels';
  import { openView, revealSession } from '../../shell/nav';
  import { pageKeys } from '../../shell/pageKeys';
  import { anchorOf, canStopRow, stopRow } from '../../shell/stop.svelte';
  import { detailOf, shownState, stateTime, statusOf, trackOf, wordOf } from '../home/lanes';
  import {
    canDrop,
    decisions,
    dropBlocked,
    dropQuestion,
    dropRow,
    homeRows,
    isRunRow,
    openRow,
    type BaseRow,
  } from '../home/rows';
  import { ciGlyph } from '../work/common';
  import { runWorkAction } from '../work/actions';
  import { prOf } from '../work/live';
  import { onStop } from '../work/ui.svelte';
  import TerminalPane from '../terminal/TerminalPane.svelte';
  import ClaudeTasks from '../work/story/ClaudeTasks.svelte';
  import Log from '../work/story/Log.svelte';
  import PullRequest from '../work/story/PullRequest.svelte';
  import Section from '../work/story/Section.svelte';
  import ClaudeCentre from './ClaudeCentre.svelte';
  import Compare from './Compare.svelte';
  import DiffView from './DiffView.svelte';
  import FailedCentre from './FailedCentre.svelte';
  import PlainAside from './PlainAside.svelte';
  import PlainRail from './PlainRail.svelte';
  import { changeText } from './plain';
  import { compareKeys, lastMessage, openPage, retryLabel, stations } from './page';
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
  import YourTurn from './YourTurn.svelte';

  let { content, tabId, visible, focused }: PaneProps<'work_item'> = $props();

  const held = $state<Record<string, string>>({});
  const runId = $derived(held[content.id] ?? content.id);
  const row = $derived.by(() => {
    const mine = (rows: BaseRow[]) =>
      rows.find((r) => r.run?.run_id === held[content.id] && isRunRow(r)) ??
      rows.find((r) => r.id === content.id && !!r.run) ??
      rows.find((r) => r.run?.run_id === runId) ??
      rows.find((r) => r.id === content.id || r.item?.id === content.id);
    return mine(homeRows(Date.now())) ?? mine(homeRows(Date.now(), true)) ?? null;
  });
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
  const group = $derived(!!row && (row.attempts ?? 1) > 1);
  const entered = $derived(group && row?.state !== 'needs' && row?.state !== 'stalled');
  let mode = $state<{ id: string; compare: boolean } | null>(null);
  const compare = $derived(group && mode?.id === content.id && mode.compare);
  $effect.pre(() => {
    if (group && mode?.id !== content.id) mode = { id: content.id, compare: entered };
  });
  let current = $state<SessionInfo>();
  const live = $derived(compare && current && isRunning(stateOf(current)) ? current : null);
  const stopTarget = $derived(compare ? { session: live } : row);
  const turn = $derived(phase === 'turn');
  const steer = $derived(!!session?.claude && phase !== 'failed' && phase !== 'finished' && !compare);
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
  const stoppable = $derived(compare ? live?.lifecycle === 'live' : !!row && canStopRow(row));

  const droppable = $derived(!!row && canDrop(row));
  const queue = $derived(decisions());
  const after = $derived(queue[(queue.findIndex((r) => r.id === row?.id) + 1) % queue.length]);
  const nextDecision = $derived(after && after.id !== row?.id ? after : null);
  const dropChord = $derived(chordFor('lane.drop') ?? 'mod+backspace');
  const confirming = $derived(!!row && inlineConfirm.pending === row.id && phase !== 'failed');

  const review = $derived(!compare && reviewing(item, phase));
  const answering = $derived(row?.state === 'needs' || row?.state === 'working');
  const toShip = $derived(review && row?.state !== 'needs');
  const shippable = $derived(!!item && !compare && !pr && !item.pr_url);
  const plain = $derived(steer && !!session && !runOwn && !review && !compare);
  const redirected = $derived(!!session && redirecting.has(session.id));
  const steering = $derived(plain && (phase === 'working' || phase === 'stalled' || redirected));
  const waiting = $derived(plain && !redirected && (phase === 'turn' || phase === 'needs'));
  const isPaused = $derived(!!session && paused.has(session.id));
  const kelta = $derived(!!session?.claude && !session.claude.host && !runOwn && !compare && !review);
  const pageKey = $derived(session ? `${content.id}|${session.id}` : null);
  let kept = $state<string | null>(null);
  const inPlace = $derived(
    kelta && pageKey !== null && ((session?.lifecycle === 'live' && phase !== 'failed') || kept === pageKey),
  );
  const parked = $derived(kelta && !inPlace && session?.lifecycle === 'dormant');
  let inTerm = $state(false);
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
    { id: 'centre', label: review ? t('Diff') : compare ? t('Attempts') : t('Session') },
    ...(runOwn ? [{ id: 'run' as const, label: t('Run') }] : []),
    ...(tasks.length && !compare ? [{ id: 'plan' as const, label: t("Claude's plan") }] : []),
    ...(plain ? [{ id: 'changes' as const, label: t('Tests and changes') }] : []),
    ...(item && !compare
      ? [
          { id: 'pr' as const, label: t('Pull request') },
          { id: 'log' as const, label: t('Log') },
        ]
      : []),
  ]);
  const side = $derived(sides.some((s) => s.id === pick) ? pick : 'centre');
  const here = $derived(visible && focused && (!narrow.current || side === 'centre'));
  const centreKeys = $derived(
    phase === 'failed' && row && !inPlace
      ? ['decision.choose.1', 'decision.choose.2']
      : review && item
        ? reviewKeys(false)
            .slice(1)
            .flatMap((k) => k.ids)
        : [],
  );
  const draftId = $derived(item?.id ?? content.id);
  const draft = $derived(draftFor(draftId));
  let ship = $state<ReturnType<typeof ShipPanel>>();
  let attempts = $state<ReturnType<typeof Compare>>();

  let replying = $state(false);
  let quote = $state('');
  let root = $state<HTMLElement>();
  let typing = $state(false);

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
    if (focused && root && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
  });
  let shownId: string | undefined;
  $effect.pre(() => {
    const previous = shownId;
    shownId = content.id;
    if (previous === undefined || previous === content.id) return;
    untrack(() => {
      replying = false;
      quote = '';
      kept = null;
      if (focused && root?.contains(document.activeElement)) root.focus({ preventScroll: true });
    });
  });
  $effect(() => {
    void review;
    untrack(() => {
      if (focused && document.activeElement === document.body) root?.focus({ preventScroll: true });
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
    else if (inPlace) {
      pick = 'centre';
      inTerm = true;
    } else if (compare) {
      if (live) void revealSession(live.id);
    } else if (row) void openRow(row);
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
        else if (!attempts?.closeDiff() && tabId === GLOBAL) back();
      },
      'page.terminal': () => {
        openTerminal();
      },
      'lane.reply': () => {
        if (toShip) ship?.request();
        else if (compare) openTerminal();
        else if (session) void reply();
      },
      'lane.drop': drop,
      ...(inPlace ? { 'page.focus': () => root?.focus() } : {}),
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
    inTerm && inPlace
      ? [
          { ids: ['page.focus'], keep: true },
          { ids: ['nav.back'], label: t('Back to Home') },
          { ids: ['terminal.search'] },
          { ids: ['palette.open'] },
        ]
      : typing && plain
        ? fieldKeys
        : [
            ...(phase === 'failed' && row && !inPlace
              ? [
                  { ids: ['decision.choose.1'], label: retryLabel(row), keep: true },
                  { ids: ['decision.choose.2'], label: t('Open terminal') },
                ]
              : []),
            ...(review ? reviewKeys(!!item?.auto_finish, !item || !shipBlock(item)) : []),
            ...(compare ? compareKeys(row?.attempts ?? 2) : []),
            ...((compare ? live : session) || toShip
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
            ...(inPlace || parked
              ? [{ ids: ['page.terminal'], label: parked ? t('Resume') : t('Focus terminal') }]
              : phase !== 'failed' && row && (!compare || live)
                ? [{ ids: ['page.terminal'] }]
                : []),
            ...(stoppable ? [{ ids: ['session.stop'] }] : []),
            { ids: ['palette.open'] },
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

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<section
  class="session"
  class:empty={!row && !item}
  class:no-strip={!strip.length}
  class:steering
  data-page
  data-testid="session-page"
  data-id={row?.id ?? content.id}
  bind:this={root}
  use:onStop={() =>
    !!stopTarget && stopRow(stopTarget, anchorOf(root?.querySelector('[data-testid="session-stop"]')))}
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
          <span class="status" data-testid="session-status" data-mark={STATE_MARK[phase]}>{status}</span>
          {#if inState}<span class="held k-num" data-testid="session-time">{inState}</span>{/if}
          {#if project}
            <span class="project"><LineSwatch color={project.color} />{project.name}</span>
          {/if}
          {#if runOwn}
            <span class="held" data-testid="session-workflow"
              >{t('{workflow}, started {time}', {
                workflow: runOwn.workflow,
                time: startedAt(runOwn.started_at_ms),
              })}</span
            >
          {/if}
          {#if item?.attempt && !compare}
            <span class="held" data-testid="session-attempt"
              >{t('Attempt {n} of {total}', { n: item.attempt.n, total: item.attempt.of })}</span
            >
          {/if}
          {#if branch && !compare}
            <span class="branch" data-testid="session-branch" title={worktree?.path ?? branch}>{branch}</span>
          {/if}
        </p>
      </div>
      {#if steering && session}
        <SteerField
          {session}
          {stoppable}
          onterminal={inPlace ? undefined : openTerminal}
          onstop={(anchor) => stopTarget && stopRow(stopTarget, anchorOf(anchor))}
          onleave={leaveReply}
        />
      {/if}
      <div class="actions">
        {#if confirming && row}<InlineConfirm question={dropQuestion(row)} chord={dropChord} />{/if}
        <span class="k-visually-hidden" aria-live="polite"
          >{confirming && row ? confirmSentence(dropQuestion(row), dropChord) : ''}</span
        >
        {#key content.id}
          <span class="k-visually-hidden" aria-live="polite" data-testid="session-announce">{announced}</span>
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
            title={tip(t('Open terminal'), 'page.terminal')}
            data-testid="session-terminal"
            disabled={!row || (compare && !live)}
            onclick={openTerminal}>{t('Open terminal')}</Button
          >
        {/if}
        {#if !plain}
          <Button
            size="sm"
            variant="ghost"
            icon={ICON_FOR.send}
            title={tip(toShip ? t('Request changes') : t('Write to Claude'), 'lane.reply')}
            data-testid="session-reply"
            disabled={!(compare ? live : session) && !toShip}
            onclick={() => (toShip ? ship?.request() : compare ? openTerminal() : void reply())}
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
              onclick={(e) => stopTarget && stopRow(stopTarget, anchorOf(e.currentTarget))}
              >{t('Stop')}</Button
            >
          {/if}
        {/if}
      </div>
    </header>
    {#if strip.length}
      <StripMap color={project?.color} state={line} stations={strip} {notes} pr={prNum} {ci} />
    {/if}
    <div class="cols">
      {#if narrow.current && sides.length > 1}
        <Tabs items={sides} bind:value={pick} label={t('Session')} />
      {/if}
      <section
        class="left"
        data-testid="session-left"
        hidden={compare || (narrow.current && side === 'centre')}
      >
        {#if runOwn && runDetail && (!narrow.current || side === 'run')}
          <RunRail detail={runDetail} run={runOwn} />
        {/if}
        {#if runOwn && runDetail && row && narrow.current && side === 'run'}
          <RunAside detail={runDetail} run={runOwn} {row} />
        {/if}
        {#if runOwn && !runDetail && narrow.current && side === 'run'}
          <p class="muted" data-testid="run-left-state">
            {runError ? t("Kelta can't read this run's files.") : t('Reading the run…')}
          </p>
        {/if}
        {#if tasks.length && !compare && (!narrow.current || side === 'plan')}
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
        {#if plain && session && (!narrow.current || side === 'changes')}
          <PlainRail
            tests={session.claude?.tests ?? []}
            {item}
            changes={steering || narrow.current || inPlace}
          />
        {/if}
        {#if item && !compare}
          {#if !narrow.current || side === 'pr'}<PullRequest
              {item}
              open
              lead={!review && (phase === 'turn' || phase === 'finished')}
              merge={!review}
            />{/if}
          {#if !narrow.current || side === 'log'}<Log {item} />{/if}
        {/if}
      </section>
      <section
        class="centre"
        class:terminal={inPlace}
        data-testid="session-centre"
        hidden={narrow.current && side !== 'centre'}
      >
        {#if inPlace && session}
          <TerminalPane
            projectId={session.project_id}
            {tabId}
            paneId="session-page"
            content={{ kind: 'terminal', session_id: session.id }}
            visible={visible && (!narrow.current || side === 'centre')}
            focused={focused && inTerm}
            onclose={back}
          />
        {:else if parked}
          <h2 class="label">{t('Parked.')}</h2>
          <p class="said">{t('Resume it to keep working here.')}</p>
          <Button data-testid="session-resume" onclick={resumeHere}>{t('Resume')}</Button>
          {#if said}<p class="said" data-testid="session-said">{said}</p>{/if}
        {:else if compare && row}
          <Compare
            bind:this={attempts}
            onfocus={(s) => (current = s)}
            {row}
            active={here}
            onleave={() => tabId === GLOBAL && back()}
          />
        {:else if phase === 'failed' && row}
          <FailedCentre
            {row}
            detail={runDetail}
            keys={here}
            onreply={(text) => void reply(text)}
            onleave={() => tabId === GLOBAL && back()}
          />
        {:else if review && item}
          <DiffView {item} {draft} active={here} />
        {:else if !steer && said && !runOwn}
          <h2 class="label">{t("Claude's last message")}</h2>
          <p class="said" data-testid="session-said">{said}</p>
        {/if}
        {#if runOwn && !compare}
          <RunCentre detail={runDetail} error={runError} run={runOwn} />
        {/if}
        {#if !inPlace && !parked}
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
      {:else if plain && askedFor && !narrow.current}
        <aside class="right plain" aria-label={t('About this session')} data-testid="session-aside">
          <PlainAside
            ticket={item?.ticket ?? null}
            prompt={session?.claude?.first_prompt ?? null}
            key={row?.key ?? item?.ticket?.key ?? null}
            title={row?.title ?? ''}
            {steering}
          />
        </aside>
      {:else if runOwn && !narrow.current}
        <aside class="right run" aria-label={t('Decisions and findings')} data-testid="run-aside">
          {#if runDetail && row}<RunAside detail={runDetail} run={runOwn} {row} />{/if}
        </aside>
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

  .cols {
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
    overflow: hidden;
    padding: 0;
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

  @media (max-width: 1279px) {
    .cols,
    .cols:has(> .right) {
      grid-template-columns: 260px minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) fit-content(50%);
    }

    .left {
      grid-row: 1 / -1;
    }

    .right {
      grid-area: 2 / 2;
      border-left: 0;
      border-top: 1px solid var(--rule-1);
    }
  }

  @media not all and (min-width: 1280px) and (min-height: 700px) {
    .right {
      height: 56px;
      overflow: hidden;
    }
  }

  @media not all and (min-width: 1280px) and (min-height: 700px) {
    .right.run,
    .right.plain {
      height: auto;
      max-height: 40vh;
      overflow: auto;
    }
  }

  .key {
    margin-right: 0.3em;
    color: inherit;
  }

  .key:hover {
    text-decoration: underline;
  }

  @media (max-width: 1099px) {
    .session.steering,
    .session.steering.no-strip {
      grid-template-rows: auto minmax(0, 1fr) auto;
    }

    .session.steering:not(.no-strip) {
      grid-template-rows: auto var(--k-h-strip) minmax(0, 1fr) auto;
    }

    .session.steering .head {
      flex-direction: column;
      align-items: stretch;
      gap: var(--k-s2);
      padding: var(--k-s2) var(--k-s5);
    }

    .session.steering .head > :global([data-testid='session-back']) {
      align-self: flex-start;
    }

    .cols,
    .cols:has(> .right) {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) auto;
    }

    .cols > :global(.k-tabs) {
      padding: 0 var(--k-s5);
      border-bottom: 1px solid var(--rule-1);
    }

    .left,
    .centre {
      grid-area: 2 / 1;
      border-right: 0;
    }

    .right {
      grid-area: 3 / 1;
      height: 56px;
      overflow: hidden;
    }
  }
</style>
