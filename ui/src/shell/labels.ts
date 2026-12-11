import { msg, t } from '$lib/i18n/index.svelte';
import type { PaneContent, SessionInfo, SessionKind, ToolInfo } from '$lib/gen';
import { effectiveChords } from '$lib/keys/manager';
import { defaultTitle } from '$lib/layout';
import { settings } from '$lib/stores';
import { currentPlatform, formatChord } from '$lib/ui/format';
import { isIconName } from '$lib/ui/icons';

export function sessionKindName(kind: SessionKind): string {
  switch (kind.type) {
    case 'editor':
      return kind.adapter;
    case 'tool':
      return kind.tool_id;
    default:
      return kind.type;
  }
}

export function sessionIcon(kind: SessionKind): string {
  switch (kind.type) {
    case 'claude':
      return 'bot';
    case 'editor':
      return 'file-code';
    case 'tool':
      return 'wrench';
    case 'setup':
      return 'play';
    default:
      return 'square-terminal';
  }
}

export function paneIcon(content: PaneContent, session: SessionInfo | null): string {
  switch (content.kind) {
    case 'terminal':
      return session ? sessionIcon(session.kind) : 'square-terminal';
    case 'web':
      return 'globe';
    case 'plugin_screen':
      return 'puzzle';
    case 'tickets':
      return content.mode === 'board' ? 'kanban' : 'ticket';
    case 'ticket_detail':
      return 'ticket';
    case 'reviews':
    case 'review_detail':
      return 'git-pull-request';
    case 'inbox':
      return 'inbox';
    case 'work_item':
      return 'git-branch';
    case 'settings':
      return 'settings';
    case 'diagnostics':
      return 'activity';
    case 'workflow_board':
      return 'kanban';
    case 'overview':
    case 'welcome':
      return 'radar';
    case 'empty':
      return 'square';
  }
}

/**
 * A session's one name: its terminal title (Claude Code sets the conversation's), else its spawn
 * name. The leading status glyph (`✳`, a braille spinner frame) is dropped: the lamp shows that state.
 */
export function sessionTitle(s: Pick<SessionInfo, 'name' | 'title'>): string {
  return s.title?.replace(/^[\p{So}\s]+/u, '').trim() || s.name;
}

export function paneTitle(content: PaneContent, session: SessionInfo | null): string {
  if (content.kind === 'terminal') return (session && sessionTitle(session)) || t('Terminal');
  return t(defaultTitle(content));
}

const RUN_STATUS: Record<string, string> = {
  running: msg('Working'),
  completed: msg('Finished'),
  failed: msg('Failed'),
  killed: msg('Stopped'),
  orphaned: msg('Stopped'),
  blocked: msg('Needs you'),
  done: msg('Finished'),
};
export function runStatusLabel(status: string): string {
  return t(RUN_STATUS[status] ?? status);
}

const TOOL_ICONS: Record<string, string> = {
  lazydocker: 'container',
  docker: 'container',
  lazygit: 'git-branch',
  gitui: 'git-branch',
  tig: 'git-branch',
  shell: 'terminal',
  terminal: 'terminal',
  bash: 'terminal',
  zsh: 'terminal',
  fish: 'terminal',
  editor: 'file-code',
  nvim: 'file-code',
  neovim: 'file-code',
  vim: 'file-code',
  helix: 'file-code',
  hx: 'file-code',
};

export function toolIcon(tool: Pick<ToolInfo, 'id' | 'label' | 'icon'>): string {
  const icon = tool.icon?.trim();
  if (icon && (isIconName(icon) || [...icon].length <= 2)) return icon;
  return TOOL_ICONS[tool.id] ?? TOOL_ICONS[tool.label.toLowerCase()] ?? tool.label.slice(0, 2);
}

export function chordFor(actionId: string): string | undefined {
  return effectiveChords(actionId, settings.value()?.keys ?? null)[0];
}

export function tip(text: string, id: string): string {
  const c = chordFor(id);
  return c ? `${text} (${formatChord(c).join(currentPlatform() === 'macos' ? '' : '+')})` : text;
}

export function runDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}
