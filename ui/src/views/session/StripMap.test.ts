import { render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LineState } from '$lib/ui/lineStage';
import { setMotion } from '$lib/ui/motion';

import type { Station } from './page';
import StripMap from './StripMap.svelte';

const stations: Station[] = [
  { title: 'Plan', state: 'passed' },
  { title: 'Build', state: 'now' },
  { title: 'Review', state: 'ahead' },
];

const draw = (state: LineState) => {
  const { container } = render(StripMap, {
    props: { color: 'line:azure', state, stations, notes: ['', '', ''], pr: null, ci: null },
  });
  return (s: string) => container.querySelector(s);
};

describe('StripMap states mirror LineTrack', () => {
  it('working: dashed way ahead and the disc', () => {
    const q = draw('working');
    expect(q('.ahead')).not.toBeNull();
    expect(q('.ahead')!.getAttribute('style')).toContain('var(--ink-4)');
    expect(q('.disc')).not.toBeNull();
    expect(q('.pulse')).toBeNull();
  });

  it('ended: a small dot, nothing ahead', () => {
    const q = draw('ended');
    expect(q('.ahead')).toBeNull();
    expect(q('.disc')).toBeNull();
    expect(q('.end')).not.toBeNull();
  });

  it('merged: a ring, nothing ahead', () => {
    const q = draw('merged');
    expect(q('.ahead')).toBeNull();
    expect(q('.ring')).not.toBeNull();
  });

  it('needs: the amber lamp, nothing ahead', () => {
    const q = draw('needs');
    expect(q('.ahead')).toBeNull();
    expect((q('.lamp') as SVGElement).style.fill).toBe('var(--signal-mark)');
    expect(q('.pulse')).not.toBeNull();
  });
});

describe('StripMap without stations', () => {
  it('draws nothing and no NaN', () => {
    const { container } = render(StripMap, {
      props: { color: 'line:azure', state: 'failed', stations: [], notes: [], pr: null, ci: null },
    });
    expect(container.innerHTML).not.toContain('NaN');
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('StripMap notes', () => {
  it('passed and current stations print their note, stations ahead do not', () => {
    const { container } = render(StripMap, {
      props: {
        color: 'line:azure',
        state: 'working',
        stations,
        notes: ['Passed, started 09:12', 'Working, since 09:40', 'Ahead'],
        pr: null,
        ci: null,
      },
    });
    expect([...container.querySelectorAll('.note')].map((e) => e.textContent)).toEqual([
      'Passed, started 09:12',
      'Working, since 09:40',
    ]);
    expect(container.querySelector('li[data-state="ahead"] .note')).toBeNull();
  });
});

describe('StripMap motion (#734)', () => {
  const proto = Element.prototype as { animate?: unknown };
  const had = 'animate' in proto;
  const orig = proto.animate;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (!had) delete proto.animate;
    else proto.animate = orig;
  });

  it('a phase completes: the line, the dashes and the disc draw together, never on first render or backwards', async () => {
    const animate = vi.fn();
    proto.animate = animate;
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 800 } as DOMRect);
    setMotion('on');
    const at = (now: number) =>
      ['Plan', 'Build', 'Review', 'Ship'].map((title, i): Station => ({
        title,
        state: i < now ? 'passed' : i === now ? 'now' : 'ahead',
      }));
    const { container, rerender } = render(StripMap, {
      props: {
        color: 'line:azure',
        state: 'working',
        stations: at(1),
        notes: ['', '', '', ''],
        pr: null,
        ci: null,
      },
    });
    const q = (s: string) => container.querySelector(s);
    expect(animate).not.toHaveBeenCalled();
    await rerender({ stations: at(2) });
    expect(animate).toHaveBeenCalledTimes(4);
    expect(animate.mock.instances).toEqual([q('.trail'), q('.ahead'), q('.mark'), q('.mark')]);
    expect(animate.mock.calls[0]![0]).toEqual([{ transform: 'scaleX(0.5)' }, { transform: 'none' }]);
    expect(animate.mock.calls[1]![0]).toEqual([{ transform: 'scaleX(2)' }, { transform: 'none' }]);
    expect(animate.mock.calls[2]![0][0]).toEqual({ transform: 'translateX(-200px)' });
    await rerender({ stations: at(1) });
    expect(animate).toHaveBeenCalledTimes(4);
  });
});
