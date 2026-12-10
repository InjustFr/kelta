<script lang="ts">
  // The decision panel (#656): the one decision Home asks of you, pinned under the headline; digits always answer it.
  import { tick } from 'svelte';

  import { dispatch } from '$lib/actions';
  import { detectMenu, replySender } from '$lib/claudeAnswer';
  import type { SessionInfo } from '$lib/gen';
  import { t } from '$lib/i18n/index.svelte';
  import { sessionTextTail, sessionWrite } from '$lib/ipc/commands';
  import { sentence } from '$lib/state';
  import { sessions, toasts } from '$lib/stores';
  import { Button, IconButton, InlineConfirm, LineSwatch, ping, reveal } from '$lib/ui';

  import type { FooterKey } from '../../shell/KeyFooter.svelte';
  import { inlineConfirm } from '../../shell/confirm.svelte';
  import { chordFor } from '../../shell/labels';
  import { pageKeys } from '../../shell/pageKeys';
  import { openPage, retryLabel } from '../session/page';
  import { runWorkflow } from '../tickets/workflow.svelte';
  import { runWorkAction } from '../work/actions';
  import { armMerge } from '../work/fixloop.svelte';
  import { questionOf } from '../work/phase';
  import { bucketOf, detailOf, stateTime } from './lanes';
  import {
    answered,
    answerKey,
    canDrop,
    DECISION_WORD,
    decisions,
    dropQuestion,
    dropRow,
    isRunRow,
    kindOf,
    openRow,
    type HomeRow,
  } from './rows';

  interface Props {
    rows: readonly HomeRow[];
    now: number;
    shown: boolean;
    slot?: number | null;
    onleave: () => void;
    oncurrent: (id: string | null) => void;
    onstep: (id: string) => void;
  }

  let { rows, now, shown, slot = null, onleave, oncurrent, onstep }: Props = $props();

  const GUARD_MS = 250;

  interface Option {
    label: string;
    run: () => void;
  }

  let dock = $state<HTMLElement>();
  let section = $state<HTMLElement>();
  export const measure = (): number => dock?.offsetHeight ?? 0;
  export const need = (): number => section?.offsetHeight ?? 0;

  const queue = $derived(decisions(rows));
  let pinned = $state<string | null>(null);
  const cur = $derived(queue.find((r) => r.id === pinned) ?? queue[0] ?? null);
  const kind = $derived(cur && kindOf(cur));
  const peers = $derived(cur ? queue.filter((r) => bucketOf(r) === bucketOf(cur)) : []);
  const ahead = $derived(
    cur && queue.length > 3 ? [1, 2, 3].map((d) => queue[(queue.indexOf(cur) + d) % queue.length]!) : [],
  );
  const s = $derived(cur?.session ?? null);
  const busy = $derived(s?.status === 'needs_input');
  const ask = $derived(questionOf(s));
  const project = $derived(cur?.project?.name ?? '');
  const canReply = $derived(!!s && !busy && kind !== 'failed' && kind !== 'keep');

  const tailOf = $derived(s && busy && !ask ? s.id : null);
  let tail = $state('');
  $effect(() => {
    if (!tailOf) return;
    let alive = true;
    sessionTextTail({ id: tailOf, max_lines: 20 })
      .then((text) => {
        if (alive) tail = text;
      })
      .catch(() => {});
    return () => {
      alive = false;
      tail = '';
    };
  });
  const menu = $derived(tail ? detectMenu(tail) : null);
  const permission = $derived(
    !!menu && menu.length === 3 && /^Yes\b/.test(menu[0]!.label) && /^No\b/.test(menu[2]!.label),
  );

  const promptOf = (s: SessionInfo | null): string =>
    s ? [s.status, s.status_at_ms, s.claude?.question?.question ?? ''].join('\n') : '';

  function settle(r: HomeRow, label: string, send: () => Promise<unknown>): void {
    const k = answerKey(r);
    const sid = r.session?.id;
    const seen = promptOf(r.session);
    const commit = (): Promise<void> | undefined => {
      if (!sid || promptOf(sessions.get(sid)) !== seen) {
        answered.delete(k);
        return;
      }
      answered.set(k, 'sending');
      return send().then(
        () => void answered.set(k, 'sent'),
        (err: unknown) => {
          answered.delete(k);
          toasts.error(err, t('Sending to the session failed'), () => void commit());
        },
      );
    };
    answered.set(k, 'sending');
    toasts.undoable(
      t('Answered: {answer}', { answer: label }),
      () => {
        answered.delete(k);
        pinned = r.id;
      },
      commit,
      t('Show the question again'),
    );
  }

  const runOf = (r: HomeRow) => (r.run && isRunRow(r) ? r.run : null);

  async function retry(r: HomeRow): Promise<void> {
    const run = runOf(r);
    if (run) {
      if (run.ticket) await runWorkflow(run.ticket, run.workflow);
      return;
    }
    if (r.item?.state.kind === 'failed') return runWorkAction('retry', r.item);
    if (r.session)
      await sessions.restart(r.session.id).catch((err: unknown) => toasts.error(err, t('Retry')));
  }

  const options = $derived.by((): Option[] => {
    const r = cur;
    if (!r || !kind) return [];
    const open = { label: t('Open'), run: () => void openRow(r) };
    const item = r.item;
    if (kind === 'review' && item) {
      return [
        { label: t('Approve and merge'), run: () => void armMerge(item, t('Approve and merge')) },
        { label: t('Open the review'), run: () => void dispatch('work.review_diff', { id: item.id }) },
      ];
    }
    if (kind === 'failed') {
      const run = runOf(r);
      return [
        ...(run
          ? run.ticket
            ? [{ label: retryLabel(r), run: () => void retry(r) }]
            : []
          : item?.state.kind === 'failed' || r.session
            ? [{ label: t('Retry'), run: () => void retry(r) }]
            : []),
        open,
      ];
    }
    if (kind === 'keep') return [{ label: t('Compare the attempts'), run: () => openPage(r) }];
    if (!r.session) return [open];
    if (kind === 'turn') return [];
    const id = r.session.id;
    if (ask && !busy) {
      return ask.options.map((o) => ({ label: o, run: () => settle(r, o, replySender(id, o)) }));
    }
    if (menu) {
      const labels = permission
        ? [t('Allow once'), t('Always allow in {project}', { project }), t('Deny')]
        : menu.map((m) => m.label);
      return menu.map((m, i) => {
        const label = labels[i]!;
        return { label, run: () => settle(r, label, () => sessionWrite(id, m.key)) };
      });
    }
    return [open];
  });

  export const footerKeys = (): FooterKey[] => {
    const n = Math.min(options.length, 9);
    return [
      ...(n
        ? [
            {
              ids: n > 1 ? ['decision.choose.1', `decision.choose.${n}`] : ['decision.choose.1'],
              range: true,
              label: t('Answer'),
            },
          ]
        : []),
      ...(canReply ? [{ ids: ['lane.reply'], label: t('Write a reply') }] : []),
    ];
  };

  const curId = $derived(cur?.id ?? null);
  const sig = $derived([curId, kind, options.map((o) => o.label).join('\u0001')].join('\n'));
  let changedAt = 0;
  $effect(() => {
    void sig;
    pinned = curId;
    oncurrent(curId);
    changedAt = performance.now();
  });

  let lit: string | null | undefined;
  $effect(() => {
    const was = lit;
    lit = curId;
    if (was === undefined || !curId || curId === was) return;
    void tick().then(() => {
      const lamp = document.querySelector(
        `[data-testid="home-lane"] [data-testid="home-row"][data-id="${curId}"] .pulse`,
      );
      if (!lamp?.getAnimations().length) ping(lamp);
    });
  });

  let draft = $state('');
  let field = $state<HTMLInputElement>();
  $effect(() => {
    void curId;
    draft = '';
  });

  function guarded(run: (() => void) | undefined): void {
    if (performance.now() - changedAt >= GUARD_MS) run?.();
  }

  let opts = $state<HTMLElement>();

  function choose(i: number): void {
    guarded(options[i]?.run);
  }

  $effect.pre(() => {
    void sig;
    const active = document.activeElement;
    if (!(active instanceof HTMLButtonElement) || !opts?.contains(active)) return;
    void tick().then(() => {
      if (!shown) return;
      const first = cur ? opts?.querySelector<HTMLElement>('button') : null;
      if (first) first.focus({ preventScroll: true });
      else onleave();
    });
  });

  function go(r: HomeRow): void {
    pinned = r.id;
    onstep(r.id);
  }

  function cycle(delta: number): void {
    const next = queue[(queue.indexOf(cur!) + delta + queue.length) % queue.length];
    if (next) go(next);
  }

  $effect(() => {
    if (!shown) return;
    return pageKeys({
      ...Object.fromEntries(
        Array.from({ length: 9 }, (_, i) => [`decision.choose.${i + 1}`, () => choose(i)]),
      ),
      'decision.next': () => cycle(1),
      'lane.reply': () => field?.focus(),
    });
  });

  function send(): void {
    const text = draft.trim();
    if (!text || !cur || !s) return;
    const id = s.id;
    draft = '';
    settle(cur, text, replySender(id, text));
    onleave();
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.isComposing) send();
    else if (e.key === 'Escape') onleave();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  const heading = $derived.by((): string | null => {
    if (!cur) return null;
    if (kind === 'failed') return sentence(detailOf(cur) ?? t('Failed'));
    if (kind === 'review') return t('Ready to merge');
    if (kind === 'keep') return t('Keep one of {n} attempts', { n: cur.attempts ?? 1 });
    if (kind === 'turn') return null;
    return ask?.question ?? s?.claude?.preview ?? t('Asks you');
  });
  const context = $derived(
    kind === 'turn' || (kind === 'question' && ask) ? (s?.claude?.preview ?? null) : null,
  );
