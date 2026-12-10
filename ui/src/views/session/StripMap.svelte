<script lang="ts">
  // The run's phases as named stations on the project's line (#657): LineTrack's geometry at page scale.
  import { t } from '$lib/i18n/index.svelte';
  import { projectLine } from '$lib/theme/projectColor';
  import { compact, narrow } from '$lib/ui/density';

  import type { LineState } from '$lib/ui/lineStage';
  import { advance, amber, pulse } from '$lib/ui/motion';

  import type { Station } from './page';

  interface Props {
    color: string | null | undefined;
    state: LineState;
    stations: Station[];
    notes: string[];
    pr: string | number | null;
    ci: string | null;
  }

  let { color, state, stations, notes, pr, ci }: Props = $props();

  const n = $derived(stations.length);
  const at = $derived(stations.findIndex((s) => s.state === 'now' || s.state === 'failed'));
  const failed = $derived(state === 'failed');
  const ahead = $derived((state === 'working' || state === 'paused') && at < n - 1);
  const x = (i: number) => `${((i + 0.5) / n) * 100}%`;
  const g = $derived(
    compact.current
      ? { h: 40, cy: 28, w: 4, r: 3, disc: 7, ring: 5, bar: 9 }
      : { h: 80, cy: 40, w: 8, r: 5, disc: 12, ring: 8, bar: 14 },
  );
  const line = $derived(projectLine(color) ?? { color: 'var(--ink-4)', cased: false });

  let strip: HTMLDivElement | undefined;
  let drawn: number | undefined;
  $effect(() => {
    const from = drawn;
    drawn = at;
    const svg = strip?.querySelector('svg');
    const trail = svg?.querySelector('.trail');
    const mark = svg?.querySelector('.mark');
    if (from === undefined || from < 0 || from >= at || !svg || !trail || !mark) return;
    const w = svg.getBoundingClientRect().width;
    const px = (k: number) => ((k + 0.5) / n) * w;
    if (w)
      advance(
        { trail, mark, ahead: svg.querySelector('.ahead') },
        { start: px(0), from: px(from), to: px(at), end: px(n - 1) },
      );
  });
</script>

