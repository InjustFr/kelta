import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pasteDroppedPaths, shellEscape } from './drop';
import { terminalPool, type PoolView } from './index';

describe('shellEscape', () => {
  it('leaves a plain path alone', () => {
    expect(shellEscape('/home/me/notes-1.2_final.txt')).toBe('/home/me/notes-1.2_final.txt');
    expect(shellEscape('/tmp/café 日本')).toBe('/tmp/café\\ 日本');
  });

  it('escapes spaces, quotes and every shell metacharacter', () => {
    expect(shellEscape('/tmp/my file.png')).toBe('/tmp/my\\ file.png');
    const special = ` \\'"()[]{}<>|;&*?$!#~\``;
    expect(shellEscape(special)).toBe([...special].map((c) => '\\' + c).join(''));
  });

  it('escapes a leading tilde so the shell does not expand it', () => {
    expect(shellEscape('~/x')).toBe('\\~/x');
  });
});

describe('pasteDroppedPaths', () => {
  const pasteText = vi.fn();
  let under: Element | null = null;
  beforeEach(() => {
    document.elementFromPoint = vi.fn(() => under);
    vi.spyOn(terminalPool, 'get').mockReturnValue({ pasteText } as unknown as PoolView);
  });
  afterEach(() => {
    Reflect.deleteProperty(document, 'elementFromPoint');
    pasteText.mockReset();
  });
  const terminal = (session: string): Element => {
    const host = document.createElement('div');
    host.dataset.terminal = '';
    host.dataset.session = session;
    return host.appendChild(document.createElement('canvas'));
  };

  it('pastes the escaped paths, space-joined with a trailing space, into the session under the point', () => {
    under = terminal('s1');
    pasteDroppedPaths(['a b', 'c'], 10, 20);
    expect(document.elementFromPoint).toHaveBeenCalledWith(10, 20);
    expect(terminalPool.get).toHaveBeenCalledWith('s1');
    expect(pasteText).toHaveBeenCalledExactlyOnceWith('a\\ b c ');
  });

  it('pastes nothing over a non-terminal element', () => {
    under = document.createElement('div');
    pasteDroppedPaths(['/x'], 1, 1);
    expect(pasteText).not.toHaveBeenCalled();
  });

  it('pastes nothing for an empty path list', () => {
    under = terminal('s1');
    pasteDroppedPaths([], 1, 1);
    expect(pasteText).not.toHaveBeenCalled();
  });
});
