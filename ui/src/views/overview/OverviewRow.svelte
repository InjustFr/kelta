<script lang="ts">
  // One Overview row (DIRECTION §5.1): state icon, title, project, Claude icon, elapsed; a second line by state.
  import { t } from '$lib/i18n/index.svelte';
  import { resolveProjectColor } from '$lib/theme';
  import { Icon, StateIcon } from '$lib/ui';
  import { ICON_FOR } from '$lib/ui/icons';

  import { questionOf } from '../work/phase';
  import type { OverviewRow } from './overview';

  interface Props {
    row: OverviewRow;
    selected: boolean;
    /** Just entered Needs you: the background tint plays once. */
    tint: boolean;
    elapsed: string;
    onselect: () => void;
    onopen: () => void;
    ontinted: () => void;
  }

  let { row, selected, tint, elapsed, onselect, onopen, ontinted }: Props = $props();

  const second = $derived.by(() => {
    const { session: s, outside: o } = row;
    if (o) return o.preview ?? '';
    if (!s) return '';
    switch (row.state) {
      case 'needs':
        return questionOf(s)?.question ?? s.claude?.preview ?? '';
      case 'working':
        return s.claude?.tasks.find((k) => k.state === 'in_progress')?.title ?? s.claude?.preview ?? '';
      case 'failed':
        return s.exit_code
          ? t('Exited with code {code}.', { code: s.exit_code })
          : (s.claude?.preview ?? t('Error'));
      default:
        return s.claude?.preview ?? '';
    }
  });
</script>

<button
  type="button"
  tabindex="-1"
  class="row"
  class:selected
  class:tint
  data-testid="overview-row"
  data-id={row.id}
  data-state={row.state}
  data-project={row.project?.id}
  aria-current={selected ? 'true' : undefined}
  onclick={onselect}
  ondblclick={onopen}
  onanimationend={ontinted}
>
  <span class="one">
    <StateIcon state={row.state} />
    <span class="title"
      >{#if row.key}<span class="k-mono key">{row.key}</span>{/if}{row.title}</span
    >
    {#if row.project}<span
        class="project"
        style:--project-color={resolveProjectColor(row.project.color) ?? 'var(--k-line)'}
        title={row.project.name}>{row.project.name}</span
      >{/if}
    <span class="obj"><Icon name={ICON_FOR.claude} size={14} label={t('Claude session')} /></span>
    <span class="elapsed k-num">{elapsed}</span>
  </span>
  <span class="two" title={[second, row.outside && t('outside Kelta')].filter(Boolean).join(' · ')}>
    <span class="preview">{second}</span>{#if row.outside}<span class="outside"
        >{second ? '· ' : ''}{t('outside Kelta')}</span
      >{/if}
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
    box-shadow: inset 2px 0 0 var(--k-accent);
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
  .key {
    margin-right: var(--k-s1);
  }
  .project {
    flex: none;
    max-width: 16ch;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-left: var(--k-s1);
    border-left: 3px solid var(--project-color);
    font-size: var(--k-text-meta);
    color: var(--k-fg-muted);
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
  .row.tint {
    animation: needs-tint var(--k-dur-tint) var(--k-ease) 1;
  }
  @keyframes needs-tint {
    from {
      background: var(--k-state-needs-tint);
    }
  }
</style>
