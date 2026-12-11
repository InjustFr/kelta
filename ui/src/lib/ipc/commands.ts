import type {
  AccountId,
  AccountKind,
  AccountTestResult,
  AppInfo,
  Assignee,
  AttachInfo,
  ClaudeRun,
  WorkflowRecentRun,
  WorkflowRunDetail,
  ClipboardKind,
  Column,
  Cursor,
  DeltaFile,
  FileDiff,
  Diagnostics,
  EditorTarget,
  EffectiveSettings,
  FinishMergedReport,
  Feedback,
  FinishOpts,
  GitStatus,
  JsonValue,
  Layer,
  LayerDoc,
  Layout,
  LayoutSaveResult,
  MergeMethod,
  PerfSnapshot,
  PermissionMode,
  Placement,
  PluginId,
  PluginInfo,
  PluginInstallPreview,
  PluginMethod,
  PrDraft,
  LocalTags,
  NextUp,
  NextUpItem,
  OutsideSession,
  ProjectDraft,
  ProjectId,
  TabId,
  ProjectInfo,
  ProjectPatch,
  RebaseOp,
  ReviewDetail,
  ReviewNotes,
  ReviewKind,
  ReviewPage,
  ReviewRef,
  Scope,
  ScreenInstanceId,
  ScreenOpenResult,
  OAuthDevicePrompt,
  SecretBackendStatus,
  SessionId,
  SendFile,
  SessionInfo,
  SinceYouLooked,
  SourceField,
  SourceHit,
  SpawnRequest,
  StartWorkPlan,
  SubscribeResult,
  TemplateCtx,
  TemplatePreview,
  TerminalPalette,
  TranscriptLine,
  Ticket,
  TicketDetail,
  TicketItem,
  TicketPage,
  TicketRef,
  ToolCheck,
  ToolHandle,
  ToolId,
  ToolInfo,
  ToolInstanceId,
  Transition,
  TriggerInfo,
  TriggerRun,
  TrustInfo,
  UiEvent,
  UpdateStatus,
  User,
  ValidationIssue,
  WorkflowInfo,
  WorkflowStart,
  WorkItem,
  WorkItemId,
  WorkSource,
  Who,
} from '$lib/gen';

import { getTransport, toIpcError, type IpcChannel } from './transport';

type NoArgs = Record<string, never>;

export interface LayerArgs {
  layer: Layer;
  project_id?: ProjectId | null;
  repo_id?: string | null;
}

