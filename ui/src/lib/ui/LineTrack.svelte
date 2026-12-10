<script lang="ts">
  // The compact line track (#650): one SVG, only 0°, 45° and 90°. The travelled part is the project's
  // line (4px), the way ahead is dashed, the mark says where the work stands. Colour is stroke only.
  // aria-hidden: the row carries the status word.
  import { projectLine } from '$lib/theme/projectColor';

  import { LINE_STAGES, stationPitch, trackBox, type LineStage, type LineState } from './lineStage';
  import { advance, amber, pulse } from './motion';

  interface Props {
    /** The project's stored colour (projectLine); none draws --ink-4. */
    color: string | null | undefined;
    /** A tracker stage, or a station index of `count`. */
    at: LineStage | number;
    /** The number of stations: a workflow's steps on Home, five for the tracker's stages. */
    count?: number;
    state?: LineState;
    /** More than one: the line splits into thin parallels (up to 3) before the current station. */
    attempts?: number;
    /** 200×24 for 24px rows; default 280×28 for 28px rows. */
    compact?: boolean;
    /** The 45° elbow off the project trunk (drawn at x = 2) on the left. */
    branch?: boolean;
    /** Home rows: the 6px line with a lead from x = 0 to the first station, and larger marks (#912). */
    lane?: boolean;
    /** The current station's name: the svg's tooltip. */
    station?: string;
  }

  let {
    color,
    at,
    count = 5,
    state = 'working',
    attempts = 1,
    compact = false,
    branch = false,
    lane = false,
    station,
  }: Props = $props();

  const W = $derived(trackBox(compact).W);
  const H = $derived(compact ? 24 : 28);
  const cy = $derived(H / 2);
  const x0 = $derived(trackBox(compact).x0);
  const step = $derived(stationPitch(count, compact));
  const disc = $derived((compact ? 6 : 7) + (lane ? 1 : 0));
  const lw = $derived(lane ? 6 : 4);
  const i = $derived(typeof at === 'number' ? at : LINE_STAGES.indexOf(at));
  const X = $derived(x0 + i * step);
  const end = $derived(W - x0);
  const line = $derived(projectLine(color) ?? { color: 'var(--ink-4)', cased: false });
  const ahead = $derived((state === 'working' || state === 'paused') && i < count - 1);
  const settled = $derived(state === 'merged' || state === 'released');
  const stations = $derived(
    Array.from({ length: count }, (_, k) => k).filter((k) => k !== i && (k < i || state !== 'failed')),
  );
  const n = $derived(Math.min(attempts, 3));
  const split = $derived(n > 1 && i > 0 ? X - step / 2 : X);
  const offsets = $derived(Array.from({ length: n > 1 ? n : 0 }, (_, k) => (k - (n - 1) / 2) * 4));

  let trail: SVGGElement | undefined;
  let mark: SVGGElement | undefined;
  let drawn: number | undefined;
  $effect(() => {
    const from = drawn;
    drawn = i;
    if (from !== undefined && from < i && trail && mark)
      advance(
        { trail, mark, ahead: trail.parentElement?.querySelector('.ahead') },
        { start: x0, from: x0 + from * step, to: X, end },
      );
  });
</script>

<svg
  class="k-line-track"
  width={W}
  height={H}
  viewBox="0 0 {W} {H}"
  aria-hidden="true"
  data-testid="line-track"
  data-state={state}
  data-at={at}
  data-station={station}
  class:settled
