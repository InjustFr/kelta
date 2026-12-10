import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appInfo as sampleAppInfo } from '$lib/gen/fixtures';
import { createMockTransport } from '$lib/ipc/mock';
import { getTransport, setTransport } from '$lib/ipc/transport';

import ViewHeader from './ViewHeader.svelte';

// The native window calls; jsdom has no Tauri window.
const win = vi.hoisted(() => ({
  setTitle: vi.fn(),
  minimize: vi.fn(),
  toggleMaximize: vi.fn(),
  close: vi.fn(),
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => win }));

const children = createRawSnippet(() => ({ render: () => '<button>Act</button>' }));
const header = () => screen.getByTestId('view-header');

const realPlatform = Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform');

function customChrome(platform: string): void {
  Object.defineProperty(navigator, 'platform', { value: platform, configurable: true });
  const base = getTransport();
  setTransport({
    ...base,
    invoke: <T>(cmd: string, args?: Record<string, unknown> | Uint8Array) =>
      cmd === 'app_info'
        ? Promise.resolve({ ...sampleAppInfo, decorations: 'custom' } as T)
        : base.invoke<T>(cmd, args),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setTransport(createMockTransport().transport);
});

afterEach(() => {
  delete (navigator as { platform?: string }).platform;
  if (realPlatform) Object.defineProperty(Navigator.prototype, 'platform', realPlatform);
});

describe('ViewHeader', () => {
  it('shows the icon and title, and the right slot', () => {
    render(ViewHeader, { icon: 'radar', title: 'Overview', children });
    expect(screen.getByTestId('view-header-title').textContent).toContain('Overview');
    expect(screen.getByRole('button', { name: 'Act' })).toBeTruthy();
    expect(header().hasAttribute('data-tauri-drag-region')).toBe(true);
  });

  it('a state shows its word in place of the icon; meta renders after the title, before the right slot', () => {
    const meta = createRawSnippet(() => ({ render: () => '<span data-testid="m">Shop</span>' }));
    render(ViewHeader, { icon: 'radar', title: 'SHOP-142', runState: 'working', meta, children });
    const title = screen.getByTestId('view-header-title');
    expect(title.textContent).toContain('Working');
    expect(title.textContent).toContain('SHOP-142');
    expect(title.querySelector('[data-state="working"]')).not.toBeNull();
    const m = screen.getByTestId('m');
    expect(title.compareDocumentPosition(m)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(m.compareDocumentPosition(screen.getByRole('button', { name: 'Act' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('native decorations: the window title follows the header, no window buttons', async () => {
    const r = render(ViewHeader, { icon: 'radar', title: 'Overview' });
    await waitFor(() => expect(win.setTitle).toHaveBeenLastCalledWith('Overview'));
    expect(document.title).toBe('Overview');
    await r.rerender({ icon: 'radar', title: 'Settings' });
    await waitFor(() => expect(win.setTitle).toHaveBeenLastCalledWith('Settings'));
    expect(screen.queryByRole('button', { name: 'Close window' })).toBeNull();
  });

  it('bare: hidden, still sets the window title', async () => {
    render(ViewHeader, { icon: 'radar', title: 'Home', bare: true });
    await waitFor(() => expect(win.setTitle).toHaveBeenLastCalledWith('Home'));
    expect(header().classList.contains('bare')).toBe(true);
  });

  it('bare under Linux custom decorations keeps the bar for the window buttons', async () => {
    customChrome('Linux x86_64');
    render(ViewHeader, { icon: 'radar', title: 'Home', bare: true });
    await screen.findByRole('button', { name: 'Close window' });
    expect(header().classList.contains('bare')).toBe(false);
  });

  it('Linux custom decorations: Minimize, Maximize and Close window at the right end, after the slot', async () => {
    customChrome('Linux x86_64');
    render(ViewHeader, { icon: 'radar', title: 'Overview', children });
    await waitFor(() => expect(win.setTitle).toHaveBeenCalled()); // the first import of the mocked module settles first
    const close = await screen.findByRole('button', { name: 'Close window' });
    const act = screen.getByRole('button', { name: 'Act' });
    expect(act.compareDocumentPosition(screen.getByRole('button', { name: 'Minimize' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getByRole('button', { name: 'Maximize' })).toBeTruthy();
    await fireEvent.click(close);
    await waitFor(() => expect(win.close).toHaveBeenCalled());
  });

  it('macOS custom decorations: no Kelta window buttons', async () => {
    customChrome('MacIntel');
    render(ViewHeader, { icon: 'radar', title: 'Overview' });
    await waitFor(() => expect(header().dataset.custom).toBe('true'));
    expect(screen.queryByRole('button', { name: 'Close window' })).toBeNull();
  });
});