export interface Commands {
  app_info: { args: NoArgs; result: AppInfo };
  app_ready: { args: { t_ms: number }; result: null };
  bench_mark: { args: { key: string; value: number }; result: null };
  events_subscribe: { args: { channel: IpcChannel<UiEvent> }; result: SubscribeResult };
  open_external: { args: { url: string }; result: null };
  perf_snapshot: { args: NoArgs; result: PerfSnapshot };
  diagnostics_run: { args: NoArgs; result: Diagnostics };
  clipboard_read: { args: { kind: ClipboardKind }; result: string };
  clipboard_write: { args: { kind: ClipboardKind; text: string }; result: null };
  notify_test: { args: NoArgs; result: null };
  claude_mcp_status: { args: NoArgs; result: boolean | null };
  claude_mcp_install: { args: NoArgs; result: null };
  claude_setup: { args: NoArgs; result: SessionInfo };
  claude_mcp_remove: { args: NoArgs; result: null };
  claude_permission_mode: { args: NoArgs; result: PermissionMode | null };
  claude_hooks_status: { args: NoArgs; result: boolean | null };
  claude_hooks_install: { args: NoArgs; result: null };
  claude_hooks_remove: { args: NoArgs; result: null };
  outside_list: { args: NoArgs; result: OutsideSession[] };
  outside_jump: { args: { id: string }; result: string | null };
  app_update_status: { args: NoArgs; result: UpdateStatus };
  app_update_check: { args: NoArgs; result: UpdateStatus };
  app_restart: { args: NoArgs; result: null };
  app_quit: { args: { stop: boolean }; result: null };
  app_close: { args: NoArgs; result: null };
  window_detach: { args: { project_id: ProjectId; tab_id: TabId }; result: null };
  settings_schema: { args: NoArgs; result: JsonValue };
  settings_effective: { args: { project_id?: ProjectId | null }; result: EffectiveSettings };
  settings_layer_get: { args: LayerArgs; result: LayerDoc };
  settings_set: { args: LayerArgs & { path: string; value: JsonValue }; result: EffectiveSettings };
  settings_reset: { args: LayerArgs & { path: string }; result: EffectiveSettings };
  settings_validate: { args: { layer: Layer; text: string }; result: ValidationIssue[] };
  settings_write_raw: { args: LayerArgs & { text: string }; result: EffectiveSettings };
  settings_open_file: { args: LayerArgs; result: SessionInfo };
  template_preview: { args: { path: string; template: string }; result: TemplatePreview };
  repo_trust: {
    args: { project_id: ProjectId; repo_id: string; trust: boolean; sha256?: string };
    result: TrustInfo;
  };
  secret_set: { args: { secret_ref: string; value: string }; result: null };
  secret_delete: { args: { secret_ref: string }; result: null };
  secret_backends_status: { args: NoArgs; result: SecretBackendStatus[] };
  secret_unlock: { args: { passphrase: string; create: boolean }; result: null };
  oauth_device_start: {
    args: { kind: AccountKind; base_url: string; secret_ref: string };
    result: OAuthDevicePrompt;
  };
  oauth_device_finish: { args: { user_code: string }; result: null };
  oauth_device_cancel: { args: { user_code: string }; result: null };
  account_test: { args: { account_id: AccountId }; result: AccountTestResult };
  project_list: { args: NoArgs; result: ProjectInfo[] };
  project_detect: { args: { path: string }; result: ProjectDraft };
  project_create: { args: { draft: ProjectDraft }; result: ProjectInfo };
  project_update: { args: { id: ProjectId; patch: ProjectPatch }; result: ProjectInfo };
  project_remove: { args: { id: ProjectId; kill_sessions: boolean }; result: null };
  project_open: { args: { id: ProjectId }; result: ProjectInfo };
  project_close: { args: { id: ProjectId; kill_sessions: boolean }; result: ProjectInfo };
  project_activate: { args: { id: ProjectId }; result: ProjectInfo };
  project_reorder: { args: { ids: ProjectId[] }; result: null };
  layout_get: { args: { project_id: ProjectId }; result: Layout };
  layout_save: { args: { layout: Layout }; result: LayoutSaveResult };
  session_spawn: { args: { req: SpawnRequest }; result: SessionInfo };
  session_spawn_template: {
    args: { project_id: ProjectId; template_id: string; ctx: TemplateCtx; placement: Placement };
    result: SessionInfo[];
  };
  session_attach: {
    args: {
      id: SessionId;
      cols: number;
      rows: number;
      channel: IpcChannel<ArrayBuffer | Uint8Array | number[]>;
    };
    result: AttachInfo;
  };
  session_detach: { args: { id: SessionId; generation: number }; result: null };
  session_write: { args: { id: SessionId; data: Uint8Array }; result: null };
  session_resize: { args: { id: SessionId; cols: number; rows: number }; result: null };
  session_ack: { args: { id: SessionId; generation: number; bytes: number }; result: null };
  ui_pong: { args: { nonce: number }; result: null };
  session_kill: { args: { id: SessionId; force: boolean }; result: null };
  session_stop: { args: { id: SessionId }; result: null };
  session_restart: { args: { id: SessionId }; result: SessionInfo };
  session_rename: { args: { id: SessionId; name: string }; result: SessionInfo };
  session_list: { args: { project_id?: ProjectId | null }; result: SessionInfo[] };
  session_mark_seen: { args: { id: SessionId }; result: null };
  session_claim: { args: { id: SessionId; ticket: TicketRef | null; worktree: string }; result: WorkItem };
  session_text_tail: { args: { id: SessionId; max_lines: number }; result: string };
  claude_runs_list: { args: { id: SessionId }; result: ClaudeRun[] };
  claude_run_tail: { args: { id: SessionId; run_id: string; agent_id: string }; result: TranscriptLine[] };
  workflow_runs_recent: { args: NoArgs; result: WorkflowRecentRun[] };
  workflow_run_detail: { args: { session_uuid: string; run_id: string }; result: WorkflowRunDetail };
  terminal_set_palette: { args: { palette: TerminalPalette }; result: null };
  tracker_list: {
    args: {
      scope: Scope;
      source_id?: string | null;
      view_id?: string | null;
      cursor?: Cursor | null;
      refresh: boolean;
      who?: Who | null;
    };
    result: TicketPage;
  };
  tracker_get: { args: { ticket: TicketRef }; result: TicketDetail };
  tracker_columns: { args: { source_id: string }; result: Column[] };
  tracker_fields: { args: { source_id: string }; result: SourceField[] };
  tracker_transitions: { args: { ticket: TicketRef }; result: Transition[] };
  tracker_transition: {
    args: { ticket: TicketRef; transition_id: string; fields?: JsonValue | null };
    result: Ticket;
  };
  tracker_move: {
    args: { ticket: TicketRef; column_id: string; source_id?: string | null };
    result: Ticket;
  };
  tracker_comment: { args: { ticket: TicketRef; markdown: string }; result: null };
  tracker_append_body: { args: { ticket: TicketRef; markdown: string }; result: null };
  tracker_create: { args: { project_id: ProjectId; title: string; body_md: string }; result: Ticket };
  tracker_assign: { args: { ticket: TicketRef; assignee: Assignee }; result: Ticket };
  tracker_assignable_users: { args: { ticket: TicketRef; query: string }; result: User[] };
  tracker_priorities: { args: { ticket: TicketRef }; result: string[] };
  tracker_set_priority: { args: { ticket: TicketRef; priority: string }; result: Ticket };
  tracker_set_blocked: { args: { ticket: TicketRef; blocked: boolean }; result: Ticket };
  tracker_refine: { args: { ticket: TicketRef; project_id?: ProjectId | null }; result: string };
  workflows_list: { args: { ticket: TicketRef }; result: WorkflowInfo[] };
  workflows_in: { args: { project_id: ProjectId }; result: WorkflowInfo[] };
  workflow_run: {
    args: { ticket: TicketRef; workflow: string; project_id?: ProjectId | null };
    result: WorkflowStart;
  };
  workflow_run_on: {
    args: { project_id: ProjectId; workflow: string; review: ReviewRef | null };
    result: WorkflowStart;
  };
  tracker_search: { args: { scope: Scope; text: string }; result: TicketItem[] };
  tracker_sources: { args: { account_id: AccountId; query: string }; result: SourceHit[] };
  next_up_list: { args: NoArgs; result: NextUp };
  next_up_put: { args: { item: NextUpItem }; result: null };
  next_up_remove: { args: { ticket: TicketRef }; result: null };
  ticket_seen: { args: { tickets: TicketRef[] }; result: null };
  tags_get: { args: NoArgs; result: LocalTags };
  tags_set: { args: { tags: LocalTags }; result: LocalTags };
  review_list: { args: { scope: Scope; kind: ReviewKind; refresh: boolean }; result: ReviewPage };
  review_get: { args: { review: ReviewRef }; result: ReviewDetail };
  review_approve: { args: { review: ReviewRef; head_sha: string }; result: null };
  review_comment: { args: { review: ReviewRef; body: string }; result: null };
  review_request_changes: { args: { review: ReviewRef; body: string }; result: null };
  review_nudge: { args: { review: ReviewRef; who: string[]; comment: string | null }; result: null };
  review_set_draft: { args: { review: ReviewRef; draft: boolean }; result: null };
  work_plan: {
    args: { project_id: ProjectId | null; source: WorkSource; source_id?: string | null; another?: boolean };
    result: StartWorkPlan;
  };
  work_start: { args: { plan: StartWorkPlan }; result: WorkItem };
  work_list: { args: { project_id?: ProjectId | null }; result: WorkItem[] };
  work_resume: { args: { id: WorkItemId }; result: WorkItem };
  work_retry_step: { args: { id: WorkItemId; step: string }; result: WorkItem };
  work_create_pr: { args: { id: WorkItemId; draft: PrDraft }; result: WorkItem };
  work_finish: { args: { id: WorkItemId; opts: FinishOpts }; result: WorkItem };
  work_status: { args: { id: WorkItemId }; result: GitStatus };
  work_pr_draft: { args: { id: WorkItemId }; result: PrDraft };
  work_finish_merged: { args: { ids: WorkItemId[] }; result: FinishMergedReport };
  work_check_prs: { args: NoArgs; result: null };
  work_send: {
    args: {
      id: WorkItemId;
      prompt: string;
      files: SendFile[];
      threads?: string[] | null;
      feedback_at?: string | null;
    };
    result: WorkItem;
  };
  work_feedback: { args: { id: WorkItemId }; result: Feedback };
  work_rerequest_review: { args: { id: WorkItemId }; result: string[] };
  work_resolve_sent_threads: { args: { id: WorkItemId }; result: WorkItem };
  work_rebase: { args: { id: WorkItemId; op: RebaseOp }; result: WorkItem };
  work_push: { args: { id: WorkItemId; force: boolean }; result: WorkItem };
  work_link: { args: { id: WorkItemId; ticket: TicketRef; apply_side_effects: boolean }; result: WorkItem };
  work_create_ticket: {
    args: { id: WorkItemId; view_id: string; title: string; body_md: string; apply_side_effects: boolean };
    result: WorkItem;
  };
  work_status_all: { args: NoArgs; result: Record<WorkItemId, GitStatus> };
  work_diff: {
    args: {
      id: WorkItemId;
      delta?: boolean;
      from?: string | null;
      path?: string | null;
    };
    result: SessionInfo;
  };
  work_delta_files: { args: { id: WorkItemId }; result: DeltaFile[] };
  work_diff_text: { args: { id: WorkItemId }; result: FileDiff[] };
  work_mark_reviewed: { args: { id: WorkItemId }; result: WorkItem };
  work_set_note: { args: { id: WorkItemId; note: string | null }; result: WorkItem };
  work_left: { args: { id: WorkItemId }; result: WorkItem };
  work_since: { args: NoArgs; result: SinceYouLooked };
  work_since_mark: { args: { seq: number }; result: null };
  work_seen: { args: { id: WorkItemId }; result: WorkItem };
  work_start_now: { args: { id: WorkItemId }; result: WorkItem };
  work_queue_front: { args: { id: WorkItemId }; result: WorkItem };
  work_start_claude: { args: { id: WorkItemId }; result: WorkItem };
  work_park: { args: { id: WorkItemId }; result: WorkItem };
  work_notes: { args: { id: WorkItemId }; result: ReviewNotes };
  work_note_resolve: { args: { id: WorkItemId; note: number }; result: ReviewNotes };
  work_notes_send: { args: { id: WorkItemId }; result: ReviewNotes };
  work_arm_merge: {
    args: { id: WorkItemId; method: MergeMethod; deploy?: boolean | null };
    result: WorkItem;
  };
  work_disarm_merge: { args: { id: WorkItemId }; result: WorkItem };
  editor_open: { args: { target: EditorTarget; path: string; line?: number | null }; result: null };
  editor_send_selection: { args: { editor_session: SessionId; claude_session: SessionId }; result: null };
  editor_quickfix: { args: { target: EditorTarget; files: string[] }; result: null };
  fs_exists: { args: { paths: string[] }; result: boolean[] };
  tool_list: { args: { project_id: ProjectId }; result: ToolInfo[] };
  tool_check: { args: { tool_id: ToolId }; result: ToolCheck };
  tool_open: {
    args: { project_id: ProjectId; tool_id: ToolId; ctx: TemplateCtx; placement: Placement };
    result: ToolHandle;
  };
  tool_close: { args: { instance_id: ToolInstanceId }; result: null };
  plugin_list: { args: NoArgs; result: PluginInfo[] };
  plugin_inspect: { args: { source: string }; result: PluginInstallPreview };
  plugin_install: { args: { source: string; sha256: string; grant: string[] }; result: PluginInfo };
  plugin_uninstall: { args: { id: PluginId }; result: null };
  plugin_enable: { args: { id: PluginId; enabled: boolean }; result: null };
  plugin_grant: { args: { id: PluginId; permissions: string[] }; result: PluginInfo };
  plugin_screen_open: {
    args: { plugin_id: PluginId; screen_id: string; project_id?: ProjectId | null; params: JsonValue };
    result: ScreenOpenResult;
  };
  plugin_screen_close: { args: { instance_id: ScreenInstanceId }; result: null };
  plugin_call: {
    args: { instance_id: ScreenInstanceId; method: PluginMethod; params: JsonValue };
    result: JsonValue;
  };
  command_run: { args: { command_id: string; ctx: TemplateCtx }; result: null };
  trigger_list: { args: { project_id?: ProjectId | null }; result: TriggerInfo[] };
  trigger_test: { args: { trigger_id: string; payload: JsonValue }; result: TriggerRun };
  trigger_log: { args: { limit: number }; result: TriggerRun[] };
}

