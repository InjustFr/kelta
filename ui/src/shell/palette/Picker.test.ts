import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';

import Picker, { type PickerItem } from './Picker.svelte';

Element.prototype.scrollIntoView = () => {};

const list = (...ids: string[]): PickerItem[] => ids.map((id) => ({ id, label: id }));

function setup() {
  const onpick = vi.fn();
  const view = render(Picker, {
    props: {
      title: 'Find',
      placeholder: '',
      items: list('a', 'b', 'c'),
      query: '',
      onquery: () => {},
      onpick,
      onclose: () => {},
    },
  });
  const input = view.getByRole('combobox');
  const key = (k: string) => fireEvent.keyDown(input, { key: k });
  const selected = () =>
    view
      .getAllByRole('option')
      .find((o) => o.getAttribute('aria-selected') === 'true')
      ?.textContent?.trim();
  return { ...view, onpick, key, selected };
}

describe('Picker selection', () => {
  it('stays on the chosen item when the list is recomputed, reordered or grows (#972)', async () => {
    const { rerender, key, selected, onpick } = setup();
    await key('ArrowDown');
    await rerender({ items: list('a', 'b', 'c') });
    expect(selected()).toBe('b');
    await rerender({ items: list('new', 'c', 'a', 'b') });
    expect(selected()).toBe('b');
    await key('Enter');
    expect(onpick).toHaveBeenCalledWith('b', false);
  });

  it('moves to the first row when the chosen item is gone', async () => {
    const { rerender, key, selected, onpick } = setup();
    await key('ArrowDown');
    await rerender({ items: list('a', 'c') });
    expect(selected()).toBe('a');
    await key('ArrowDown');
    await key('Enter');
    expect(onpick).toHaveBeenCalledWith('c', false);
  });

  it('selects the first result when the query changes', async () => {
    const { rerender, key, selected } = setup();
    await key('ArrowDown');
    await rerender({ query: 'x' });
    expect(selected()).toBe('a');
  });
});
