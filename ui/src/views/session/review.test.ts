import { beforeEach, describe, expect, it } from 'vitest';

import type { WorkItem, WorkItemId } from '$lib/gen';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { work } from '$lib/stores';

import { draftFor, requestMessage, ReviewDraft, reviewing, rowsOf } from './review.svelte';

describe('review helpers', () => {
  it('a new head_sha resets the review position and keeps the comments', () => {
    const d = new ReviewDraft('x' as WorkItemId);
    d.syncHead('aaa');
    Object.assign(d, { at: 1, focus: 7, note: 'half', noteAt: 'src/b.rs:7', scroll: 300 });
    d.viewed.add('src/a.rs');
    d.comments.push({ path: 'src/a.rs', line: 1, body: 'note' });
    d.syncHead('aaa');
    d.syncHead(undefined);
    expect([d.at, d.focus, d.note, d.scroll, d.viewed.size]).toEqual([1, 7, 'half', 300, 1]);
    d.syncHead('bbb');
    expect([d.at, d.focus, d.note, d.noteAt, d.scroll, d.viewed.size]).toEqual([0, 1, '', '', 0, 0]);
    expect(d.comments).toHaveLength(1);
  });

  it('rowsOf numbers rows in the new file and leaves deleted rows blank', () => {
    const rows = rowsOf(
      '@@ -10,3 +10,4 @@ fn x(\n     let ip = 1;\n-    a();\n+    b();\n+    c();\n\\ No newline at end of file\n@@ -40,3 +41,3 @@\n+d\n',
    );
    expect(rows.map((r) => [r.kind, r.line])).toEqual([
      ['hunk', null],
      ['ctx', 10],
      ['del', null],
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

describe('draftFor', () => {
  let mock: MockControls;

  beforeEach(async () => {
    const created = createMockTransport();
    mock = created.controls;
    setTransport(created.transport);
    work.byId = {};
    await work.load();
  });

  it('a draft survives remount and is cleared only by a successful send', async () => {
    const id = mock.state.work.find((w) => w.state.kind === 'pr_open')!.id;
    const d = draftFor(id);
    d.text = 'please also add docs';
    d.comments.push({ path: 'src/a.rs', line: 1, body: 'note' });
    expect(draftFor(id)).toBe(d);
    expect(draftFor(id).text).toBe('please also add docs');
    mock.failNext('work_send', { code: 'internal' });
    expect(await draftFor(id).send()).toBe(false);
    expect(draftFor(id).comments).toHaveLength(1);
    expect(draftFor(id).text).toBe('please also add docs');
    expect(await draftFor(id).send()).toBe(true);
    expect(draftFor(id).comments).toEqual([]);
    expect(draftFor(id).text).toBe('');
  });
});