export type CommandName = keyof Commands;
export type CommandArgs<K extends CommandName> = Commands[K]['args'];
export type CommandResult<K extends CommandName> = Commands[K]['result'];

export const COMMAND_NAMES = [
  'app_info',
  'app_ready',
  'bench_mark',
  'events_subscribe',
  'open_external',
  'perf_snapshot',
  'diagnostics_run',
  'clipboard_read',
  'clipboard_write',
  'notify_test',
  'claude_mcp_status',
  'claude_mcp_install',
  'claude_setup',
  'claude_mcp_remove',
  'claude_permission_mode',
  'claude_hooks_status',
  'claude_hooks_install',
  'claude_hooks_remove',
  'outside_list',
  'outside_jump',
  'app_update_status',
  'app_update_check',
  'app_restart',
  'app_quit',
  'app_close',
  'window_detach',
  'settings_schema',
  'settings_effective',
  'settings_layer_get',
  'settings_set',
  'settings_reset',
  'settings_validate',
  'settings_write_raw',
  'settings_open_file',
  'template_preview',
  'repo_trust',
  'secret_set',
  'secret_delete',
  'secret_backends_status',
  'secret_unlock',
  'oauth_device_start',
  'oauth_device_finish',
  'oauth_device_cancel',
  'account_test',
  'project_list',
  'project_detect',
  'project_create',
  'project_update',
  'project_remove',
  'project_open',
  'project_close',
  'project_activate',
  'project_reorder',
  'layout_get',
  'layout_save',
  'session_spawn',
  'session_spawn_template',
  'session_attach',
  'session_detach',
  'session_write',
  'session_resize',
  'session_ack',
  'ui_pong',
  'session_kill',
  'session_stop',
  'session_restart',
  'session_rename',
  'session_list',
  'session_mark_seen',
  'session_claim',
  'session_text_tail',
  'claude_runs_list',
  'claude_run_tail',
  'workflow_runs_recent',
  'workflow_run_detail',
  'terminal_set_palette',
  'tracker_list',
  'tracker_get',
  'tracker_columns',
  'tracker_fields',
  'tracker_transitions',
  'tracker_transition',
  'tracker_move',
  'tracker_comment',
  'tracker_append_body',
  'tracker_create',
  'tracker_assign',
  'tracker_assignable_users',
  'tracker_priorities',
  'tracker_set_priority',
  'tracker_set_blocked',
  'tracker_refine',
  'workflows_list',
  'workflows_in',
  'workflow_run',
  'workflow_run_on',
  'tracker_search',
  'tracker_sources',
  'next_up_list',
  'next_up_put',
  'next_up_remove',
  'ticket_seen',
  'tags_get',
  'tags_set',
  'review_list',
  'review_get',
  'review_approve',
  'review_comment',
  'review_request_changes',
  'review_nudge',
  'review_set_draft',
  'work_plan',
  'work_start',
  'work_list',
  'work_resume',
  'work_retry_step',
  'work_create_pr',
  'work_finish',
  'work_status',
  'work_pr_draft',
  'work_finish_merged',
  'work_check_prs',
  'work_send',
  'work_feedback',
  'work_rerequest_review',
  'work_resolve_sent_threads',
  'work_rebase',
  'work_push',
  'work_link',
  'work_create_ticket',
  'work_status_all',
  'work_diff',
  'work_diff_text',
  'work_delta_files',
  'work_mark_reviewed',
  'work_set_note',
  'work_left',
  'work_since',
  'work_since_mark',
  'work_seen',
  'work_start_now',
  'work_queue_front',
  'work_start_claude',
  'work_park',
  'work_notes',
  'work_note_resolve',
  'work_notes_send',
  'work_arm_merge',
  'work_disarm_merge',
  'editor_open',
  'editor_send_selection',
  'editor_quickfix',
  'fs_exists',
  'tool_list',
  'tool_check',
  'tool_open',
  'tool_close',
  'plugin_list',
  'plugin_inspect',
  'plugin_install',
  'plugin_uninstall',
  'plugin_enable',
  'plugin_grant',
  'plugin_screen_open',
  'plugin_screen_close',
  'plugin_call',
  'command_run',
  'trigger_list',
  'trigger_test',
  'trigger_log',
] as const satisfies readonly CommandName[];

