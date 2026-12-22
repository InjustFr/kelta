import { render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'vitest';

import { createMockTransport } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { projects, sessions, work } from '$lib/stores';

import AppHeader from './AppHeader.svelte';
import { updates } from './updates.svelte';

afterEach(() => {
  updates.status = null;
});

describe('AppHeader', () => {
  it('keeps Update ready · Restart and the Settings gear here, and no other section tab', async () => {
    setTransport(createMockTransport().transport);
    await Promise.all([projects.load(), sessions.load(), work.load()]);
    render(AppHeader);
    expect(screen.queryByRole('button', { name: /Terminals/ })).toBeNull();
    expect(screen.queryByTestId('header-update')).toBeNull();
    expect(screen.getByTestId('header-settings-open').getAttribute('aria-label')).toBe('Settings');
    updates.status = { state: { type: 'ready', version: '9.9.9' } } as typeof updates.status;
    const update = await screen.findByTestId('header-update');
    expect(update.getAttribute('aria-label')).toBe('Update ready · Restart');
    expect(update.title).toContain('9.9.9');
  });
});
