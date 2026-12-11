import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FRAME_FALLBACK_MS, FrameScheduler, browserDriver } from './raf';

describe('browserDriver', () => {
  let frames: (() => void)[];

  beforeEach(() => {
    vi.useFakeTimers();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('runs the task from the timer when the armed frame never fires (page hidden or occluded)', () => {
    const scheduler = new FrameScheduler(browserDriver);
    const task = vi.fn();
    scheduler.schedule('ack', task);
    vi.advanceTimersByTime(FRAME_FALLBACK_MS);
    expect(task).toHaveBeenCalledTimes(1);
    expect(scheduler.armed).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('runs the task once when the frame comes first, and leaves no timer behind', () => {
    const scheduler = new FrameScheduler(browserDriver);
    const task = vi.fn();
    scheduler.schedule('ack', task);
    frames[0]!();
    expect(task).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(FRAME_FALLBACK_MS);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('owns no timer once cancelled, nor at idle', () => {
    const scheduler = new FrameScheduler(browserDriver);
    expect(vi.getTimerCount()).toBe(0);
    scheduler.schedule('ack', vi.fn());
    scheduler.cancel('ack');
    expect(scheduler.armed).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