type MissingCommands = Exclude<CommandName, (typeof COMMAND_NAMES)[number]>;
const _allCommandsListed: MissingCommands extends never ? true : MissingCommands = true;
void _allCommandsListed;

function encodeArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined) continue;
    out[key] = isChannel(value) ? value.handle : value;
  }
  return out;
}

function isChannel(value: unknown): value is IpcChannel<unknown> {
  return typeof value === 'object' && value !== null && 'handle' in value && 'onmessage' in value;
}

export async function call<K extends CommandName>(cmd: K, args: CommandArgs<K>): Promise<CommandResult<K>> {
  try {
    return await getTransport().invoke<CommandResult<K>>(cmd, encodeArgs(args as Record<string, unknown>));
  } catch (err) {
    throw toIpcError(cmd, err);
  }
}

type Wrapper<K extends CommandName> =
  NoArgs extends CommandArgs<K>
    ? (args?: CommandArgs<K>) => Promise<CommandResult<K>>
    : (args: CommandArgs<K>) => Promise<CommandResult<K>>;

function wrap<K extends CommandName>(cmd: K): Wrapper<K> {
  return ((args?: CommandArgs<K>) => call(cmd, (args ?? {}) as CommandArgs<K>)) as Wrapper<K>;
}

export const appInfo = wrap('app_info');
export const appReady = wrap('app_ready');
export const benchMark = wrap('bench_mark');
export const openExternal = wrap('open_external');
export const perfSnapshot = wrap('perf_snapshot');
export const diagnosticsRun = wrap('diagnostics_run');
export const clipboardRead = wrap('clipboard_read');
export const clipboardWrite = wrap('clipboard_write');
export const notifyTest = wrap('notify_test');
export const claudeMcpStatus = wrap('claude_mcp_status');
export const claudeMcpInstall = wrap('claude_mcp_install');
export const claudeSetup = wrap('claude_setup');
export const claudeMcpRemove = wrap('claude_mcp_remove');
export const claudePermissionMode = wrap('claude_permission_mode');
export const claudeHooksStatus = wrap('claude_hooks_status');
export const claudeHooksInstall = wrap('claude_hooks_install');
export const claudeHooksRemove = wrap('claude_hooks_remove');
export const outsideList = wrap('outside_list');
export const outsideJump = wrap('outside_jump');
export const appUpdateStatus = wrap('app_update_status');
export const appUpdateCheck = wrap('app_update_check');
export const appRestart = wrap('app_restart');
export const appQuit = wrap('app_quit');
export const appClose = wrap('app_close');
export const windowDetach = wrap('window_detach');

