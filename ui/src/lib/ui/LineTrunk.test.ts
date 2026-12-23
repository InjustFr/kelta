import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';

import LineTrunk from './LineTrunk.svelte';

const draw = (props: {
  variant?: 'head' | 'through' | 'row';
  dim?: boolean;
  color?: string | null;
  nest?: { first: boolean; last: boolean };
}) => {
  const { container } = render(LineTrunk, { props: { color: 'line:azure', ...props } });
  return container.querySelector('svg')!;
};

describe('LineTrunk (#912)', () => {
  it('through: the vertical trunk only', () => {
    const svg = draw({ variant: 'through' });
    expect(svg.dataset.variant).toBe('through');
    expect(svg.querySelectorAll('path')).toHaveLength(1);
    expect(svg.querySelector('path')!.getAttribute('d')).toBe('M8 0V28');
    expect(svg.querySelector('line')).toBeNull();
  });

  it('head: the 12×6 swatch and the trunk down', () => {
    const svg = draw({ variant: 'head' });
    expect(svg.dataset.variant).toBe('head');
    expect(svg.querySelector('path')!.getAttribute('d')).toBe('M2 14H14M8 14V28');
    expect(svg.querySelector('path')!.getAttribute('stroke-width')).toBe('6');
  });

  it('row: trunk, 45° branch and a lead to the right edge, the lead dims alone', () => {
    const svg = draw({ dim: true });
    expect(svg.dataset.variant).toBe('row');
    const [trunk, branch] = svg.querySelectorAll('path');
    expect(trunk!.getAttribute('d')).toBe('M8 0V52');
    expect(branch!.getAttribute('d')).toBe('M8 29L16 37H24');
    expect(svg.querySelector('line')!.getAttribute('x2')).toBe('100%');
    expect(svg.querySelector('.lead')!.classList.contains('dim')).toBe(true);
    expect(trunk!.closest('.lead')).toBeNull();
  });

  it.each([
    ['only child', true, true, 'M8 0V52M8 0L20 12V29l2 2'],
    ['first', true, false, 'M8 0V52M8 0L20 12V52'],
    ['middle', false, false, 'M8 0V52M20 0V52'],
    ['last', false, true, 'M8 0V52M20 0V29l2 2'],
  ])('nested row, %s: the child line runs right of the project line (#992)', (_, first, last, d) => {
    const svg = draw({ nest: { first, last } });
    const [trunk, branch] = svg.querySelectorAll('path');
    expect(trunk!.getAttribute('d')).toBe(d);
    expect(branch!.getAttribute('d')).toBe('M20 29L28 37H36');
    expect(svg.querySelector('line')!.getAttribute('x1')).toBe('36');
  });
});