<div class="strip" data-testid="strip-map" bind:this={strip}>
  {#if n}
    <svg width="100%" height={g.h} aria-hidden="true">
      {#if ahead}
        <line
          class="ahead"
          style:transform-origin="{x(n - 1)}
          {g.cy}px"
          x1={x(at)}
          x2={x(n - 1)}
          y1={g.cy}
          y2={g.cy}
          stroke-width="3"
          stroke-dasharray="2 9"
          stroke-linecap="round"
          style:stroke="var(--rule-2)"
        />
      {/if}
      <g class="trail" style:transform-origin="{x(0)} {g.cy}px">
        <line
          class="travelled"
          x1={x(0)}
          x2={x(at)}
          y1={g.cy}
          y2={g.cy}
          stroke-width={g.w}
          style:stroke={line.color}
        />
        {#if line.cased}
          <line
            class="cased"
            x1={x(0)}
            x2={x(at)}
            y1={g.cy}
            y2={g.cy}
            stroke-width={g.w / 4}
            style:stroke="var(--ground)"
          />
        {/if}
      </g>
      {#each stations as s, i (i)}
        {#if i !== at}
          <circle
            cx={x(i)}
            cy={g.cy}
            r={g.r}
            stroke-width="2"
            style:fill="var(--ground)"
            style:stroke={s.state === 'passed' ? 'var(--ink-1)' : 'var(--ink-4)'}
          />
        {/if}
      {/each}
      <g class="mark">
        {#if failed}
          <line
            class="buffer"
            x1={x(at)}
            x2={x(at)}
            y1={g.cy - g.bar}
            y2={g.cy + g.bar}
            stroke-width="4"
            style:stroke="var(--fail)"
          />
        {:else if at >= 0 && state === 'merged'}
          <circle
            class="ring"
            cx={x(at)}
            cy={g.cy}
            r={g.ring}
            stroke-width="3"
            style:fill="var(--ground)"
            style:stroke="var(--ink-1)"
          />
        {:else if at >= 0 && state === 'ended'}
          <circle class="end" cx={x(at)} cy={g.cy} r={g.r} style:fill="var(--ink-3)" />
        {:else if at >= 0}
          {#if state === 'needs'}
            <circle
              class="lamp"
              cx={x(at)}
              cy={g.cy}
              r={g.disc}
              stroke-width={g.w / 2}
              style:fill="var(--signal-mark)"
              style:stroke="var(--ground)"
              in:amber
            />
            <circle
              class="pulse"
              cx={x(at)}
              cy={g.cy}
              r={g.disc}
              fill="none"
              stroke-width={g.w / 2}
              style:stroke="var(--signal-mark)"
              in:pulse
            />
          {:else}
            <circle
              class="disc"
              cx={x(at)}
              cy={g.cy}
              r={g.disc}
              stroke-width={g.w / 2}
              style:fill={line.color}
              style:stroke="var(--ground)"
            />
          {/if}
          {#if pr && !compact.current}
            <text class="pr" x={x(at)} y={g.cy + 3.5} text-anchor="middle">{pr}</text>
          {/if}
        {/if}
      </g>
    </svg>
  {/if}
  <ol aria-label={t('Phases')} style:grid-template-columns="repeat({n}, minmax(0, 1fr))">
    {#each stations as s, i (i)}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <li
        tabindex="0"
        data-state={s.state}
        aria-current={i === at ? 'step' : undefined}
        class:far={narrow.current && Math.abs(i - at) > 1}
        aria-label="{s.title}, {notes[i]}"
      >
        <span class="name"
          >{s.title}{#if i === at && ci}, {ci}{/if}</span
        >
        {#if s.state !== 'ahead'}<span class="note k-num">{notes[i]}</span>{/if}
        <span class="tip k-num" role="tooltip"><strong>{s.title}</strong>{notes[i]}</span>
      </li>
    {/each}
  </ol>
</div>

<style>
  .strip {
    position: relative;
    height: var(--k-h-strip);
    flex: none;
    background: var(--surface-1);
    border-block: 1px solid var(--rule-1);
  }

  svg {
    position: absolute;
    inset: 0;
    display: block;
  }

  ol {
    position: relative;
    display: grid;
    height: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    position: relative;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 6px 0 4px;
    text-align: center;
    font: var(--type-station);
    color: var(--ink-3);
  }

  li[data-state='passed'],
  li[aria-current] {
    color: var(--ink-1);
  }

  .name,
  .note {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 4px;
  }

  .note {
    font-weight: 500;
    color: var(--ink-3);
  }

  @media (max-height: 699px), (max-width: 1099px) {
    li {
      justify-content: flex-start;
      padding-top: 3px;
    }

    .note {
      display: none;
    }
  }

  .far .name {
    visibility: hidden;
  }

  .tip {
    display: none;
    position: absolute;
    top: 100%;
    left: 50%;
    transform: translateX(-50%);
    z-index: 2;
    padding: var(--k-s1) var(--k-s2);
    background: var(--surface-2);
    border: 1px solid var(--rule-2);
    font: var(--type-meta);
    color: var(--ink-1);
    width: max-content;
    max-width: 320px;
    white-space: normal;
    text-align: left;
    overflow-wrap: anywhere;
  }

  .tip strong {
    display: block;
  }

  li:first-child .tip {
    left: 0;
    transform: none;
  }

  li:last-child .tip {
    left: auto;
    right: 0;
    transform: none;
  }

  li:hover .tip,
  li:focus-visible .tip {
    display: block;
  }

  .pulse {
    opacity: 0;
    transform-box: fill-box;
    transform-origin: center;
  }

  .pr {
    font: var(--type-station);
    font-size: 10px;
    font-weight: 800;
    fill: var(--ground);
    font-variant-numeric: tabular-nums;
  }
</style>
