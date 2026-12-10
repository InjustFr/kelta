import { render } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';

import LineTrack from './LineTrack.svelte';
import type { LineStage, LineState } from './lineStage';
import { setMotion } from './motion';

const draw = (props: {
  at: LineStage | number;
  count?: number;
  state?: LineState;
  attempts?: number;
  compact?: boolean;
  branch?: boolean;
  lane?: boolean;
  color?: string | null;
}) => {
  const { container, rerender } = render(LineTrack, { props: { color: 'line:azure', ...props } });
  const q = (s: string) => container.querySelector<SVGElement>(s);
  return { rerender, q, all: (s: string) => container.querySelectorAll(s), svg: q('svg')! };
};

describe('LineTrack (#650)', () => {
  it('working: travelled 4px in the line, dashed ahead, ink train', () => {
    const { q, svg } = draw({ at: 'review' });
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('width')).toBe('280');
    expect(svg.getAttribute('height')).toBe('28');
    expect(svg.getAttribute('data-state')).toBe('working');
    expect(q('.travelled')!.style.stroke).toBe('var(--line-azure)');
    expect(q('.travelled')!.getAttribute('stroke-width')).toBe('4');
    expect(q('.ahead')!.getAttribute('stroke-dasharray')).toBeTruthy();
    expect(q('.ahead')!.style.stroke).toBe('var(--ink-4)');
    expect(q('.train')).not.toBeNull();
    expect(q('.lamp')).toBeNull();
    expect(q('.buffer')).toBeNull();
  });

  it('needs you: amber disc, nothing ahead', () => {
    const { q } = draw({ at: 'plan', state: 'needs' });
    expect(q('.lamp')!.style.fill).toBe('var(--signal-mark)');
    expect(q('.ahead')).toBeNull();
    expect(q('.travelled')).toBeNull(); // at Plan nothing is travelled yet
  });

  it('failed: a 3×16 red bar where it stopped', () => {
    const { q } = draw({ at: 'build', state: 'failed' });
    expect(q('.buffer')!.getAttribute('width')).toBe('3');
    expect(q('.buffer')!.getAttribute('height')).toBe('16');
    expect(q('.buffer')!.style.fill).toBe('var(--fail)');
    expect(q('.ahead')).toBeNull();
    expect(q('.train')).toBeNull();
  });

  it('attempts split into thin parallels', () => {
    const { all } = draw({ at: 'review', attempts: 3 });
    const paths = [...all('.attempt')];
    expect(paths).toHaveLength(3);
    for (const p of paths) {
      expect(p.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+ l(\d+(\.\d+)?) -?\1 H/); // 45°
      expect(p.getAttribute('stroke-width')).toBe('1.5');
    }
  });

  it.each([
    [false, [28, 84, 140, 196, 252]],
    [true, [20, 60, 100, 140, 180]],
  ])('five stations on the mockup pitch (compact %s)', (compact, xs) => {
    const { all } = draw({ at: 'plan', compact });
    const cx = [...all('.station, .train')].map((c) => Number(c.getAttribute('cx')));
    expect(cx.sort((a, b) => a - b)).toEqual(xs);
  });

  it('passed stations are r=3 with a 2px ink stroke, those ahead r=2.5 with 1.5px', () => {
    const { all } = draw({ at: 'review' });
    const stations = [...all('.station')];
    expect(stations.map((c) => c.classList.contains('passed'))).toEqual([true, true, false, false]);
    expect(stations.map((c) => [c.getAttribute('r'), c.getAttribute('stroke-width')])).toEqual([
      ['3', '2'],
      ['3', '2'],
      ['2.5', '1.5'],
      ['2.5', '1.5'],
    ]);
  });

  it('six steps: five circles and the mark spread over the track, the dashed line ends at W - x0', () => {
    const { all, q, svg } = draw({ at: 2, count: 6 });
    const cx = [...all('.station, .train')].map((c) => Number(c.getAttribute('cx')));
    expect(cx.sort((a, b) => a - b)).toEqual([
      28,
      28 + 44.8,
      28 + 2 * 44.8,
      28 + 3 * 44.8,
      28 + 4 * 44.8,
      252,
    ]);
    expect(all('.station')).toHaveLength(5);
    expect(Number(q('.train')!.getAttribute('cx'))).toBeCloseTo(28 + 2 * 44.8);
    expect(q('.ahead')!.getAttribute('x2')).toBe('252');
    expect(svg.getAttribute('data-at')).toBe('2');
  });

  it('one step: the mark alone at x0, no line, no NaN', () => {
    const { all, q, svg } = draw({ at: 0, count: 1 });
    expect(all('.station')).toHaveLength(0);
    expect(q('.train')!.getAttribute('cx')).toBe('28');
    expect(q('.ahead')).toBeNull();
    expect(q('.travelled')).toBeNull();
    expect(svg.outerHTML).not.toContain('NaN');
  });

  it('failed: no station past the bar', () => {
    const { all } = draw({ at: 'build', state: 'failed' });
    expect([...all('.station')].map((c) => c.getAttribute('cx'))).toEqual(['28']);
  });

  it('done: every station passed, the row dimmed', () => {
    const { all, svg } = draw({ at: 'done', state: 'merged' });
    expect(all('.station.passed')).toHaveLength(4);
    expect(svg.classList.contains('settled')).toBe(true);
  });

  it('merged: ring', () => expect(draw({ at: 'done', state: 'merged' }).q('.ring')).not.toBeNull());

  it('released: capsule', () =>
    expect(draw({ at: 'done', state: 'released' }).q('.capsule')!.getAttribute('rx')).toBe('5'));

  it('paused: two bars and the line ahead', () => {
    const { all, q } = draw({ at: 'build', state: 'paused' });
    expect(all('.pause')).toHaveLength(2);
    expect(q('.ahead')).not.toBeNull();
  });

  it('ended: a plain disc, nothing ahead, no ring', () => {
    const { q } = draw({ at: 'review', state: 'ended' });
    expect(q('.end')).not.toBeNull();
    expect(q('.ahead')).toBeNull();
    expect(q('.ring')).toBeNull();
  });

  it('compact is 200×24, the branch elbow is 45°', () => {
    const { svg, q } = draw({ at: 'build', compact: true, branch: true });
    expect(svg.getAttribute('width')).toBe('200');
    expect(svg.getAttribute('height')).toBe('24');
    expect(q('.branch')!.getAttribute('d')).toBe('M2 4 L10 12 H20');
  });

  it('Home lane: 6px line, a lead from x=0, larger marks (#912)', () => {
    const first = draw({ at: 0, count: 4, lane: true });
    expect(first.q('.travelled')).toBeNull();
    expect(first.q('.lead')!.getAttribute('x1')).toBe('0');
    expect(first.q('.lead')!.getAttribute('x2')).toBe('28');
    expect(first.q('.lead')!.getAttribute('stroke-width')).toBe('6');
    expect(first.q('.train')!.getAttribute('r')).toBe('8');
    expect(first.all('.station')[0]!.getAttribute('r')).toBe('3');
    const third = draw({ at: 2, count: 4, lane: true, color: 'line:teal-cased' });
    expect(third.q('.travelled')!.getAttribute('stroke-width')).toBe('6');
    expect(third.q('.lead-cased')!.style.stroke).toBe('var(--ground)');
    expect(third.all('.station')[0]!.getAttribute('r')).toBe('4');
    expect(draw({ at: 1, compact: true, lane: true }).q('.train')!.getAttribute('r')).toBe('7');
    expect(draw({ at: 1, state: 'merged', lane: true }).q('.ring')!.getAttribute('r')).toBe('5');
    expect(draw({ at: 1, state: 'ended', lane: true }).q('.end')!.getAttribute('r')).toBe('4');
    expect(draw({ at: 1 }).q('.lead')).toBeNull();
  });

  it('cased line and no colour', () => {
    expect(draw({ at: 'review', color: 'line:teal-cased' }).q('.cased')!.style.stroke).toBe('var(--ground)');
    expect(draw({ at: 'review', color: null }).q('.travelled')!.style.stroke).toBe('var(--ink-4)');
  });

  it('a phase completes: the line draws from where it was, never on first draw or backwards (#662)', async () => {
    const proto = Element.prototype as { animate?: unknown };
    const had = 'animate' in proto;
    const orig = proto.animate;
    const animate = vi.fn();
    proto.animate = animate;
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    setMotion('on');
    const { q, rerender } = draw({ at: 'build' });
    expect(animate).not.toHaveBeenCalled();
    await rerender({ color: 'line:azure', at: 'review' });
    expect(animate).toHaveBeenCalledTimes(4);
    expect(animate.mock.instances).toEqual([q('.trail'), q('.ahead'), q('.mark'), q('.mark')]);
    expect(animate.mock.calls[0]![0]).toEqual([{ transform: 'scaleX(0.5)' }, { transform: 'none' }]);
    expect(animate.mock.calls[1]![0]).toEqual([{ transform: 'scaleX(1.5)' }, { transform: 'none' }]);
    expect(animate.mock.calls[2]![0][0]).toEqual({ transform: 'translateX(-56px)' });
    expect(animate.mock.calls[3]![1]).toMatchObject({ delay: 420 });
    expect(q('.ahead')!.style.transformOrigin).toBe('252px 14px');
    await rerender({ color: 'line:azure', at: 'build' });
    expect(animate).toHaveBeenCalledTimes(4);
    vi.unstubAllGlobals();
    if (!had) delete proto.animate;
    else proto.animate = orig;
  });
});
