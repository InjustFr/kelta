import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';

import { t } from '$lib/i18n/index.svelte';
import { STATE_WORD, type RunState } from '$lib/state';

import Picker from '../../shell/palette/Picker.svelte';
import LaneRow from './LaneRow.svelte';
import { DECISION_WORD, type HomeRow } from './rows';

Element.prototype.scrollIntoView = () => {};

const STATES = Object.keys(STATE_WORD) as RunState[];

const row = (state: RunState): HomeRow => ({
  id: 'r1',
  title: 'r1',
  key: null,
  project: null,
  started: 0,
  since: 0,
  at: 0,
  session: null,
  outside: null,
  run: null,
  item: null,
  state,
});

describe('one word per state (#652)', () => {
  it.each(STATES)('%s reads the same on a Home row and in the palette', (state) => {
    const word = t(STATE_WORD[state]);
    const lane = render(LaneRow, {
      props: {
        row: row(state),
        selected: false,
        time: '4 min',
        confirm: null,
        onselect: () => {},
        onopen: () => {},
      },
    });
    expect(lane.container.querySelector('.word')!.textContent).toBe(word);
    const picker = render(Picker, {
      props: {
        title: 'Find',
        placeholder: '',
        items: [{ id: 'x', label: 'x', state }],
        query: '',
        onquery: () => {},
        onpick: () => {},
        onclose: () => {},
      },
    });
    expect(picker.container.querySelector('.state')!.textContent).toBe(word);
  });

  it('the decision panel names its kinds with the state words', () => {
    expect([DECISION_WORD.question, DECISION_WORD.turn, DECISION_WORD.failed, DECISION_WORD.keep]).toEqual([
      STATE_WORD.needs,
      STATE_WORD.turn,
      STATE_WORD.failed,
      STATE_WORD.turn,
    ]);
  });
});