export async function eventsSubscribe(onEvent: (event: UiEvent) => void): Promise<SubscribeResult> {
  const channel = getTransport().channel<UiEvent>(onEvent);
  return call('events_subscribe', { channel });
}

export const settingsSchema = wrap('settings_schema');
export const settingsEffective = wrap('settings_effective');
export const settingsLayerGet = wrap('settings_layer_get');
export const settingsSet = wrap('settings_set');
export const settingsReset = wrap('settings_reset');
export const settingsValidate = wrap('settings_validate');
export const settingsWriteRaw = wrap('settings_write_raw');
export const settingsOpenFile = wrap('settings_open_file');
export const templatePreview = wrap('template_preview');
export const repoTrust = wrap('repo_trust');
export const secretSet = wrap('secret_set');
export const secretDelete = wrap('secret_delete');
export const secretBackendsStatus = wrap('secret_backends_status');
export const secretUnlock = wrap('secret_unlock');
export const oauthDeviceStart = wrap('oauth_device_start');
export const oauthDeviceFinish = wrap('oauth_device_finish');
export const oauthDeviceCancel = wrap('oauth_device_cancel');
export const accountTest = wrap('account_test');

export const projectList = wrap('project_list');
export const projectDetect = wrap('project_detect');
export const projectCreate = wrap('project_create');
export const projectUpdate = wrap('project_update');
export const projectRemove = wrap('project_remove');
export const projectOpen = wrap('project_open');
export const projectClose = wrap('project_close');
export const projectActivate = wrap('project_activate');
export const projectReorder = wrap('project_reorder');

