import { describe, expect, it, vi } from 'vitest';

import type { AnyComponent } from '$app/registry';

import { lazyComponents } from './lazy.svelte';

describe('lazyComponents.ensure', () => {
  it('settles once the component is stored, and loads once', async () => {
    const view = (() => {}) as unknown as AnyComponent;
    const loader = vi.fn(() => Promise.resolve({ default: view }));
    const first = lazyComponents.ensure('test:view', loader);
    expect(lazyComponents.get('test:view').component).toBeNull();
    await first;
    expect(lazyComponents.get('test:view').component).toBe(view);
    await lazyComponents.ensure('test:view', loader);
    expect(loader).toHaveBeenCalledOnce();
  });

  it('settles with the error stored, and retries after a reset', async () => {
    const loader = vi.fn(() => Promise.reject(new Error('offline')));
    await lazyComponents.ensure('test:broken', loader);
    expect(lazyComponents.get('test:broken').error?.message).toBe('offline');
    lazyComponents.reset('test:broken');
    await lazyComponents.ensure('test:broken', loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
