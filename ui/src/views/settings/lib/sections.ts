import { msg, t } from '$lib/i18n/index.svelte';
import { settings } from '$lib/stores';
import type { SettingsSectionId } from '$app/registry';

import { TRACKER_KEYS } from '../copy/worktree';

export const SECTION_ROOTS: Partial<Record<SettingsSectionId, readonly string[]>> = {
  general: ['app', 'window'],
  keys: ['keys'],
  terminal: ['terminal'],
  'linux-graphics': ['linux'],
  projects: ['env'],
  sources: ['sources', 'polling'],
  accounts: ['accounts', 'oauth'],
  claude: ['claude'],
  editors: ['editor'],
  worktree: ['worktree', 'work', 'tickets', 'session_templates', 'ports'],
  reviews: ['reviews'],
  notifications: ['notifications'],
  performance: ['performance', 'web'],
  tools: ['tools'],
};

export const TOML_ROOTS: Partial<Record<SettingsSectionId, readonly string[]>> = {
  terminal: ['themes'],
  triggers: ['triggers', 'commands', 'workflows'],
  plugins: ['plugins'],
};

export const SECTION_GROUPS: readonly { label: string | null; ids: readonly SettingsSectionId[] }[] = [
  {
    label: null,
    ids: ['general', 'projects', 'claude', 'terminal', 'keys', 'notifications', 'integrations', 'advanced'],
  },
  { label: msg('Tickets and pull requests'), ids: ['sources', 'reviews', 'tags'] },
];

export const PAGE_PARTS: Partial<Record<SettingsSectionId, readonly SettingsSectionId[]>> = {
  projects: ['worktree'],
  integrations: ['accounts', 'tools', 'plugins', 'triggers', 'editors'],
  advanced: ['performance', 'health', 'linux-graphics'],
};
export const pageOf = (id: SettingsSectionId): SettingsSectionId =>
  (Object.keys(PAGE_PARTS) as SettingsSectionId[]).find((p) => PAGE_PARTS[p]!.includes(id)) ?? id;

const TRACKER_SECTIONS: readonly SettingsSectionId[] = ['sources', 'reviews', 'tags'];
export const sectionShown = (id: SettingsSectionId): boolean =>
  settings.trackerViews || !TRACKER_SECTIONS.includes(id);

export const keyShown = (path: string): boolean => settings.trackerViews || !TRACKER_KEYS.includes(path);

export const ADVANCED: readonly string[] = [
  'app.log_level',
  'keys.list_keys',
  'keys.prefix_hint_ms',
  'keys.prefix_timeout_ms',
  'terminal.keyboard_protocol',
  'terminal.renderer',
  'terminal.minimum_contrast_ratio',
  'terminal.memory_cap_mb',
  'terminal.max_live_views',
  'terminal.view_scrollback',
  'terminal.session_host',
  'oauth',
  'claude.append_system_prompt',
  'claude.binary',
  'claude.extra_args',
  'claude.extra_hooks',
  'claude.hook_transport',
  'claude.ide_bridge',
  'claude.mcp_offer',
  'claude.hooks_offer',
  'claude.min_version',
  'claude.prompt_templates',
  'claude.queue_hold_pct',
  'claude.terminal_command',
  'editor.review_args',
  'work.on_start.transition_to',
  'work.on_start.comment',
  'work.on_pr.transition_to',
  'work.on_pr.comment',
  'work.on_merge.transition_to',
  'work.scratch_branch_template',
  'work.review_template',
  'worktree.slug_max',
  'worktree.type_map',
  'worktree.env_template',
  'worktree.cleanup',
  'ports',
  'worktree.fetch_timeout_secs',
  'session_templates',
  'reviews.ignore_globs',
  'reviews.nudge_template',
  'reviews.ticket_key_regex',
  'notifications.bell_background',
  'polling.min_secs',
  'web',
  'tools',
];

const advanced = new Set(ADVANCED);
export const isAdvanced = (path: string): boolean => advanced.has(path);
export const underAdvanced = (path: string): boolean =>
  ADVANCED.some((a) => path === a || path.startsWith(`${a}.`));

