<script lang="ts">
  import { untrack } from 'svelte';

  import type { FileDiff, SessionInfo } from '$lib/gen';
  import { t, tn } from '$lib/i18n/index.svelte';
  import { workAttemptKeep, workAttemptsCommit, workAttemptsUndo, workDiffText } from '$lib/ipc/commands';
  import { isRunning, STATE_WORD, stateOf } from '$lib/state';
  import { toasts, work } from '$lib/stores';
  import { projectLine } from '$lib/theme/projectColor';
  import { Button, reveal } from '$lib/ui';

  import { tip } from '../../shell/labels';
  import { pageKeys } from '../../shell/pageKeys';
  import { detailOf, stateTime } from '../home/lanes';
  import type { BaseRow } from '../home/rows';
  import { ciGlyph } from '../work/common';
  import { prOf } from '../work/live';
  import DiffView from './DiffView.svelte';
  import { failedNote, keepText } from './page';
  import { ReviewDraft } from './review.svelte';

  interface Props {
    row: BaseRow;
    active: boolean;
    onleave: () => void;
    onfocus?: (s: SessionInfo | undefined) => void;
  }
  let { row, active, onleave, onfocus }: Props = $props();

  const tries = $derived(
    (row.tries ?? []).flatMap((s) => {
      const item = s.work_item_id ? work.get(s.work_item_id) : null;
      if (!item?.attempt) return [];
      const state = stateOf(s);
      const said = detailOf({ id: s.id, state, run: null, session: s, item });
      const reason = state === 'failed' ? (said ?? t('Failed')) : isRunning(state) ? said : null;
      return [{ n: item.attempt.n, item, session: s, state, pr: prOf(item), reason }];
    }),
  );
  let at = $state(0);
  let picked = $state<number | null>(null);
  let diffing = $state<number | null>(null);
  let versus = $state<number | null>(null);
  let diffs = $state<Record<string, FileDiff[]>>({});
  let el = $state<HTMLElement>();
  const cur = $derived(tries[Math.min(at, tries.length - 1)]);
  $effect(() => {
    onfocus?.(cur?.session);
  });
  const sel = $derived(tries.find((a) => a.n === picked) ?? null);
  const open = $derived(tries.find((a) => a.n === diffing) ?? null);
  const vs = $derived(tries.find((a) => a.n === versus) ?? null);
  const openId = $derived(open?.item.id ?? null);
  const draft = $derived(openId ? new ReviewDraft(openId) : null);
  const line = $derived(projectLine(row.project?.color) ?? { color: 'var(--ink-4)', cased: false });
  const label = $derived(
    sel
      ? keepText(
          sel.n,
          tries.filter((a) => a !== sel).map((a) => a.n),
        )
      : null,
  );
  const H = $derived(16 * tries.length + 16);
  const done = (s: string): boolean => s === 'turn' || s === 'failed' || s === 'finished';
  const settled = $derived(tries.every((a) => done(a.state)));
  const diffKey = $derived(tries.map((a) => `${a.item.id} ${a.item.claude_at ?? ''}`).join('\n'));

  $effect(() => {
    void diffKey;
    let alive = true;
    for (const a of untrack(() => tries))
      workDiffText({ id: a.item.id }).then(
        (f) => {
          if (alive) diffs[a.item.id] = f;
        },
        () => {},
      );
    return () => (alive = false);
  });
  let keeping = false;

  async function keep(): Promise<void> {
    const k = sel;
    if (!k || keeping) return;
    if (!settled) return void toasts.info(t('Wait for every attempt to finish'));
    keeping = true;
    const group = row.id;
    try {
      for (const w of await workAttemptKeep({ id: k.item.id })) work.upsert(w);
    } catch (err) {
      keeping = false;
      toasts.error(err, t('Keeping the attempt failed'));
      return;
    }
    onleave();
    toasts.undoable(
      t('Kept attempt {n}', { n: k.n }),
      () =>
        void workAttemptsUndo({ group }).then(
          (ws) => ws.forEach((w) => work.upsert(w)),
          (err: unknown) => toasts.error(err, t('Undo')),
        ),
      () =>
        void workAttemptsCommit({ group }).then(
          (w) => work.upsert(w),
          (err: unknown) => toasts.error(err, t('Dropping the other attempts failed')),
        ),
    );
  }

  export function closeDiff(): boolean {
    if (diffing === null) return false;
    diffing = null;
    versus = null;
    el?.closest<HTMLElement>('[data-page]')?.focus({ preventScroll: true });
    return true;
  }

  $effect(() => {
    if (!active) return;
    return pageKeys({
      'compare.prev': () => void (at = Math.max(0, at - 1)),
      'compare.next': () => void (at = Math.min(tries.length - 1, at + 1)),
      ...Object.fromEntries(
        tries.map((a, i) => [
          `decision.choose.${a.n}`,
          () => {
            at = i;
            picked = a.n;
          },
        ]),
      ),
      'lane.open': () => {
        if (!closeDiff() && cur) diffing = cur.n;
      },
      'lane.diff': () => {
        if (!cur || !sel || sel === cur) return void toasts.info(t('Select another attempt first'));
        diffing = cur.n;
        versus = sel.n;
      },
      'compare.keep': () => void keep(),
    });
  });
