<script lang="ts">
  import { tick, untrack } from 'svelte';

  import type { FeedbackThread, FileDiff, WorkItem, WorkItemId } from '$lib/gen';
  import { t, tn } from '$lib/i18n/index.svelte';
  import { workDiffText, workFeedback } from '$lib/ipc/commands';
  import { reviews, toasts } from '$lib/stores';
  import { reviewKey } from '$lib/stores/reducers';
  import { Button, HtmlContent, Menu, Tabs } from '$lib/ui';

  import { pageKeys } from '../../shell/pageKeys';
  import { prOf } from '../work/live';
  import { rowsOf, type ReviewDraft } from './review.svelte';

  interface Props {
    item: WorkItem;
    draft: ReviewDraft;
    active: boolean;
    against?: WorkItemId | null;
  }

  let { item, draft, active, against = null }: Props = $props();

  const TABS_MAX = 5;

  let root = $state<HTMLElement>();
  let files = $state<FileDiff[] | null>(null);
  let threads = $state<FeedbackThread[]>([]);
  let commenting = $state<number | null>(null);
  let menu = $state<{ x: number; y: number } | null>(null);

  const pr = $derived(prOf(item));
  const centre = (): HTMLElement | null =>
    root?.closest<HTMLElement>('[data-testid="session-centre"]') ?? null;
  const body = $derived(pr ? reviews.details[reviewKey(pr.ref)]?.data?.body_html : '');
  const parsed = $derived(
    (files ?? []).map((f) => {
      const rows = rowsOf(f.text);
      return {
        ...f,
        rows,
        add: rows.filter((r) => r.kind === 'add').length,
        del: rows.filter((r) => r.kind === 'del').length,
      };
    }),
  );
  const totals = $derived({
    add: parsed.reduce((n, f) => n + f.add, 0),
    del: parsed.reduce((n, f) => n + f.del, 0),
  });
  const file = $derived(parsed[draft.at]);
  const rows = $derived(file?.rows ?? []);
  const binary = $derived(/Binary files .* differ|GIT binary patch/.test(file?.text ?? ''));
  const starts = $derived(rows.flatMap((r, i) => (r.kind === 'hunk' ? [i + 1] : [])));
  const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
  const tabLabel = (p: string): string => {
    const shared = parsed.some((f) => f.path !== p && baseName(f.path) === baseName(p));
    return shared ? p.split('/').slice(-2).join('/') : baseName(p);
  };

  $effect(() => draft.syncHead(pr?.head_sha));

  $effect(() => {
    const id = item.id;
    const vs = against;
    void item.claude_at;
    let alive = true;
    untrack(() => {
      workDiffText({ id, against: vs })
        .then(async (f) => {
          if (!alive) return;
          files = f;
          draft.at = Math.min(draft.at, Math.max(f.length - 1, 0));
          await tick();
          const c = centre();
          if (alive && c) c.scrollTop = draft.scroll;
        })
        .catch((err: unknown) => {
          if (!alive) return;
          toasts.error(err, t('The change'));
          files = [];
        });
    });
    return () => (alive = false);
  });

  $effect(() => {
    const id = item.id;
    if (!(pr?.unresolved_threads ?? 0)) {
      threads = [];
      return;
    }
    let alive = true;
    workFeedback({ id })
      .then((f) => {
        if (alive) threads = f.threads.filter((x) => x.path && x.line != null);
      })
      .catch(() => {});
    return () => (alive = false);
  });

  function go(i: number): void {
    if (i < 0 || i >= parsed.length) return;
    draft.at = i;
    draft.focus = 1;
    commenting = null;
  }

  function line(d: number): void {
    draft.focus = Math.min(Math.max(draft.focus + d, 0), Math.max(rows.length - 1, 0));
  }

  function hunk(d: number): void {
    draft.focus =
      (d > 0 ? starts.find((s) => s > draft.focus) : starts.findLast((s) => s < draft.focus)) ?? draft.focus;
  }

  async function comment(): Promise<void> {
    const r = rows[draft.focus];
    if (r?.kind === 'del') {
      toasts.info(t('A deleted line is not in the new file: comment on a line next to it.'));
      return;
    }
    if (!file || r?.line == null) return;
    const key = `${file.path}:${draft.focus}`;
    if (key !== draft.noteAt) draft.note = '';
    draft.noteAt = key;
    commenting = draft.focus;
    await tick();
    root?.querySelector<HTMLInputElement>('[data-testid="diff-comment-input"]')?.focus();
  }

  function mark(): void {
    const p = file?.path;
    if (!p) return;
    if (draft.viewed.delete(p)) return;
    draft.viewed.add(p);
    go(draft.at + 1);
  }

  function commentKey(e: KeyboardEvent): void {
    if (e.key !== 'Enter' || commenting === null) return;
    e.preventDefault();
    const line = rows[commenting]?.line;
    if (draft.note.trim() && file && line != null)
      draft.comments.push({ path: file.path, line, body: draft.note.trim() });
    draft.note = '';
    commenting = null;
    root?.closest<HTMLElement>('[data-page]')?.focus();
    if (e.metaKey || e.ctrlKey) void draft.send();
  }

  function openFiles(e: MouseEvent): void {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { x: r.left, y: r.bottom + 4 };
  }

  $effect(() => {
    if (!active) return;
    return pageKeys({
      'diff.next_file': () => go(draft.at + 1),
      'diff.prev_file': () => go(draft.at - 1),
      'lane.next': () => line(1),
      'lane.prev': () => line(-1),
      'diff.next_hunk': () => hunk(1),
      'diff.prev_hunk': () => hunk(-1),
      ...(against ? {} : { 'diff.comment': () => void comment() }),
      'diff.viewed': mark,
    });
  });

  $effect(() => {
    void draft.at;
    void draft.focus;
    void tick().then(() =>
      root?.querySelector<HTMLElement>('[data-focused]')?.scrollIntoView?.({ block: 'nearest' }),
    );
  });

  $effect(() => {
    const c = centre();
    if (!c) return;
    const save = (): void => {
      draft.scroll = c.scrollTop;
    };
    c.addEventListener('scroll', save, { passive: true });
    return () => c.removeEventListener('scroll', save);
  });
