import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionWrite } from '$lib/ipc/commands';

import {
  draftOf,
  pause,
  paused,
  redirect,
  redirecting,
  REDIRECT_GAP_MS,
  resume,
  sendNote,
  setDraft,
  settle,
} from './plainSteer.svelte';

vi.mock('$lib/ipc/commands', () => ({ sessionWrite: vi.fn(async () => {}) }));
vi.mock('../../shell/hud.svelte', () => ({ hud: { show: vi.fn() } }));
vi.mock('$lib/stores', () => ({ toasts: { error: vi.fn() } }));

const write = vi.mocked(sessionWrite);
const writes = () => write.mock.calls.map((c) => c[1]);
const PASTE = (s: string) => `\x1b[200~${s}\x1b[201~`;

beforeEach(() => {
  vi.useFakeTimers();
  write.mockReset();
  write.mockResolvedValue(undefined);
  paused.clear();
  redirecting.clear();
  setDraft('s1', '');
});
afterEach(() => vi.useRealTimers());

describe('steering', () => {
  it('Send note is one paste then Enter and empties the draft', async () => {
    setDraft('s1', 'look at auth');
    expect(await sendNote('s1', 'look at auth')).toBe(true);
    expect(writes()).toEqual([PASTE('look at auth'), '\r']);
    expect(draftOf('s1')).toBe('');
  });

  it('a blank note sends nothing', async () => {
    expect(await sendNote('s1', '  ')).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });

  it('a failed send puts the text back', async () => {
    write.mockRejectedValueOnce(new Error('gone'));
    expect(await sendNote('s1', 'hello')).toBe(false);
    expect(draftOf('s1')).toBe('hello');
  });

  it('Redirect writes Esc alone, waits the gap, then pastes and presses Enter', async () => {
    const done = redirect('s1', 'do b instead');
    await vi.advanceTimersByTimeAsync(REDIRECT_GAP_MS - 1);
    expect(writes()).toEqual(['\x1b']);
    await vi.advanceTimersByTimeAsync(1);
    expect(await done).toBe(true);
    expect(writes()).toEqual(['\x1b', PASTE('do b instead'), '\r']);
  });

  it('a failing Esc sends nothing else and keeps the draft', async () => {
    write.mockRejectedValueOnce(new Error('gone'));
    const done = redirect('s1', 'do b instead');
    await vi.advanceTimersByTimeAsync(REDIRECT_GAP_MS * 2);
    expect(await done).toBe(false);
    expect(writes()).toEqual(['\x1b']);
    expect(draftOf('s1')).toBe('do b instead');
  });

  it('Pause writes Esc alone and marks the session paused; Continue sends continue and clears it', async () => {
    expect(await pause('s1')).toBe(true);
    expect(writes()).toEqual(['\x1b']);
    expect(paused.has('s1')).toBe(true);
    expect(await resume('s1')).toBe(true);
    expect(writes().slice(1)).toEqual([PASTE('continue'), '\r']);
    expect(paused.has('s1')).toBe(false);
  });

  it('a session working again is no longer paused', async () => {
    await pause('s1');
    settle('s1', false);
    expect(paused.has('s1')).toBe(true);
    settle('s1', true);
    expect(paused.has('s1')).toBe(false);
  });

  it('Redirect marks the session redirecting until it works again, and a failure clears it', async () => {
    const done = redirect('s1', 'do b instead');
    expect(redirecting.has('s1')).toBe(true);
    await vi.advanceTimersByTimeAsync(REDIRECT_GAP_MS);
    expect(await done).toBe(true);
    expect(redirecting.has('s1')).toBe(true);
    settle('s1', false);
    expect(redirecting.has('s1')).toBe(true);
    settle('s1', true);
    expect(redirecting.has('s1')).toBe(false);

    write.mockRejectedValueOnce(new Error('gone'));
    const failed = redirect('s1', 'again');
    await vi.advanceTimersByTimeAsync(REDIRECT_GAP_MS);
    expect(await failed).toBe(false);
    expect(redirecting.has('s1')).toBe(false);
  });
});
