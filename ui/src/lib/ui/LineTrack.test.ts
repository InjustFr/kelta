import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';

import LineTrack from './LineTrack.svelte';
import type { LineStage, LineState } from './lineStage';

const draw = (props: {
  at: LineStage;
  state?: LineState;
  attempts?: number;
  compact?: boolean;
  branch?: boolean;
  color?: string | null;
}) => {
  const { container } = render(LineTrack, { props: { color: 'line:azure', ...props } });
  const q = (s: string) => container.querySelector<SVGElement>(s);
  return { q, all: (s: string) => container.querySelectorAll(s), svg: q('svg')! };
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
    expect(q('.branch')!.getAttribute('d')).toBe('M2 4 L10 12 H16');
  });

  it('cased line and no colour', () => {
    expect(draw({ at: 'review', color: 'line:teal-cased' }).q('.cased')!.style.stroke).toBe('var(--ground)');
    expect(draw({ at: 'review', color: null }).q('.travelled')!.style.stroke).toBe('var(--ink-4)');
  });
});
