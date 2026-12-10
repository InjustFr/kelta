import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toasts } from '$lib/stores';

import type { BaseRow } from '../views/home/rows';
import { arrivals } from './arrivals';

const START = 1_000_000;
const row = (id: string, since = START + 1, state: BaseRow['state'] = 'needs') =>
  ({
    id,
    state,
    since,
    title: id,
    key: id === 'a' ? 'SHOP-1' : null,
    session: null,
    item: null,
    run: null,
  }) as unknown as BaseRow;

beforeEach(() => toasts.clear());
afterEach(() => vi.restoreAllMocks());

describe('arrivals', () => {
  it('toasts a decision that arrived after start once, with Open on its page', () => {
    const announce = arrivals(START);
    announce([row('a')], true, null);
    announce([row('a')], true, null);
    expect(toasts.list).toHaveLength(1);
    expect(toasts.list[0]!.toast.text).toBe('Needs you: SHOP-1 a');
    expect(toasts.list[0]!.toast.action).toEqual({
      label: 'Open',
      command: 'decision.open',
      args: { id: 'a' },
    });
  });

  it('stays quiet for decisions older than start, on the Home list and on their own page', () => {
    const announce = arrivals(START);
    announce([row('old', START - 1)], true, null);
    announce([row('b')], false, null);
    announce([row('b')], true, null);
    announce([row('c')], true, 'c');
    expect(toasts.list).toEqual([]);
  });

  it('merges arrivals while its toast shows into one count that opens Home', () => {
    const announce = arrivals(START);
    announce([row('a')], true, null);
    announce([row('a'), row('b', START + 2)], true, null);
    expect(toasts.list).toHaveLength(1);
    expect(toasts.list[0]!.toast.text).toBe('2 need you');
    expect(toasts.list[0]!.toast.action?.command).toBe('overview.open');
  });

  it('words a Your turn arrival with its own word', () => {
    const announce = arrivals(START);
    announce([row('t', START + 1, 'turn')], true, null);
    expect(toasts.list[0]!.toast.text).toBe('Your turn: t');
  });

  it('toasts the same decision once while it stays in the queue, even when its since moves', () => {
    const announce = arrivals(START);
    announce([row('t', START + 1, 'turn')], true, null);
    toasts.clear();
    announce([row('t', START + 60_000, 'turn')], true, null);
    expect(toasts.list).toEqual([]);
  });

  it('toasts again when the decision left the queue and came back, or its kind changed', () => {
    const announce = arrivals(START);
    announce([row('t', START + 1, 'turn')], true, null);
    toasts.clear();
    announce([row('t', START + 2, 'needs')], true, null);
    expect(toasts.list).toHaveLength(1);
    toasts.clear();
    announce([], true, null);
    announce([row('t', START + 3, 'needs')], true, null);
    expect(toasts.list).toHaveLength(1);
  });

  it('stays quiet for the session of a pane in view, and still counts it as seen', () => {
    const announce = arrivals(START);
    const r = { ...row('p', START + 1, 'turn'), session: { id: 's1' } } as unknown as BaseRow;
    announce([r], true, null, ['s1']);
    announce([r], true, null);
    expect(toasts.list).toEqual([]);
  });

  it('tells Home a new question with its project and a state change with its name, once each', () => {
    const say = vi.fn();
    const announce = arrivals(START, say);
    const now = vi.spyOn(Date, 'now').mockReturnValue(START + 10);
    const q = {
      ...row('q'),
      project: { name: 'shop' },
      session: { claude: { question: { question: 'Redis?' } } },
    } as unknown as BaseRow;
    announce([q], false, null);
    announce([q], false, null);
    expect(say).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenLastCalledWith('Needs you: Redis?, shop');
    expect(toasts.list).toEqual([]);
    now.mockReturnValue(START + 10_000);
    announce([q, row('t', START + 2, 'turn')], false, null);
    expect(say).toHaveBeenLastCalledWith('t: Your turn');
  });

  it('merges a burst on Home into one count', () => {
    const say = vi.fn();
    const announce = arrivals(START, say);
    const now = vi.spyOn(Date, 'now').mockReturnValue(START + 10);
    announce([row('a')], false, null);
    announce([row('a'), row('b', START + 2)], false, null);
    expect(say).toHaveBeenLastCalledWith('2 need you');
    now.mockReturnValue(START + 3_000);
    announce([row('a'), row('b', START + 2), row('c', START + 3)], false, null);
    expect(say).toHaveBeenLastCalledWith('Needs you: c');
  });

  it('stays silent off Home', () => {
    const say = vi.fn();
    arrivals(START, say)([row('a')], true, null);
    expect(say).not.toHaveBeenCalled();
  });
});
