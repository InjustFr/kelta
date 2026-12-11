import { describe, expect, it } from 'vitest';

import type { WorkState } from '$lib/gen';

import { startLine } from './startLine';

const line = (state: WorkState) => startLine({ state, branch: 'feat/x' }, 'shop');

describe('startLine (#944)', () => {
  it('says it waits while the item is queued, then that Claude started', () => {
    expect(line({ kind: 'queued', pos: 0 })).toEqual({
      queued: true,
      text: 'Waiting for a Claude slot in shop',
    });
    expect(line({ kind: 'active' })).toEqual({ queued: false, text: 'Started Claude in shop' });
  });

  it('does not say Started before Claude exists, nor after the start failed or was cancelled', () => {
    expect(line({ kind: 'starting' }).text).toBe('Starting Claude in shop');
    expect(line({ kind: 'failed', step: 'worktree', message: 'no space' }).text).toBe(
      'feat/x: start failed at worktree',
    );
    expect(line({ kind: 'finished' }).text).toBe('Finished feat/x');
  });
});
