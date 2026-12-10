import { describe, expect, it } from 'vitest';

import type { SessionInfo } from '$lib/gen';

import { paneTitle, sessionTitle, toolIcon } from './labels';

const tool = (id: string, icon: string | null = null, label = id) => ({ id, label, icon });

describe('toolIcon (#377)', () => {
  it('honours a Lucide name or 1-2 characters, then a well-known tool, then the monogram', () => {
    expect(toolIcon(tool('k9s', 'cpu'))).toBe('cpu');
    expect(toolIcon(tool('k9s', 'ship-wheel'))).toBe('ship-wheel'); // outside the startup sprite (#388)
    expect(toolIcon(tool('k9s', 'K'))).toBe('K');
    expect(toolIcon(tool('k9s', 'K9'))).toBe('K9');
    expect(toolIcon(tool('lazygit', 'branch'))).toBe('git-branch'); // unknown name: not text either
    expect(toolIcon(tool('lazydocker'))).toBe('container');
    expect(toolIcon(tool('my-shell', null, 'Zsh'))).toBe('terminal');
    expect(toolIcon(tool('k9s'))).toBe('k9');
  });
});

describe('sessionTitle (#450)', () => {
  it('is the terminal title without its status glyph, else the name', () => {
    expect(sessionTitle({ name: 'claude', title: '✳ Kelta UI and IDE UX' })).toBe('Kelta UI and IDE UX');
    expect(sessionTitle({ name: 'claude', title: '⠂ Kelta UI and IDE UX' })).toBe('Kelta UI and IDE UX');
    expect(sessionTitle({ name: 'claude', title: '⠐ Kelta UI and IDE UX' })).toBe('Kelta UI and IDE UX');
    expect(sessionTitle({ name: 'claude', title: null })).toBe('claude');
    expect(sessionTitle({ name: 'claude', title: '  ✳ ' })).toBe('claude');
  });

  it('names the pane too', () => {
    const session = { name: 'claude', title: '✳ Kelta UI' } as SessionInfo;
    expect(paneTitle({ kind: 'terminal', session_id: 's' }, session)).toBe('Kelta UI');
  });
});
