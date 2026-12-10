import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionInfo } from '$lib/gen';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { sessions } from '$lib/stores';

import ClaudeAnswer from './ClaudeAnswer.svelte';

const ID = '0199a6b2-0000-7000-8000-000000000005'; // billing Claude, in the mock state

let mock: MockControls;
let base: SessionInfo;

beforeEach(async () => {
  const created = createMockTransport();
  mock = created.controls;
  setTransport(created.transport);
  await sessions.load();
  base = sessions.get(ID)!;
});

const asking = (status: SessionInfo['status'] = 'working'): SessionInfo => ({
  ...base,
  status,
  claude: {
    ...base.claude!,
    question: { question: 'Which candidate?', options: ['Alpha', 'Beta', 'Gamma'], body_html: null },
  },
});

const writes = (): string[] =>
  mock.calls
    .filter((c) => c.cmd === 'session_write')
    .map((c) => new TextDecoder().decode((c.args as { data: Uint8Array }).data));

describe('ClaudeAnswer', () => {
  it('a draft prop prefills the reply field', () => {
    render(ClaudeAnswer, { session: asking(), draft: 'This failed' });
    expect((screen.getByTestId('claude-reply') as HTMLInputElement).value).toBe('This failed');
  });

  it('a multi-line draft keeps its line breaks and Shift+Enter does not send', async () => {
    render(ClaudeAnswer, { session: asking(), draft: 'fix A\nthen B' });
    const input = screen.getByTestId('claude-reply') as HTMLTextAreaElement;
    expect(input.value).toBe('fix A\nthen B');
    expect(input.rows).toBe(2);
    await fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(writes()).toEqual([]);
    await fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(writes()).toEqual(['\x1b[200~fix A\nthen B\x1b[201~', '\r']));
  });

  it('an option button sends the option text then Enter', async () => {
    const onleave = vi.fn();
    render(ClaudeAnswer, { session: asking(), onleave });
    await fireEvent.click(screen.getByRole('button', { name: 'Beta' }));
    await waitFor(() => expect(writes()).toEqual(['\x1b[200~Beta\x1b[201~', '\r']));
    await waitFor(() => expect(onleave).toHaveBeenCalled());
  });

  it('the reply sends the text then Enter, from the key or the Send button', async () => {
    render(ClaudeAnswer, { session: asking() });
    const input = screen.getByTestId('claude-reply') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'use \x1bpostgres' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(writes()).toEqual(['\x1b[200~use postgres\x1b[201~', '\r']));
    expect(input.value).toBe('');

    await fireEvent.input(input, { target: { value: 'again' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(writes().slice(2)).toEqual(['\x1b[200~again\x1b[201~', '\r']));
  });

  it('waits while Claude shows its own prompt', () => {
    render(ClaudeAnswer, { session: asking('needs_input') });
    for (const name of ['Alpha', 'Beta', 'Gamma'])
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('claude-reply') as HTMLInputElement).disabled).toBe(true);
  });

  it('shows the question with the needs icon and a Send button with the send icon', () => {
    const { container } = render(ClaudeAnswer, { session: asking() });
    expect(screen.getByText('Which candidate?')).toBeTruthy();
    expect(container.querySelector('use[href="#i-message-circle-question-mark"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Send' }).querySelector('use[href="#i-send"]')).not.toBeNull();
  });

  it("Claude's own prompt (needs_input, no question): its menu as buttons that write the raw digit", async () => {
    const onleave = vi.fn();
    const tail = 'Do you want to proceed?\n❯ 1. Yes\n  2. No, and tell Claude what to do\n\n Esc to cancel';
    render(ClaudeAnswer, { session: { ...base, status: 'needs_input' }, tail, onleave });
    expect(screen.getByTestId('claude-menu')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: /No, and tell Claude/ }));
    await waitFor(() => expect(writes()).toEqual(['2']));
    await waitFor(() => expect(onleave).toHaveBeenCalled());
  });
});
