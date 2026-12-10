import { render, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';

import { ticketPage } from '$lib/gen/fixtures';
import { t } from '$lib/i18n/index.svelte';
import { STATE_WORD } from '$lib/state';

import { PR, REVIEW, stage, type Stage } from '../work/stage';
import TicketRow from './TicketRow.svelte';

const mount = (at: Stage) =>
  render(TicketRow, {
    props: {
      item: ticketPage.items[0]!,
      rowKey: 'k',
      selected: false,
      picked: false,
      picking: false,
      standing: { stage: at, where: '' },
      groupBy: 'status',
      source: null,
      showAssignee: false,
      onselect: () => {},
      onopen: () => {},
      onpick: () => {},
    },
  });

describe('TicketRow (#665)', () => {
  it('is a Signal row whose title starts with its state mark', () => {
    const { container } = mount(stage(PR, 'broken'));
    expect(container.querySelector('button')!.classList.contains('k-signal-row')).toBe(true);
    expect(container.querySelector('[data-mark]')!.getAttribute('data-mark')).toBe('failed');
    expect(within(container).getByRole('img', { name: t(STATE_WORD.failed) })).toBeTruthy();
  });

  it('shows no mark while the ticket waits on others', () => {
    const { container } = mount(stage(REVIEW, 'wait'));
    expect(container.querySelector('[data-mark]')).toBeNull();
  });
});
