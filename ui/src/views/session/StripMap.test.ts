import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';

import type { LineState } from '$lib/ui/lineStage';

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
    expect(q('.disc')).not.toBeNull();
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
