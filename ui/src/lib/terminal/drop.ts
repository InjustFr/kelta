// Dropped files (#524 Linux, #549 macOS): their paths are pasted shell-escaped, as other terminals do.

import { terminalPool, type TerminalView } from './index';

/** Backslash-escapes the characters a POSIX shell would split or expand in a dropped path. */
export function shellEscape(path: string): string {
  return path.replace(/[ \\'"()[\]{}<>|;&*?$!#~`]/g, '\\$&');
}

/** Pastes `paths` as one paste into the terminal under the client point (x, y): the drop step of Linux and macOS. */
export function pasteDroppedPaths(paths: string[], x: number, y: number): void {
  const id = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-terminal]')?.dataset.session;
  if (id && paths.length > 0)
    void terminalPool.get<TerminalView>(id)?.pasteText(paths.map(shellEscape).join(' ') + ' ');
}
