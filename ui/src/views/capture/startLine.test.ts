import { describe, expect, it } from 'vitest';

import { startLine } from './startLine';

describe('startLine (#944)', () => {
  it('says it waits while the item is queued, then that Claude started', () => {
    expect(startLine({ state: { kind: 'queued', pos: 0 } }, 'shop')).toEqual({
      queued: true,
      text: 'Waiting for a Claude slot in shop',
    });
    expect(startLine({ state: { kind: 'active' } }, 'shop')).toEqual({
      queued: false,
      text: 'Started Claude in shop',
    });
  });
});
