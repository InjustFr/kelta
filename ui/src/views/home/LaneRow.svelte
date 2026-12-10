<script module lang="ts">
  let releaseRepeatGuard: (() => void) | undefined;

  function dropRepeatClicks(): void {
    releaseRepeatGuard?.();
    const guard = (e: MouseEvent) => {
      if (e.detail < 2) return releaseRepeatGuard?.();
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener('click', guard, true);
    releaseRepeatGuard = () => {
      window.removeEventListener('click', guard, true);
      releaseRepeatGuard = undefined;
    };
  }
</script>

<script lang="ts">
  // One Home row (#658, #912): two lines. The name above; below it the project line, unbroken to the stations, then status word and time.
  import { t } from '$lib/i18n/index.svelte';
  import { STATE_MARK } from '$lib/state';
  import { InlineConfirm, LineTrack, LineTrunk } from '$lib/ui';
  import { compact } from '$lib/ui/density';

  import { chordFor } from '../../shell/labels';
  import { detailOf, shownState, trackOf, wordOf } from './lanes';
  import { isIdle, type HomeRow } from './rows';

  interface Props {
    row: HomeRow;
    selected: boolean;
    target?: boolean;
    time: string;
    /** The inline confirm's question (⌘⌫ pressed once): it replaces the status. */
    confirm: string | null;
    onselect: () => void;
    onopen: () => void;
  }

  let { row, selected, target = false, time, confirm, onselect, onopen }: Props = $props();

  const shown = $derived(shownState(row));
  const word = $derived(wordOf(row));
  const detail = $derived(detailOf(row));
  const track = $derived(trackOf(row));
  const settled = $derived(track?.state === 'merged' || track?.state === 'released');

  // The full title shows after 500 ms of hover: a one-shot, always cleared.
  let tip = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function hover(on: boolean): void {
    clearTimeout(timer);
    tip = false;
    if (on) timer = setTimeout(() => (tip = true), 500);
  }
  $effect(() => () => clearTimeout(timer));
</script>

<button
  type="button"
  id="home-row-{row.id}"
  role="option"
  tabindex="-1"
  class="row"
  class:selected
  class:target
  data-testid="home-row"
  data-id={row.id}
  data-lane
  data-terminal={row.terminal != null || undefined}
  data-state={row.state}
  data-dormant={((row.terminal != null || isIdle(row)) && row.session?.lifecycle === 'dormant') || undefined}
  data-target={target || undefined}
  data-project={row.project?.id}
  style:--trunk-end={track || row.run ? undefined : 4}
  aria-selected={selected}
  onclick={(e) => {
    onselect();
    if (!(e.target as Element).closest('.title')) return;
    onopen();
    dropRepeatClicks();
  }}
>
  <LineTrunk color={row.project?.color} dim={settled} />
  <span
    class="title"
    role="presentation"
    onpointerenter={() => hover(true)}
    onpointerleave={() => hover(false)}
    >{#if row.key}<span class="key">{`${row.key} `}</span>{/if}{row.title}{#if track}<span
        class="k-visually-hidden">, {row.run?.workflow}, {track.station}</span
      >{/if}</span
  >
  {#if track}
    <LineTrack color={row.project?.color} attempts={row.attempts} compact={compact.current} lane {...track} />
  {:else if row.run}
    <span class="phase">{row.run.phase}</span>
  {/if}
  <span class="status">
    {#if confirm}<InlineConfirm
        question={confirm}
        chord={chordFor('lane.drop') ?? 'mod+backspace'}
      />{:else if row.terminal != null}<span class="kind">{row.terminal}</span>{:else}{#if word}<span
          class="word"
          data-mark={STATE_MARK[shown]}>{t(word)}</span
        >{/if}{#if detail}<span class="detail">{word ? ', ' : ''}{detail}</span>{/if}{/if}
  </span>
  <span class="time k-num">{time}</span>
  {#if tip}<span class="tip" role="tooltip">{row.key ? `${row.key} ` : ''}{row.title}</span>{/if}
</button>

<style>
  .row {
    position: relative;
    display: grid;
    grid-template-columns: var(--home-cols);
    align-items: center;
    width: 100%;
    grid-template-rows: 1fr var(--k-h-lane);
    height: var(--k-h-lane-row);
    padding: 0;
    border: 0;
    border-bottom: 1px solid var(--rule-1);
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .row:hover:not(.selected) {
    background: var(--k-bg-hover);
  }
  .row.target {
    box-shadow: inset 2px 0 0 var(--signal);
  }
  .row.selected {
    background: var(--surface-1);
    box-shadow: inset 3px 0 0 var(--ink-1);
  }
  @media (forced-colors: active) {
    .row.target::before {
      content: '';
      position: absolute;
      inset: 0 auto 0 0;
      border-left: 3px solid CanvasText;
    }
  }
  .title {
    font: var(--type-lane);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 var(--k-s3) 0 var(--k-s1);
    grid-row: 1;
    grid-column: 2 / 4;
    align-self: end;
  }
  .row > :global(.k-line-track) {
    grid-row: 2;
    grid-column: 3;
  }
  .phase {
    grid-row: 2;
    grid-column: 3;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: var(--type-station);
    color: var(--ink-2);
  }
  .row[data-dormant] {
    color: var(--ink-3);
  }
  .key {
    color: var(--ink-3);
  }
  .status {
    grid-row: 2;
    font: var(--type-body);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-left: var(--k-s4);
  }
  .word {
    font-weight: 600;
  }
  .word[data-mark='needs'] {
    color: var(--signal-text);
  }
  .word[data-mark='failed'] {
    color: var(--fail);
  }
  .detail,
  .kind {
    color: var(--ink-3);
  }
  .time {
    grid-row: 2;
    font: var(--type-meta);
    text-align: right;
    color: var(--ink-3);
    white-space: nowrap;
    padding-right: var(--k-s2);
  }
  .tip {
    position: absolute;
    left: 28px;
    top: var(--k-h-lane-row);
    z-index: 1;
    max-width: min(600px, 90%);
    padding: var(--k-s1) var(--k-s2);
    background: var(--surface-2);
    border: 1px solid var(--rule-2);
    font: var(--type-meta);
    white-space: normal;
  }
</style>