export const layoutGet = wrap('layout_get');
export const layoutSave = wrap('layout_save');

export const sessionSpawn = wrap('session_spawn');
export const sessionSpawnTemplate = wrap('session_spawn_template');
export const sessionDetach = wrap('session_detach');
export const sessionResize = wrap('session_resize');
export const sessionAck = wrap('session_ack');
export const uiPong = wrap('ui_pong');
export const sessionKill = wrap('session_kill');
export const sessionStop = wrap('session_stop');
export const sessionRestart = wrap('session_restart');
export const sessionRename = wrap('session_rename');
export const sessionList = wrap('session_list');
export const sessionMarkSeen = wrap('session_mark_seen');
export const sessionClaim = wrap('session_claim');
export const sessionTextTail = wrap('session_text_tail');
export const claudeRunsList = wrap('claude_runs_list');
export const claudeRunTail = wrap('claude_run_tail');
export const workflowRunsRecent = wrap('workflow_runs_recent');
export const workflowRunDetail = wrap('workflow_run_detail');
export const terminalSetPalette = wrap('terminal_set_palette');

export function frameBytes(message: ArrayBuffer | Uint8Array | number[]): Uint8Array {
  if (Array.isArray(message)) return Uint8Array.from(message);
  if (ArrayBuffer.isView(message))
    return new Uint8Array(message.buffer, message.byteOffset, message.byteLength);
  return new Uint8Array(message);
}