</script>

<div class="diff" bind:this={root} data-testid="diff-view">
  <div class="title">
    <h2>{t('The change')}</h2>
    <span class="meta"
      >{tn('+{add} −{del} in {n} file', '+{add} −{del} in {n} files', parsed.length, {
        add: totals.add,
        del: totals.del,
      })}</span
    >
  </div>

  {#if !against && (body || item.claude_message)}
    <div class="summary" data-testid="diff-summary">
      <span class="label">{t("Claude's summary")}</span>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="summary-body" tabindex="0" role="region" aria-label={t("Claude's summary")}>
        {#if body}
          <HtmlContent html={body} />
        {:else}
          <p class="text">{item.claude_message}</p>
        {/if}
      </div>
    </div>
  {/if}

  {#if files && !parsed.length}
    <p class="empty">
      {against ? t('No difference between the two attempts.') : t('No change against the base branch.')}
    </p>
  {:else if file}
    <div class="box">
      <div class="files">
        {#if parsed.length <= TABS_MAX}
          <div class="tabs">
            <Tabs
              label={t('Files')}
              value={file.path}
              items={parsed.map((f) => ({
                id: f.path,
                label: `${tabLabel(f.path)} +${f.add} −${f.del}`,
                title: f.path,
                icon: draft.viewed.has(f.path) ? 'check' : undefined,
              }))}
              onchange={(p) => go(parsed.findIndex((f) => f.path === p))}
            />
          </div>
        {:else}
          <Button size="sm" variant="ghost" data-testid="diff-files" onclick={openFiles}
            >{tn('{n} file ▾', '{n} files ▾', parsed.length)}</Button
          >
        {/if}
        <span class="at" data-testid="diff-file-at"
          >{t('File {n} of {total}', { n: draft.at + 1, total: parsed.length })}</span
        >
      </div>
      <div class="code">
        {#if !rows.length}
          <p class="empty">
            {binary ? t('Binary file') : t('No content change')}
          </p>
        {/if}
        {#each rows as r, i (i)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            class="row"
            data-testid="diff-row"
            data-kind={r.kind}
            data-focused={i === draft.focus || undefined}
            aria-current={i === draft.focus ? 'true' : undefined}
            onclick={() => (draft.focus = i)}
          >
            <span class="gutter">{r.line ?? ''}</span>
            <span class="sign">{r.kind === 'add' ? '+' : r.kind === 'del' ? '−' : ''}</span>
            <span class="src">{r.text}</span>
          </div>
          {#if !against}
            {#each draft.comments.filter((c) => c.path === file.path && c.line === r.line) as c, k (k)}
              <p class="note"><b>{t('You')}</b> {c.body}</p>
            {/each}
            {#each threads.filter((th) => th.path === file.path && th.line === r.line) as th (th.id)}
              <p class="note"><b>{t('{who}, on this line:', { who: th.author })}</b> {th.body_md}</p>
            {/each}
          {/if}
          {#if commenting === i}
            <input
              class="comment"
              data-testid="diff-comment-input"
              placeholder={t('Comment on this line')}
              aria-label={t('Comment on this line')}
              bind:value={draft.note}
              onkeydown={commentKey}
              onblur={() => (commenting = null)}
            />
          {/if}
        {/each}
      </div>
    </div>
  {/if}
</div>

{#if menu}
  <Menu
    items={parsed.map((f) => ({
      id: f.path,
      label: f.path,
      icon: draft.viewed.has(f.path) ? 'check' : undefined,
    }))}
    x={menu.x}
    y={menu.y}
    lit
    label={t('Files')}
    onselect={(p) => {
      menu = null;
      go(parsed.findIndex((f) => f.path === p));
    }}
    onclose={() => (menu = null)}
  />
{/if}

<style>
  .diff {
    display: flex;
    flex-direction: column;
    gap: var(--k-s3);
    min-height: 100%;
  }

  .title {
    display: flex;
    align-items: baseline;
    gap: var(--k-s4);
  }

  h2 {
    margin: 0;
    font: var(--type-title);
  }

  .meta,
  .at,
  .empty {
    font: var(--type-meta);
    color: var(--ink-3);
  }

  .summary {
    display: flex;
    flex-direction: column;
    gap: var(--k-s1);
    padding: var(--k-s3) var(--k-s4);
    background: var(--surface-1);
    border: 1px solid var(--rule-1);
    border-radius: 8px;
    font: var(--type-meta);
    color: var(--ink-2);
  }

  .summary-body {
    max-height: 160px;
    overflow: auto;
  }

  .label {
    font: var(--type-label);
    color: var(--ink-3);
  }

  .text {
    margin: 0;
    white-space: pre-wrap;
  }

  .box {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--rule-1);
    border-radius: 8px;
    background: var(--ground);
    overflow: hidden;
  }

  .files {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    padding: var(--k-s1) var(--k-s2);
    border-bottom: 1px solid var(--rule-1);
  }

  .tabs {
    min-width: 0;
    overflow-x: auto;
  }

  .at {
    flex: none;
    margin-left: auto;
  }

  .code {
    flex: 1;
    overflow: auto;
    padding: var(--k-s2) 0;
    font: var(--type-code);
  }

  .row {
    display: flex;
    color: var(--ink-1);
  }

  .row[data-focused] {
    box-shadow: inset 2px 0 0 var(--focus);
  }
  @media (forced-colors: active) {
    .row[data-focused] {
      outline: 2px solid Highlight;
      outline-offset: -2px;
    }
  }

  .row[data-kind='hunk'] {
    color: var(--ink-3);
  }

  .row[data-kind='add'] {
    background: var(--diff-add-bg);
  }

  .row[data-kind='del'] {
    background: var(--diff-del-bg);
  }

  .gutter {
    flex: none;
    width: 44px;
    padding-right: var(--k-s2);
    text-align: right;
    color: var(--ink-3);
  }

  .sign {
    flex: none;
    width: 14px;
  }

  [data-kind='add'] .sign {
    color: var(--diff-add-mark);
  }

  [data-kind='del'] .sign {
    color: var(--diff-del-mark);
  }

  .src {
    white-space: pre;
  }

  .note {
    margin: 2px var(--k-s4) 2px 66px;
    padding: var(--k-s1) var(--k-s2);
    background: var(--surface-2);
    border: 1px solid var(--rule-2);
    border-radius: 6px;
    font: var(--type-meta);
    color: var(--ink-2);
  }

  .comment {
    margin: 2px var(--k-s4) 2px 66px;
    padding: var(--k-s1) var(--k-s2);
    font: var(--type-meta);
    color: var(--ink-1);
    background: var(--surface-1);
    border: 1px solid var(--rule-control);
    border-radius: 6px;
  }
</style>
