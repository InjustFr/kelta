// UI registries (BUILD_PLAN §2.4): pane kinds, tab headers, settings sections and sheets map to
// lazily loaded components. Every view is a dynamic import → its own chunk.
// Owners replace the stub components; the keys and paths here are frozen.

import { msg } from '$lib/i18n/index.svelte';
import type { Component } from 'svelte';

import type { PaneContent } from '$lib/gen';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyComponent = Component<any>;
export type LazyComponent = () => Promise<{ default: AnyComponent }>;

export type PaneKind = PaneContent['kind'];
/** Pane kinds with a registered view (`empty` is rendered by the shell itself). */
export type RegisteredPaneKind = Exclude<PaneKind, 'empty'>;

/** Props every pane component receives from the shell's pane host. */
export interface PaneProps<K extends PaneKind = PaneKind> {
  projectId: string;
  tabId: string;
  paneId: string;
  content: Extract<PaneContent, { kind: K }>;
  /** Pane is currently visible (inactive tabs are not mounted; zoom hides siblings). */
  visible: boolean;
  focused: boolean;
}

export const paneRegistry: Record<RegisteredPaneKind, LazyComponent> = {
  terminal: () => import('../views/terminal/TerminalPane.svelte'),
  claude_runs: () => import('../views/terminal/WorkflowRunsPane.svelte'),
  welcome: () => import('../views/welcome/WelcomePane.svelte'),
  tickets: () => import('../views/tickets/TicketsPane.svelte'),
  ticket_detail: () => import('../views/tickets/TicketDetailPane.svelte'),
  reviews: () => import('../views/reviews/ReviewsPane.svelte'),
  review_detail: () => import('../views/reviews/ReviewDetailPane.svelte'),
  inbox: () => import('../views/inbox/InboxPane.svelte'),
  work_item: () => import('../views/work/StoryPanel.svelte'),
  settings: () => import('../views/settings/SettingsPane.svelte'),
  diagnostics: () => import('../views/diagnostics/DiagnosticsPane.svelte'),
  overview: () => import('../views/overview/OverviewPane.svelte'),
  workflow_board: () => import('../views/workflows/WorkflowBoardPane.svelte'),
  web: () => import('../views/web-tool/WebToolPane.svelte'),
  plugin_screen: () => import('../views/plugin-screen/PluginScreenPane.svelte'),
};

export function paneComponent(kind: PaneKind): LazyComponent | null {
  return kind === 'empty' ? null : paneRegistry[kind];
}

/** Work tab components (a tab linked to a work item): `work` = its header above the panes, `story` = the Story panel docked on its right. */
export type TabHeaderKey = 'work' | 'story';
export interface TabHeaderProps {
  projectId: string;
  workItemId: string;
}
export const tabHeaderRegistry: Record<TabHeaderKey, LazyComponent> = {
  work: () => import('../views/work/WorkContext.svelte'),
  story: () => import('../views/work/StoryPanel.svelte'),
};

/** Sheets (modal side panels) opened through `ui.openSheet(key, props)`. */
export type RegisteredSheetKey =
  | 'start_work'
  | 'start_batch'
  | 'work_new'
  | 'make_work'
  | 'link_ticket'
  | 'create_ticket'
  | 'onboarding'
  | 'project_new'
  | 'plugin_install'
  | 'tool_picker'
  | 'ship'
  | 'finish'
  | 'finish_merged'
  | 'merge'
  | 'fix'
  | 'work_dialog'
  | 'tracker.source_picker'
  | 'tickets.move'
  | 'tickets.comment'
  | 'reviews.comment'
  | 'workflow_run'
  | 'groom';
export const sheetRegistry: Record<RegisteredSheetKey, LazyComponent> = {
  start_work: () => import('../views/work/StartWorkSheet.svelte'),
  start_batch: () => import('../views/work/BatchStartSheet.svelte'),
  work_new: () => import('../views/work/NewWorkSheet.svelte'),
  /** props: { sessionId } (#502) */
  make_work: () => import('../views/work/MakeWorkSheet.svelte'),
  link_ticket: () => import('../views/work/LinkTicketSheet.svelte'),
  create_ticket: () => import('../views/work/CreateTicketSheet.svelte'),
  onboarding: () => import('../views/onboarding/OnboardingSheet.svelte'),
  project_new: () => import('../views/onboarding/ProjectNewSheet.svelte'),
  plugin_install: () => import('../views/plugins/InstallSheet.svelte'),
  tool_picker: () => import('../views/tools/ToolPicker.svelte'),
  ship: () => import('../views/work/ShipDialog.svelte'),
  finish: () => import('../views/work/FinishDialog.svelte'),
  finish_merged: () => import('../views/work/FinishMergedDialog.svelte'),
  merge: () => import('../views/work/MergeDialog.svelte'),
  fix: () => import('../views/work/FixSheet.svelte'),
  work_dialog: () => import('../views/work/WorkDialog.svelte'),
  /** props: { projectId } */
  'tracker.source_picker': () => import('../views/tickets/SourcePickerSheet.svelte'),
  /** props: { ticket } */
  'tickets.move': () => import('../views/tickets/MoveSheet.svelte'),
  /** props: { ticket: TicketRef } (#417) */
  'tickets.comment': () => import('../views/tickets/CommentDialog.svelte'),
  /** props: { review: ReviewRef } (#417) */
  'reviews.comment': () => import('../views/reviews/CommentSheet.svelte'),
  /** props: { ticket, workflows } (#233) */
  workflow_run: () => import('../views/tickets/WorkflowSheet.svelte'),
  /** Palette `Groom` (#145). */
  groom: () => import('../views/inbox/GroomSheet.svelte'),
};