export async function sessionAttach(
  args: { id: SessionId; cols: number; rows: number },
  onFrame: (frame: Uint8Array) => void,
): Promise<AttachInfo> {
  const channel = getTransport().channel<ArrayBuffer | Uint8Array | number[]>((m) => onFrame(frameBytes(m)));
  return call('session_attach', { ...args, channel });
}

export async function sessionWrite(id: SessionId, data: Uint8Array | string): Promise<void> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  try {
    await getTransport().invoke<null>('session_write', bytes, { headers: { 'x-kelta-session-id': id } });
  } catch (err) {
    throw toIpcError('session_write', err);
  }
}

export const trackerList = wrap('tracker_list');
export const trackerGet = wrap('tracker_get');
export const trackerColumns = wrap('tracker_columns');
export const trackerFields = wrap('tracker_fields');
export const trackerTransitions = wrap('tracker_transitions');
export const trackerTransition = wrap('tracker_transition');
export const trackerMove = wrap('tracker_move');
export const trackerComment = wrap('tracker_comment');
export const trackerAppendBody = wrap('tracker_append_body');
export const trackerCreate = wrap('tracker_create');
export const trackerAssign = wrap('tracker_assign');
export const trackerAssignableUsers = wrap('tracker_assignable_users');
export const trackerPriorities = wrap('tracker_priorities');
export const trackerSetPriority = wrap('tracker_set_priority');
export const trackerSetBlocked = wrap('tracker_set_blocked');
export const trackerRefine = wrap('tracker_refine');
export const workflowsList = wrap('workflows_list');
export const workflowsIn = wrap('workflows_in');
export const workflowRun = wrap('workflow_run');
export const workflowRunOn = wrap('workflow_run_on');
export const trackerSearch = wrap('tracker_search');
export const trackerSources = wrap('tracker_sources');
export const nextUpList = wrap('next_up_list');
export const nextUpPut = wrap('next_up_put');
export const nextUpRemove = wrap('next_up_remove');
export const ticketSeen = wrap('ticket_seen');
export const tagsGet = wrap('tags_get');
export const tagsSet = wrap('tags_set');

