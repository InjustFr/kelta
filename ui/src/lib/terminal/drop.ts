import { terminalPool, type TerminalView } from './index';

/** Backslash-escapes the characters a POSIX shell would split or expand in a dropped path. */
export function shellEscape(path: string): string {
  return path.replace(/[ \\'"()[\]{}<>|;&*?$!#~`]/g, '\\$&');
}

export function pasteDroppedPaths(paths: string[], x: number, y: number): void {
  const id = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-terminal]')?.dataset.session;
  if (id && paths.length > 0)
    void terminalPool.get<TerminalView>(id)?.pasteText(paths.map(shellEscape).join(' ') + ' ');
}
