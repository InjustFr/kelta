import { describe, expect, it } from 'vitest';

import type { WorkItem } from '$lib/gen';

import { requestMessage, reviewing, rowsOf } from './review.svelte';

describe('review helpers', () => {
  it('rowsOf reads hunk line numbers and skips what is not a diff line', () => {
    const rows = rowsOf(
      '@@ -10,3 +10,4 @@ fn x(\n     let ip = 1;\n-    a();\n+    b();\n+    c();\n\\ No newline at end of file\n@@ -40,3 +41,3 @@\n+d\n',
    );
    expect(rows.map((r) => [r.kind, r.line])).toEqual([
      ['hunk', null],
      ['ctx', 10],
      ['del', 11],
      ['add', 11],
      ['add', 12],
      ['hunk', null],
      ['add', 41],
    ]);
  });

  it('requestMessage lists the line comments then the text', () => {
    const comments = [{ path: 'src/a.rs', line: 12, body: ' use x\n' }];
    expect(requestMessage(comments, 'and add a test')).toBe(
      'Review notes:\n- @src/a.rs#L12 — use x\n\nand add a test',
    );
    expect(requestMessage([], ' only text ')).toBe('only text');
    expect(requestMessage([], ' ')).toBe('');
  });

  it('reviewing needs an own open PR at turn or finished', () => {
    const w = (kind: string, state: string) => ({ kind, state: { kind: state } }) as unknown as WorkItem;
    expect(reviewing(w('ticket', 'pr_open'), 'turn')).toBe(true);
    expect(reviewing(w('ticket', 'pr_open'), 'finished')).toBe(true);
    expect(reviewing(w('ticket', 'pr_open'), 'working')).toBe(false);
    expect(reviewing({ ...w('ticket', 'pr_open'), auto_finish: true } as WorkItem, 'working')).toBe(true);
    expect(reviewing(w('review', 'pr_open'), 'turn')).toBe(false);
    expect(reviewing(w('ticket', 'merged'), 'turn')).toBe(false);
    expect(reviewing(null, 'turn')).toBe(false);
  });
});