export type SettingsSectionId =
  | 'health'
  | 'general'
  | 'keys'
  | 'terminal'
  | 'linux-graphics'
  | 'projects'
  | 'sources'
  | 'accounts'
  | 'claude'
  | 'editors'
  | 'worktree'
  | 'reviews'
  | 'tags'
  | 'notifications'
  | 'performance'
  | 'tools'
  | 'triggers'
  | 'plugins'
  | 'integrations'
  | 'advanced';

export interface SettingsSection {
  id: SettingsSectionId;
  label: string;
  icon: string;
  /** Owning lane (documentation). */
  owner: 'L4' | 'L8';
  /** Only shown on this platform. */
  platform?: 'linux' | 'macos';
  load: LazyComponent;
}

/** Props of a settings section component. */
export interface SettingsSectionProps {
  /** Layer being edited (`global` unless a project is selected). */
  layer: 'global' | 'project' | 'repo';
  projectId: string | null;
  repoId: string | null;
}

export const settingsSections: readonly SettingsSection[] = [
  {
    id: 'health',
    label: msg('Health'),
    icon: 'activity',
    owner: 'L4',
    load: () => import('../views/settings/sections/Health.svelte'),
  },
  {
    id: 'general',
    label: msg('General'),
    icon: 'settings',
    owner: 'L4',
    load: () => import('../views/settings/sections/General.svelte'),
  },
  {
    id: 'keys',
    label: msg('Keys'),
    icon: 'keyboard',
    owner: 'L4',
    load: () => import('../views/settings/sections/Keys.svelte'),
  },
  {
    id: 'terminal',
    label: msg('Terminal'),
    icon: 'square-terminal',
    owner: 'L4',
    load: () => import('../views/settings/sections/Terminal.svelte'),
  },
  {
    id: 'linux-graphics',
    label: msg('Linux graphics'),
    icon: 'monitor',
    owner: 'L4',
    platform: 'linux',
    load: () => import('../views/settings/sections/LinuxGraphics.svelte'),
  },
  {
    id: 'projects',
    label: msg('Projects'),
    icon: 'folder-git-2',
    owner: 'L4',
    load: () => import('../views/settings/sections/Projects.svelte'),
  },
  {
    id: 'sources',
    label: msg('Sources'),
    icon: 'list-tree',
    owner: 'L4',
    load: () => import('../views/settings/sections/Sources.svelte'),
  },
  {
    id: 'accounts',
    label: msg('Accounts'),
    icon: 'key-round',
    owner: 'L4',
    load: () => import('../views/settings/sections/Accounts.svelte'),
  },
  {
    id: 'claude',
    label: msg('Claude'),
    icon: 'bot',
    owner: 'L4',
    load: () => import('../views/settings/sections/Claude.svelte'),
  },
  {
    id: 'editors',
    label: msg('Editors'),
    icon: 'file-code',
    owner: 'L4',
    load: () => import('../views/settings/sections/Editors.svelte'),
  },
  {
    id: 'worktree',
    label: msg('Work items'),
    icon: 'git-branch',
    owner: 'L4',
    load: () => import('../views/settings/sections/Worktree.svelte'),
  },
  {
    id: 'reviews',
    label: msg('Reviews'),
    icon: 'git-pull-request',
    owner: 'L4',
    load: () => import('../views/settings/sections/Reviews.svelte'),
  },
  {
    id: 'tags',
    label: msg('Tags'),
    icon: 'tag',
    owner: 'L4',
    load: () => import('../views/settings/sections/Tags.svelte'),
  },
  {
    id: 'notifications',
    label: msg('Notifications'),
    icon: 'bell',
    owner: 'L4',
    load: () => import('../views/settings/sections/Notifications.svelte'),
  },
  {
    id: 'performance',
    label: msg('Performance'),
    icon: 'gauge',
    owner: 'L4',
    load: () => import('../views/settings/sections/Performance.svelte'),
  },
  {
    id: 'tools',
    label: msg('Tools'),
    icon: 'wrench',
    owner: 'L8',
    load: () => import('../views/plugins/sections/Tools.svelte'),
  },
  {
    id: 'triggers',
    label: msg('Triggers'),
    icon: 'zap',
    owner: 'L8',
    load: () => import('../views/plugins/sections/Triggers.svelte'),
  },
  {
    id: 'plugins',
    label: msg('Plugins'),
    icon: 'puzzle',
    owner: 'L8',
    load: () => import('../views/plugins/sections/Plugins.svelte'),
  },
  {
    id: 'integrations',
    label: msg('Integrations'),
    icon: 'plug',
    owner: 'L4',
    load: () => import('../views/settings/sections/Integrations.svelte'),
  },
  {
    id: 'advanced',
    label: msg('Advanced'),
    icon: 'gauge',
    owner: 'L4',
    load: () => import('../views/settings/sections/Advanced.svelte'),
  },
];

/** Props every sheet component receives (`ui.openSheet(key, props)` props are spread in). */
export interface SheetProps {
  onclose: () => void;
  [key: string]: unknown;
}