</script>

<section in:reveal class="compare" data-testid="compare" bind:this={el} aria-label={t('Attempts')}>
  <svg width="600" height={H} aria-hidden="true" data-testid="compare-map">
    <line x1="8" x2="120" y1={H / 2} y2={H / 2} stroke-width="4" style:stroke={line.color} />
    {#each tries as a, k (a.n)}
      {@const dy = (k - (tries.length - 1) / 2) * 16}
      <path
        class="attempt"
        class:picked={a === sel}
        d="M120 {H / 2} l{Math.abs(dy)} {dy} H464"
        fill="none"
        stroke-width={a === sel ? 8 : 4}
        style:stroke={line.color}
      />
      {#if a.state === 'failed'}
        <rect class="buffer" x="462" y={H / 2 + dy - 8} width="4" height="16" style:fill="var(--fail)" />
      {/if}
      <text class="map-label" data-state={a.state} x="472" y={H / 2 + dy + 4}
        >{a.n} {t(STATE_WORD[a.state])}</text
      >
    {/each}
  </svg>

  {#if open && draft}
    <div class="back">
      <h2>
        {vs ? t('Attempt {n} against attempt {m}', { n: open.n, m: vs.n }) : t('Attempt {n}', { n: open.n })}
      </h2>
      <Button
        size="sm"
        variant="ghost"
        title={tip(t('Back to the attempts'), 'lane.open')}
        onclick={() => closeDiff()}>{t('Back to the attempts')}</Button
      >
    </div>
    {#key `${open.item.id} ${vs?.item.id ?? ''}`}
      <DiffView item={open.item} {draft} {active} against={vs?.item.id ?? null} />
    {/key}
  {:else}
    <div class="cols">
      {#each tries as a, i (a.n)}
        {@const files = (diffs[a.item.id] ?? []).map((f) => f.path)}
        {@const usage = a.session.claude?.usage}
        {@const took =
          done(a.state) && a.session.status_at_ms != null
            ? a.session.status_at_ms - Date.parse(a.session.created_at)
            : null}
        {@const approach = a.item.claude_message ?? a.session.claude?.preview}
        <article
          class="col"
          class:focus={i === at}
          class:selected={a === sel}
          data-testid="compare-attempt"
          data-id={a.item.id}
          data-n={a.n}
          data-selected={a === sel}
        >
          <button
            type="button"
            class="pick"
            aria-pressed={a === sel}
            title={tip(t('Select'), `decision.choose.${a.n}`)}
            onclick={() => {
              at = i;
              picked = a.n;
            }}>{t('Attempt {n}', { n: a.n })}</button
          >
          <p class="status" data-state={a.state}>
            {a.state === 'failed'
              ? failedNote(a.n, a.reason ?? t('Failed'), a.pr?.failed_check_names[0])
              : [t(STATE_WORD[a.state]), a.reason].filter(Boolean).join(', ')}
          </p>
          {#if approach}<p class="approach">{approach}</p>{/if}
          {#if usage || took != null}
            <p class="size" data-testid="compare-size">
              {[
                usage && t('+{add} −{del}', { add: usage.lines_added, del: usage.lines_removed }),
                took != null && t('Took {time}', { time: stateTime(took) }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          {/if}
          {#if files.length}
            <p class="label">{tn('{n} file', '{n} files', files.length)}</p>
            <ul class="files">
              {#each files as f (f)}<li>{f}</li>{/each}
            </ul>
          {/if}
          <p class="label">{t('Tests')}</p>
          <p class="tests">
            {[a.pr ? ciGlyph(a.pr.ci).label : t('No CI'), ...(a.pr?.failed_check_names ?? [])].join(', ')}
          </p>
        </article>
      {/each}
    </div>
  {/if}

  <div class="confirm">
    {#if sel?.state === 'failed'}
      <p class="why" data-testid="compare-failed">
        {failedNote(sel.n, sel.reason ?? t('Failed'), sel.pr?.failed_check_names[0])}
      </p>
    {/if}
    <Button
      variant="primary"
      data-testid="compare-keep"
      disabled={!sel || !settled}
      title={tip(label ?? t('Keep the selected attempt'), 'work.start')}
      onclick={() => void keep()}
      >{!settled ? t('Wait for every attempt to finish') : (label ?? t('Select an attempt to keep'))}</Button
    >
  </div>
</section>

<style>
  .compare {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-height: 0;
    padding: 16px;
  }

  svg {
    flex: none;
    max-width: 100%;
  }

  .cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px;
    min-height: 0;
  }

  .col {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 12px;
    background: var(--surface-1);
    border: 1px solid var(--rule-1);
  }

  .col.focus {
    background: var(--surface-2);
    box-shadow: inset 2px 0 0 var(--ink-1);
  }

  .col.selected {
    outline: 2px solid var(--ink-1);
    outline-offset: -2px;
  }

  @media (forced-colors: active) {
    .col.focus {
      border-left-width: 3px;
      padding-left: 10px;
    }
  }

  .pick {
    align-self: flex-start;
    padding: 0;
    background: none;
    border: 0;
    color: var(--ink-1);
    font-weight: 600;
    cursor: pointer;
  }

  .status,
  .approach,
  .size,
  .tests,
  .files li {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .approach {
    display: -webkit-box;
    -webkit-line-clamp: 6;
    line-clamp: 6;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .size {
    font: var(--type-meta);
    color: var(--ink-2);
  }

  .map-label {
    font: var(--type-meta);
    fill: var(--ink-3);
  }

  .map-label[data-state='failed'] {
    fill: var(--fail);
  }

  .status[data-state='failed'],
  .why {
    color: var(--fail);
  }

  .label {
    margin: 6px 0 0;
    font: var(--type-meta);
    color: var(--ink-3);
  }

  .files {
    margin: 0;
    padding: 0;
    max-height: 120px;
    overflow: auto;
    list-style: none;
    font: var(--type-code);
    color: var(--ink-3);
  }

  .back {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .back h2 {
    margin: 0;
    font: inherit;
    font-weight: 600;
  }

  .confirm {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .why {
    margin: 0;
  }

  @media (max-height: 699px), (max-width: 1099px) {
    .compare {
      gap: var(--k-s3);
      padding: var(--k-s3);
    }

    .files {
      display: none;
    }

    .approach {
      -webkit-line-clamp: 3;
      line-clamp: 3;
    }
  }
</style>