export const reviewList = wrap('review_list');
export const reviewGet = wrap('review_get');
export const reviewApprove = wrap('review_approve');
export const reviewComment = wrap('review_comment');
export const reviewRequestChanges = wrap('review_request_changes');
export const reviewNudge = wrap('review_nudge');
export const reviewSetDraft = wrap('review_set_draft');

export const workPlan = wrap('work_plan');
export const workStart = wrap('work_start');
export const workList = wrap('work_list');
export const workResume = wrap('work_resume');
export const workRetryStep = wrap('work_retry_step');
export const workCreatePr = wrap('work_create_pr');
export const workFinish = wrap('work_finish');
export const workStatus = wrap('work_status');
export const workPrDraft = wrap('work_pr_draft');
export const workFinishMerged = wrap('work_finish_merged');
export const workCheckPrs = wrap('work_check_prs');
export const workSend = wrap('work_send');
export const workFeedback = wrap('work_feedback');
export const workRerequestReview = wrap('work_rerequest_review');
export const workResolveSentThreads = wrap('work_resolve_sent_threads');
export const workRebase = wrap('work_rebase');
export const workPush = wrap('work_push');
export const workLink = wrap('work_link');
export const workCreateTicket = wrap('work_create_ticket');
export const workStatusAll = wrap('work_status_all');
export const workDiff = wrap('work_diff');
export const workDiffText = wrap('work_diff_text');
export const workDeltaFiles = wrap('work_delta_files');
export const workMarkReviewed = wrap('work_mark_reviewed');
export const workSetNote = wrap('work_set_note');
export const workLeft = wrap('work_left');
export const workSince = wrap('work_since');
export const workSinceMark = wrap('work_since_mark');
export const workSeen = wrap('work_seen');
export const workStartNow = wrap('work_start_now');
export const workQueueFront = wrap('work_queue_front');
export const workStartClaude = wrap('work_start_claude');
export const workPark = wrap('work_park');
export const workNotes = wrap('work_notes');
export const workNoteResolve = wrap('work_note_resolve');
export const workNotesSend = wrap('work_notes_send');
export const workArmMerge = wrap('work_arm_merge');
export const workDisarmMerge = wrap('work_disarm_merge');
export const editorOpen = wrap('editor_open');
export const editorSendSelection = wrap('editor_send_selection');
export const editorQuickfix = wrap('editor_quickfix');
export const fsExists = wrap('fs_exists');

export const toolList = wrap('tool_list');
export const toolCheck = wrap('tool_check');
export const toolOpen = wrap('tool_open');
export const toolClose = wrap('tool_close');
export const pluginList = wrap('plugin_list');
export const pluginInspect = wrap('plugin_inspect');
export const pluginInstall = wrap('plugin_install');
export const pluginUninstall = wrap('plugin_uninstall');
export const pluginEnable = wrap('plugin_enable');
export const pluginGrant = wrap('plugin_grant');
export const pluginScreenOpen = wrap('plugin_screen_open');
export const pluginScreenClose = wrap('plugin_screen_close');
export const pluginCall = wrap('plugin_call');
export const commandRun = wrap('command_run');
export const triggerList = wrap('trigger_list');
export const triggerTest = wrap('trigger_test');
export const triggerLog = wrap('trigger_log');
