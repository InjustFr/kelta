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
  import { t } from '$lib/i18n/index.svelte';
  import { STATE_MARK } from '$lib/state';
  import { InlineConfirm, LineTrack, LineTrunk } from '$lib/ui';
  import { compact } from '$lib/ui/density';

  import { chordFor } from '../../shell/labels';
  import { detailOf, shownState, trackOf, wordOf } from './lanes';
  import { isIdle, kindOf, type HomeRow, dropWhat } from './rows';

  interface Props {
    row: HomeRow;
    launcher?: HomeRow | null;
    nest?: { first: boolean; last: boolean } | undefined;
    selected: boolean;
    target?: boolean;
    time: string;
    confirm: string | null;
    onselect: () => void;
    onopen: () => void;
  }

  let {
    row,
    launcher = null,
    nest,
    selected,
    target = false,
    time,
    confirm,
    onselect,
    onopen,
  }: Props = $props();

  const shown = $derived(shownState(row));
  const word = $derived(wordOf(row));
  const detail = $derived(detailOf(row));
  const track = $derived(trackOf(row));
  const muted = $derived(!!launcher && !kindOf(row));
  const settled = $derived(muted || track?.state === 'merged' || track?.state === 'released');
  const color = $derived((launcher ?? row).project?.color);
  const label = $derived.by(() => {
    if (!launcher || !row.run) return '';
    const step = track?.station ?? row.run.phase;
    const own = row.project && row.project.id !== launcher.project?.id ? row.project.name : '';
    return [row.run.workflow, step && step !== 'Other' ? step : '', own].filter(Boolean).join(', ');
  });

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
  class:nested={!!launcher}
  class:muted
  class:confirming={!!confirm}
  data-nested={!!launcher || undefined}
  data-testid="home-row"
  data-id={row.id}
  data-lane
  data-terminal={row.terminal != null || undefined}
  data-state={row.state}
  data-dormant={((row.terminal != null || isIdle(row)) && row.session?.lifecycle === 'dormant') || undefined}
  data-target={target || undefined}
  data-project={row.project?.id}
  style:--trunk-end={track || (row.run && !launcher) ? undefined : 4}
  aria-selected={selected}
  aria-label={confirm ?? undefined}
  onclick={() => {
    onselect();
    onopen();
    dropRepeatClicks();
  }}
>
  <LineTrunk {color} dim={settled} {nest} />
  <span
    class="title"
    role="presentation"
    onpointerenter={() => hover(true)}
    onpointerleave={() => hover(false)}
    >{#if row.key}<span class="key">{`${row.key} `}</span>{/if}{row.title}{#if track && !launcher}<span
        class="k-visually-hidden">, {row.run?.workflow}, {track.station}</span
      >{/if}</span
  >
  {#if label}<span class="label">{label}</span>{/if}
  {#if track}
    <LineTrack {color} compact={compact.current} lane {...track} />
  {:else if row.run && !launcher}
    <span class="phase">{row.run.phase}</span>
  {/if}
  <span class="status">
    {#if confirm}<InlineConfirm
        question={confirm}
        what={dropWhat(row)}
        chord={chordFor('lane.drop') ?? 'mod+backspace'}
      />{:else if row.terminal != null}<span class="kind">{row.terminal}</span>{:else}{#if word}<span
          class="word"
          data-mark={STATE_MARK[shown]}>{t(word)}</span
        >{/if}{#if detail}<span class="detail">{word ? ', ' : ''}{detail}</span>{/if}{/if}
  </span>
  <span class="time k-num">{time}</span>
  {#if launcher}<span class="k-visually-hidden"
      >, {t('launched by {session}', { session: launcher.title })}</span
    >{/if}
  {#if tip}<span class="tip" role="tooltip">{row.key ? `${row.key} ` : ''}{row.title}</span>{/if}
</button>

<style>
  .row {
    position: relative;
    display: grid;
    grid-template-columns: var(--home-cols);
    align-items: center;
    width: 100%;
    grid-template-rows: minmax(0, 1fr) var(--k-h-lane);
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
  .nested .title {
    font: var(--type-meta);
    color: var(--ink-2);
    padding-left: calc(var(--k-s1) + var(--k-s5));
  }
  .label {
    grid-row: 1;
    grid-column: 4 / 6;
    align-self: end;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 var(--k-s2) 0 var(--k-s4);
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .muted > :global(.k-line-track) {
    opacity: 0.55;
  }
  .muted .word {
    color: var(--ink-2);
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
  .confirming > :is(.title, .label, :global(.k-line-track), .phase, .time) {
    display: none;
  }
  .confirming > :global(.k-line-trunk) {
    grid-column-end: 2;
  }
  .confirming .status {
    grid-row: 1 / 3;
    grid-column: 2 / -1;
    padding-left: var(--k-s1);
  }
  .confirming .status > :global(.k-inline-confirm) {
    flex-direction: column;
    gap: 0;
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