export const SECTION_BLURB: Partial<Record<SettingsSectionId, string>> = {
  general: msg('Appearance, startup and quit, the window and updates.'),
  keys: msg(
    'Matching uses physical keys. Mod is Cmd on macOS and Ctrl on Linux, where a focused terminal keeps plain Ctrl+letter and Ctrl+Shift+letter still reaches Kelta. An app prefix key followed by one key reaches every action.',
  ),
  terminal: msg('Fonts, scrollback, clipboard and keyboard behaviour of terminal panes.'),
  'linux-graphics': msg(
    'Workarounds applied before the web view starts. They need a restart; `kelta --safe-graphics` enables all of them for one launch.',
  ),
  accounts: msg(
    'Accounts connect trackers and code hosts. Tokens are kept in your system keychain or read from a CLI you already use, never in config files.',
  ),
  claude: msg(
    'How many Claude sessions run and what they cost, their profiles, and Kelta in Claude Code. The launch options under Advanced run commands.',
  ),
  editors: msg(
    'Editors Kelta can open files in. A preset set here replaces the one with the same name from a broader level.',
  ),
  worktree: msg('What Kelta does to branches and branch folders as work moves from start to merge.'),
  reviews: msg('Which pull / merge requests appear in the review lists.'),
  tags: msg(
    'Local tags: reminders you put on tickets and pull requests. Kept in Kelta, never sent to a tracker or code host.',
  ),
  notifications: msg('Desktop notifications and quiet hours.'),
  performance: msg('Memory use and how web views are kept.'),
  tools: msg('Buttons that open programs like lazygit in a pane, or apps like Fork.'),
  triggers: msg('Commands that run when something happens, such as a ticket starting. Plugins can add some.'),
  plugins: msg('Plugins add tools, triggers and screens. Each asks for the permissions it needs.'),
  projects: msg('Folders Kelta manages, with their repositories.'),
  integrations: msg('Accounts, tools, plugins, triggers and editors Kelta works with.'),
  advanced: msg('Memory use, problems Kelta found and workarounds you rarely need.'),
  sources: msg(
    'Boards you take tickets from, which projects they feed, how tickets route to a repository, and how often they refresh.',
  ),
};

export const SECTION_KEYWORDS: Partial<Record<SettingsSectionId, readonly string[]>> = {
  keys: [msg('shortcut'), msg('keyboard shortcuts'), msg('keybinding'), msg('hotkey')],
  worktree: [msg('worktree')],
  triggers: [msg('automation')],
  plugins: [msg('extensions')],
};

export interface SectionRow {
  label: string;
  keywords?: readonly string[];
  group?: string;
  anchor?: string;
}

export const SECTION_ROWS: Partial<Record<SettingsSectionId, readonly SectionRow[]>> = {
  claude: [
    {
      label: msg("Kelta's ticket tools in Claude Code"),
      keywords: [msg('mcp'), msg('install')],
      group: msg('Kelta in Claude Code'),
      anchor: 'claude-mcp',
    },
    {
      label: msg('Claude sessions started outside Kelta'),
      keywords: [msg('hooks')],
      group: msg('Kelta in Claude Code'),
      anchor: 'claude-hooks',
    },
    {
      label: msg('Profiles without a permission mode start in'),
      group: msg('Profiles'),
      anchor: 'claude-permission-mode',
    },
  ],
  notifications: [
    { label: msg('Test notification'), keywords: [msg('send a test')], anchor: 'notification-test' },
  ],
  accounts: [
    {
      label: msg('Add account'),
      keywords: [msg('token'), msg('github token'), msg('sign in')],
      anchor: 'add-account',
    },
  ],
  projects: [
    { label: msg('Create project from folder'), keywords: [msg('add project'), msg('new project')] },
  ],
  terminal: [
    {
      label: msg('Colours'),
      keywords: [msg('Dark theme'), msg('Light theme'), msg('Import a theme')],
      group: msg('Colours'),
      anchor: 'theme-picker',
    },
  ],
  tags: [{ label: msg('New tag'), keywords: [msg('label')] }],
  tools: [{ label: msg('Add tool'), keywords: [msg('lazygit')] }],
};

export const sectionLabel = (s: { id: string; label: string }): string => t(s.label);
