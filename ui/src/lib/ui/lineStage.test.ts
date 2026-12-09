import { describe, expect, it } from 'vitest';

import { lineStage, type LineStage } from './lineStage';

describe('lineStage (#650)', () => {
  it.each<[string | null, boolean, LineStage]>([
    ['Triage', false, 'plan'],
    ['Spec', false, 'plan'],
    ['Plan', false, 'plan'],
    ['Code', false, 'build'],
    ['Gate', false, 'build'],
    ['Review', false, 'review'],
    ['PR', false, 'review'],
    ['CI', false, 'review'],
    ['Ship', false, 'ship'],
    ['Build', false, 'build'],
    ['Done', false, 'done'],
    ['Merge', false, 'ship'],
    ['Deploy', false, 'ship'],
    ['Release', false, 'ship'],
    ['Merged', false, 'done'],
    ['Released', false, 'done'],
    ['Finished', false, 'done'],
    ['Backend', false, 'build'], // an unknown phase sits in Build
    [null, false, 'build'], // a plain session
    [null, true, 'review'], // a plain session with a PR
    ['Backend', true, 'review'],
  ])('%s (pr %s) is %s', (phase, pr, want) => expect(lineStage(phase, pr)).toBe(want));
});