</script>

{#if cur && kind}
  <div
    bind:this={dock}
    class="dock"
    class:held={slot !== null}
    class:flat={slot === 0}
    style:min-height={slot ? `${slot}px` : null}
  >
    <section
      bind:this={section}
      in:reveal
      class="decision"
      aria-label={t('Decision')}
      data-testid="decision-panel"
      data-kind={kind}
      data-id={cur.id}
    >
      <p class="meta">
        {#if queue.length > 1}
          <IconButton
            size="sm"
            icon="chevron-left"
            label={t('Previous decision')}
            data-testid="decision-prev"
            onclick={() => cycle(-1)}
          />
          <IconButton
            size="sm"
            icon="chevron-right"
            label={t('Next decision')}
            chord={chordFor('decision.next')}
            data-testid="decision-next"
            onclick={() => cycle(1)}
          />
        {/if}
        <span class="ask" data-testid="decision-meta"
          >{t('{what} · {i} of {n}, waiting {time}', {
            what: t(DECISION_WORD[kind]),
            i: peers.indexOf(cur) + 1,
            n: peers.length,
            time: stateTime(now - cur.at),
          })}</span
        >
        <span class="what">
          <span class="title">{cur.key ? `${cur.key} ` : ''}{cur.title}</span>
          {#if cur.project}<LineSwatch color={cur.project.color} /><span>{project}</span>{/if}
        </span>
      </p>
      {#if heading}<h2 class="q" data-testid="decision-question">{heading}</h2>{/if}
      <div class="opts" role="group" bind:this={opts} aria-label={heading ?? t(DECISION_WORD[kind])}>
        {#each options as o, i (`${cur.id}:${i}`)}
          <Button
            size="sm"
            data-testid="decision-option"
            aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
            onclick={() => choose(i)}
            >{#if i < 9}<span class="num" aria-hidden="true">{i + 1}</span>{/if}{o.label}</Button
          >
        {/each}
        {#if kind === 'failed' && canDrop(cur)}
          <Button
            size="sm"
            variant="ghost"
            chord={chordFor('lane.drop')}
            onclick={() => guarded(() => dropRow(cur))}>{t('Drop')}</Button
          >
          {#if inlineConfirm.pending === cur.id}
            <InlineConfirm question={dropQuestion(cur)} chord={chordFor('lane.drop') ?? 'mod+backspace'} />
          {/if}
        {/if}
        {#if canReply}
          <input
            bind:this={field}
            bind:value={draft}
            class="k-filter"
            placeholder={t('Or answer in your own words, ↩ sends')}
            aria-label={t('Reply to Claude')}
            data-testid="decision-reply"
            {onkeydown}
          />
        {/if}
      </div>
      {#if context}<p class="context" class:long={kind === 'turn'}>{context}</p>{/if}
      {#if permission}
        <p class="context">
          {t("Always allow adds it to {project}'s allowed commands", { project })}
        </p>
      {/if}
      {#if ahead.length}
        <p class="next" data-testid="decision-preview">
          <span>{t('Up next')}</span>
          {#each ahead as r (r.id)}
            <Button
              size="sm"
              variant="ghost"
              data-testid="decision-preview-item"
              data-id={r.id}
              onclick={() => guarded(() => go(r))}
              ><span class="title">{r.key ? `${r.key} ` : ''}{r.title}</span>{#if r.project}<span
                  class="project">{r.project.name}</span
                >{/if}<span class="wait">{stateTime(now - r.at)}</span></Button
            >
          {/each}
        </p>
      {/if}
    </section>
  </div>
{:else if slot}
  <div bind:this={dock} class="dock idle" style:height="{slot}px" aria-hidden="true"></div>
{/if}

<style>
  .dock {
    position: sticky;
    top: 0;
    z-index: 1;
    margin-bottom: var(--k-s3);
  }
  .dock.idle {
    position: static;
  }
  .dock.flat {
    margin-bottom: 0;
  }
  .dock.held > .decision {
    position: absolute;
    inset: 0 0 auto;
  }
  .decision {
    display: flex;
    flex-direction: column;
    gap: var(--k-s1);
    box-sizing: border-box;
    padding: var(--k-s2) var(--k-s4);
    background: var(--signal-wash);
    border-left: 2px solid var(--signal);
  }
  .meta {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    margin: 0;
    font: var(--type-meta);
    white-space: nowrap;
  }
  .meta :global(.k-icon-button) {
    margin-block: calc((18px - var(--k-control-height-sm)) / 2);
  }
  .ask {
    flex: none;
    font-weight: 600;
    color: var(--signal-text);
  }
  .what {
    margin-left: auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    color: var(--ink-2);
  }
  .title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
    color: var(--ink-1);
  }
  .q {
    margin: 0;
    font: var(--type-question);
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
  }
  .opts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--k-s1);
  }
  .opts :global(.k-button.sm) {
    height: auto;
    min-height: var(--k-control-height-sm);
    max-width: 100%;
    padding-block: var(--k-s1);
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: left;
  }
  .opts :global(.k-button.secondary) {
    background: color-mix(in srgb, var(--signal) 16%, var(--signal-wash));
    border-color: var(--signal-mark);
  }
  .opts :global(.k-button.secondary:hover:not(:disabled)) {
    background: color-mix(in srgb, var(--signal) 28%, var(--signal-wash));
  }
  .num {
    margin-right: var(--k-s1);
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }
  .opts input {
    flex: 1 1 230px;
    min-width: 0;
  }
  .context {
    margin: 0;
    font: var(--type-body);
    color: var(--ink-2);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  .context.long {
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
  .next {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    margin: 0;
    min-width: 0;
    font: var(--type-meta);
    color: var(--ink-3);
    white-space: nowrap;
  }
  .next :global(.k-button) {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 34%;
    overflow: hidden;
  }
  .next :global(.k-button .label) {
    display: flex;
    gap: var(--k-s1);
    min-width: 0;
    color: var(--ink-2);
  }
  .next .title {
    flex: 1 1 auto;
  }
  .next .project {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .next .wait {
    flex: none;
  }
  @media (max-height: 699px), (max-width: 1099px) {
    .next {
      display: none;
    }
    .decision {
      gap: 0;
      padding: var(--k-s1) var(--k-s4);
      margin-bottom: var(--k-s2);
    }
    .q {
      font: var(--type-title);
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
    .context,
    .context.long {
      font: var(--type-meta);
      -webkit-line-clamp: 1;
      line-clamp: 1;
    }
    .context + .context {
      display: none;
    }
  }
</style>
