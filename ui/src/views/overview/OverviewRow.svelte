<script lang="ts">
  // One Overview row (DIRECTION §5.1): state icon, title, project, Claude or workflow icon, elapsed; a second line by state.
  import { t } from '$lib/i18n/index.svelte';
  import { isDecision, reasonOf, reasonOfRun, STATE_MARK } from '$lib/state';
  import { Icon, InlineConfirm, LineSwatch, LineTrack, StateIcon, relativeTime } from '$lib/ui';
  import { ICON_FOR } from '$lib/ui/icons';

  import { chordFor } from '../../shell/labels';
  import { questionOf } from '../work/phase';
  import { runTrack, type OverviewRow } from './overview';

  interface Props {
    row: OverviewRow;
    selected: boolean;
    /** Just entered Needs you: the background tint plays once. */
    tint: boolean;
    elapsed: string;
    /** The clock (ms) the last-output age reads. */
    now: number;
    onselect: () => void;
    onopen: () => void;
    onmenu: (e: MouseEvent) => void;
    ontinted: () => void;
    /** The inline confirm's question (⌘⌫ pressed once): it replaces the second line. */
    confirm: string | null;
  }

  let { row, selected, tint, elapsed, now, onselect, onopen, onmenu, ontinted, confirm }: Props = $props();

  const second = $derived.by(() => {
    if ((row.attempts ?? 1) > 1 && row.state === 'turn')
      return t('{n} attempts, keep one', { n: row.attempts ?? 1 });
    if (row.run) return reasonOfRun(row.run) ?? [row.run.phase, row.run.agent].filter(Boolean).join(' › ');
    const { session: s, outside: o } = row;
    if (o) return o.preview ?? '';
    if (!s) return '';
    switch (row.state) {
      case 'needs':
        return questionOf(s)?.question ?? s.claude?.preview ?? '';
      case 'working':
      case 'stalled':
        return [
          s.claude?.tasks.find((k) => k.state === 'in_progress')?.title ?? s.claude?.preview,
          s.last_output_ms != null && t('Last output {ago}', { ago: relativeTime(s.last_output_ms, now) }),
        ]
          .filter(Boolean)
          .join(' · ');
      case 'failed':
      case 'finished':
        return reasonOf(s) ?? s.claude?.preview ?? '';
      default:
        return s.claude?.preview ?? '';
    }
  });
  // A workflow that declares no meta.phases has no stations to show.
  const track = $derived(row.run?.phases.length ? runTrack(row.run) : null);
</script>

<button
  type="button"
  tabindex="-1"
  class="row"
  class:selected
  class:tint
  data-testid="overview-row"
  data-id={row.id}
  data-lane
  data-state={row.state}
  data-project={row.project?.id}
  aria-current={selected ? 'true' : undefined}
  onclick={onselect}
  ondblclick={onopen}
  oncontextmenu={(e) => {
    e.preventDefault();
    onmenu(e);
  }}
  onanimationend={ontinted}
>
  <span class="one">
    <StateIcon state={row.state} />
    <span class="title"
      >{#if row.key}<span class="key">{row.key}</span>{/if}{row.title}</span
    >
    {#if (row.attempts ?? 1) > 1}<LineTrack
        color={row.project?.color}
        compact
        at="build"
        attempts={row.attempts}
        state={isDecision(row.state) ? 'needs' : 'working'}
      />{/if}
    {#if row.project}<span class="project" title={row.project.name}
        ><LineSwatch color={row.project.color} /><span class="pname">{row.project.name}</span></span
      >{/if}
    <span class="obj"
      >{#if row.run}<Icon name={ICON_FOR.workflow} size={14} label={t('Workflow run')} />{:else}<Icon
          name={ICON_FOR.claude}
          size={14}
          label={t('Claude session')}
        />{/if}</span
    >
    <span class="elapsed k-num">{elapsed}</span>
  </span>
  <span class="two" title={[second, row.outside && t('outside Kelta')].filter(Boolean).join(' · ')}>
    {#if confirm}<InlineConfirm
        question={confirm}
        chord={chordFor('lane.drop') ?? 'mod+backspace'}
      />{:else}<span class="preview">{second}</span>{#if row.run && track}<span
          class="mini"
          role="img"
          aria-label={t('Phase {n} of {total}, {phase}', {
            n: track.indexOf('current') + 1,
            total: track.length,
            phase: row.run.phase,
          })}
          style:--dot={`var(--k-state-${STATE_MARK[row.state]})`}
          >{#each track as s, i (i)}<i class={s}></i>{/each}</span
        >{/if}{#if row.outside}<span class="outside">{second ? '· ' : ''}{t('outside Kelta')}</span>{/if}{/if}
  </span>
</button>

<style>
  .row {
    display: grid;
    align-content: center;
    width: 100%;
    height: var(--k-h-overview-row);
    padding: 0 var(--k-s3);
    border: 0;
    border-radius: var(--k-r-control);
    background: transparent;
    color: inherit;
    text-align: left;
  }
  .row:hover {
    background: var(--k-bg-hover);
  }
  .row.selected {
    background: var(--k-bg-selected-row);
  }
  .one {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    min-width: 0;
  }
  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--k-text-body);
    font-weight: 500;
  }
  .one :global(.k-line-track) {
    flex: none;
  }
  .key {
    margin-right: var(--k-s1);
  }
  .project {
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
    flex: none;
    max-width: 16ch;
    font-size: var(--k-text-meta);
    color: var(--k-fg-muted);
  }
  .pname {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .obj {
    display: inline-flex;
    color: var(--k-fg-muted);
  }
  .elapsed {
    min-width: 3ch;
    text-align: right;
    font-size: var(--k-text-meta);
    color: var(--k-fg-muted);
  }
  .two {
    min-width: 0; /* a grid item: without it the nowrap preview widens the track for both lines */
    overflow: hidden;
    display: flex;
    padding-left: 24px; /* the 16px state icon and its 8px gap */
    gap: var(--k-s1);
    white-space: nowrap;
    font-size: var(--k-text-meta);
    color: var(--k-fg-muted);
  }
  .preview {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .outside {
    flex: none;
  }
  .mini {
    flex: none;
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
  }
  .mini i {
    width: var(--k-dot-mini);
    height: var(--k-dot-mini);
    border-radius: 50%;
    background: var(--k-fg-muted);
  }
  .mini .current {
    background: var(--dot);
  }
  .mini .ahead {
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--k-line-strong);
  }
  .row.tint {
    animation: needs-tint var(--k-dur-tint) var(--k-ease) 1;
  }
  @keyframes needs-tint {
    from {
      background: var(--k-state-needs-tint);
    }
  }
</style>