>
  {#if station}<title>{station}</title>{/if}
  {#if branch}
    <path
      class="branch"
      d="M2 {cy - 8} L10 {cy} H{x0}"
      fill="none"
      stroke-width="4"
      stroke-linejoin="round"
      style:stroke={line.color}
    />
  {/if}
  {#if lane}
    <line class="lead" x1="0" y1={cy} x2={x0} y2={cy} stroke-width={lw} style:stroke={line.color} />
    {#if line.cased}
      <line class="lead-cased" x1="0" y1={cy} x2={x0} y2={cy} stroke-width="1" style:stroke="var(--ground)" />
    {/if}
  {/if}
  {#if ahead}
    <line
      class="ahead"
      style:transform-origin="{end}px {cy}px"
      x1={X}
      y1={cy}
      x2={end}
      y2={cy}
      stroke-width="2"
      stroke-dasharray="2 4"
      stroke-linecap="round"
      style:stroke="var(--ink-4)"
    />
  {/if}
  <g class="trail" bind:this={trail} style:transform-origin="{x0}px {cy}px">
    {#if split > x0}
      <line
        class="travelled"
        x1={x0}
        y1={cy}
        x2={split}
        y2={cy}
        stroke-width={lw}
        style:stroke={line.color}
      />
      {#if line.cased}
        <line
          class="cased"
          x1={x0}
          y1={cy}
          x2={split}
          y2={cy}
          stroke-width="1"
          style:stroke="var(--ground)"
        />
      {/if}
    {/if}
  </g>
  {#each offsets as dy, k (k)}
    <path
      class="attempt"
      d="M{split} {cy} l{Math.abs(dy)} {dy} H{X}"
      fill="none"
      stroke-width="1.5"
      style:stroke={line.color}
    />
  {/each}
  {#each stations as k (k)}
    <circle
      class="station"
      class:passed={k < i}
      cx={x0 + k * step}
      {cy}
      r={lane ? (k < i ? 4 : 3) : k < i ? 3 : 2.5}
      stroke-width={k < i ? 2 : 1.5}
    />
  {/each}
  <g class="mark" bind:this={mark}>
    {#if state === 'working'}
      <circle
        class="train"
        cx={X}
        {cy}
        r={disc}
        stroke-width="2"
        style:fill="var(--ink-1)"
        style:stroke="var(--ground)"
      />
    {:else if state === 'needs'}
      <circle
        class="lamp"
        cx={X}
        {cy}
        r={disc}
        stroke-width="2"
        style:fill="var(--signal-mark)"
        style:stroke="var(--ground)"
        in:amber
      />
      <circle
        class="pulse"
        cx={X}
        {cy}
        r={disc}
        fill="none"
        stroke-width="2"
        style:stroke="var(--signal-mark)"
        in:pulse
      />
    {:else if state === 'failed'}
      <rect class="buffer" x={X - 1.5} y={cy - 8} width="3" height="16" style:fill="var(--fail)" />
    {:else if state === 'merged'}
      <circle
        class="ring"
        cx={X}
        {cy}
        r={lane ? 5 : 4}
        stroke-width="2"
        style:fill="var(--ground)"
        style:stroke="var(--ink-1)"
      />
    {:else if state === 'released'}
      <rect
        class="capsule"
        x={X - 9}
        y={cy - 5}
        width="18"
        height="10"
        rx="5"
        stroke-width="2"
        style:fill="var(--ground)"
        style:stroke="var(--ink-1)"
      />
    {:else if state === 'ended'}
      <circle class="end" cx={X} {cy} r={lane ? 4 : 3} style:fill="var(--ink-3)" />
    {:else}
      <rect class="pause" x={X - 3} y={cy - 4} width="2" height="8" style:fill="var(--ink-1)" />
      <rect class="pause" x={X + 1} y={cy - 4} width="2" height="8" style:fill="var(--ink-1)" />
    {/if}
  </g>
</svg>

<style>
  .k-line-track {
    display: block;
    flex: none;
    max-width: 100%;
    height: auto;
  }

  .k-line-track.settled {
    opacity: 0.55;
  }

  .station {
    fill: var(--ground);
    stroke: var(--ink-4);
  }

  .station.passed {
    stroke: var(--ink-1);
  }

  .settled .station {
    fill: var(--ink-1);
  }

  @media (forced-colors: active) {
    .station,
    .station.passed {
      stroke: CanvasText;
    }
  }

  .pulse {
    opacity: 0;
    transform-box: fill-box;
    transform-origin: center;
  }
</style>
