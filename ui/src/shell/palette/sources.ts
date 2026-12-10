// Palette items (SPEC §1, #660): with an empty query Recent (the last actions run), then three sections, Work (work items, sessions, runs and projects), Actions
// (actions, tools, plugin commands) and Settings (the few keys a person searches for), plus Tickets and
// Pull requests while tracker views are on. All but tickets (`tracker_search`) are built synchronously
// from the stores. Every item carries its own `run`.

import { msg, t } from '$lib/i18n/index.svelte';
import { dispatch, hasAction } from '$lib/actions';
import { settingsSections } from '$app/registry';
import type {
  CommandDef,
  JsonValue,
  ProjectId,
  SessionInfo,
  TemplateCtx,
  TicketItem,
  WorkItem,
  WorkItemId,
} from '$lib/gen';
import { ACTIONS } from '$lib/gen/actions';
import { effectiveChords } from '$lib/keys/manager';
import { paneSession } from '$lib/layout';
import { trackerAssign } from '$lib/ipc/commands';
import { plugins, projects, reviews, sessions, settings, tickets, toasts, ui, work } from '$lib/stores';
import { reasonOf, stateOf, type RunState } from '$lib/state';
import { currentPlatform, ICON_FOR, isIconName } from '$lib/ui';

import { shownState, trackOf, wordOf } from '../../views/home/lanes';
import { GROUPS, homeRows, isIdle, isRunRow, type BaseRow } from '../../views/home/rows';
import { reviewCtx, ticketCtx, workCtx } from '../../views/plugins/actions';
import { toggleSetting } from '../../views/settings/actions';
import { getAt, splitPath } from '../../views/settings/lib/paths';
import {
  enumOptions,
  helpOf,
  keywordsOf,
  labelOf,
  leafFields,
  type LeafField,
  type SchemaNode,
} from '../../views/settings/lib/schema';
import { keyShown, SECTION_ROOTS, sectionShown } from '../../views/settings/lib/sections';
import { configWorkflows, pickWorkflow, runWorkflowOn } from '../../views/tickets/workflow.svelte';
import { focusedWorkItem } from '../../views/work/actions';
import { canMakeWorkItem, keyed, sessionLabel, unfinishedWork, workTitle } from '../../views/work/live';
import { goToWork } from '../../views/work/nav';
import { startAnotherPr, startWorkOnTicket, ticketWork } from '../../views/work/startWork';
import { workKey } from '../../views/work/phase';
import { sessionIcon, sessionKindName, toolIcon } from '../labels';
import { activateProject, focusedPane, focusedSession, openContent, railTools, revealSession } from '../nav';

export type PaletteGroup = 'Recent' | 'Work' | 'Actions' | 'Tickets' | 'Pull requests' | 'Settings';

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  label: string;
  detail?: string;
  /** Project name, its own column (#660). */
  project?: string;
  /** Extra words matched by the query, not shown. */
  keywords?: string;
  kbd?: string;
  icon?: string;
  /** A tool that is not installed: ranked after every installed match. */
  missing?: boolean;
  /** Shown as a StateIcon in place of the object icon. */
  state?: RunState;
  /** The row's word when it is not the state's (Review ready). */
  word?: string;
  /** A settings key's current value (All projects), shown at the row's end. */
  value?: string;
  /** An on/off setting: drawn as a switch, ↵ flips it. */
  checked?: boolean;
  /** ⌘↵: the alternative to `run` (a setting: open it in Settings). */
  open?: () => void;
  run: () => void | Promise<void>;
}

/** Display order of the sections when the query is empty (headers are translated where shown). */
export const GROUP_ORDER: readonly PaletteGroup[] = [
  msg('Recent'),
  msg('Work'),
  msg('Tickets'),
  msg('Pull requests'),
  msg('Actions'),
  msg('Settings'),
];

/** Query prefixes that narrow the palette to their groups (`# 311`, `!311`, `>split`, `,wip`). */
const PREFIXES: Record<string, readonly PaletteGroup[]> = {
  '#': ['Tickets'],
  '!': ['Pull requests'],
  '>': ['Actions'],
  ',': ['Settings'],
};

/** The groups a query's prefix narrows to (null: every group) and the text left to match. */
export function parseQuery(query: string): { groups: readonly PaletteGroup[] | null; text: string } {
  const q = query.trimStart();
  const groups = PREFIXES[q[0] ?? ''];
  return groups ? { groups, text: q.slice(1).trim() } : { groups: null, text: q.trim() };
}

/** Text matched against the query. */
export function itemText(item: PaletteItem): string {
  return `${item.label} ${item.detail ?? ''} ${item.project ?? ''} ${item.keywords ?? ''}`;
}

/** Detail segments are separated by space, not middle dots (DESIGN §3). */
const SEP = '\u2002\u2002';

const asRow = (r: BaseRow): Pick<PaletteItem, 'state' | 'word'> =>
  isIdle(r) ? {} : { state: shownState(r), word: wordOf(r) };

function projectName(id: ProjectId): string {
  return projects.byId(id)?.name ?? id;
}

function sessionDetail(s: SessionInfo): string {
  const kind = sessionKindName(s.kind);
  // The kind only adds information when the session was renamed ("claude" titled "claude" says it twice).
  return [kind === s.name ? null : kind, reasonOf(s)].filter(Boolean).join(SEP);
}

/** A Claude session with no row has no status: only Asks you, Working and Failed show; a shell shows its icon unless it failed (DIRECTION §7). */
const shownOnSession = (s: SessionInfo): boolean =>
  s.kind.type === 'claude' ? !['turn', 'finished'].includes(stateOf(s)) : !!s.exit_code;

export function sessionItems(all: BaseRow[] = homeRows(Date.now(), true)): PaletteItem[] {
  const open = new Set(unfinishedWork().map((w) => w.id));
  const onRow = new Set(
    all
      .filter((r) => !isRunRow(r))
      .flatMap((r) => [r.session, ...(r.tries ?? [])])
      .map((s) => s?.id),
  );
  return [...sessions.all]
    .filter((s) => s.kind.type !== 'claude' || !(onRow.has(s.id) || open.has(s.work_item_id ?? '')))
    .sort(
      (a, b) =>
        GROUPS.indexOf(stateOf(a)) - GROUPS.indexOf(stateOf(b)) || a.created_at.localeCompare(b.created_at),
    )
    .map((s) => ({
      id: `session:${s.id}`,
      group: 'Work' as const,
      label: sessionLabel(s),
      detail: sessionDetail(s) || undefined,
      project: projectName(s.project_id),
      icon: sessionIcon(s.kind),
      // Shells and editors show their object icon unless they failed (DIRECTION §7).
      ...(shownOnSession(s) ? { state: stateOf(s) } : {}),
      run: () => void revealSession(s.id),
    }));
}

/** A work item's state: its most urgent Claude session's (GROUPS order = nav.ts tabState's URGENCY, as its sidebar tab); none without one. */
function workState(w: WorkItem): RunState | undefined {
  const states = w.session_ids.flatMap((id) => {
    const s = sessions.get(id);
    return s && s.kind.type === 'claude' && shownOnSession(s) ? [stateOf(s)] : [];
  });
  return GROUPS.find((g) => states.includes(g));
}

const nonRunFirst = (a: BaseRow, b: BaseRow): number =>
  Number(isRunRow(a)) - Number(isRunRow(b)) || GROUPS.indexOf(a.state) - GROUPS.indexOf(b.state);

/** One row per work (#872): a run joins the Home row that carries it, else the unfinished work of its ticket; a work with no Home row opens as before. */
export function workItems(
  all: BaseRow[] = homeRows(Date.now(), true),
  home: BaseRow[] = homeRows(Date.now()),
): PaletteItem[] {
  const open = unfinishedWork();
  const hosts = new Map(home.flatMap((r) => (r.run && !isRunRow(r) ? [[r.run.run_id, r] as const] : [])));
  const own = (r: BaseRow): string => r.item?.id ?? r.session?.work_item_id ?? r.id;
  const workOf = (r: BaseRow): string => {
    if (!isRunRow(r)) return own(r);
    const host = hosts.get(r.id);
    if (host) return own(host);
    return open.find((w) => workKey(w) === r.key && w.project_id === r.project?.id)?.id ?? r.id;
  };
  const groups = new Map<string, BaseRow[]>();
  for (const r of all) if (!r.outside) groups.set(workOf(r), [...(groups.get(workOf(r)) ?? []), r]);
  const tried = new Set(all.flatMap((r) => r.tries ?? []).map((s) => s.work_item_id));
  return [
    ...[...groups].map(([id, rows]) => {
      const r = rows.sort(nonRunFirst)[0]!;
      const w = work.get(id as WorkItemId);
      const run = rows.find(isRunRow);
      const title = w ? workTitle(w) : r.title;
      return {
        id: `work:${id}`,
        group: 'Work' as const,
        label: w ? keyed(workKey(w), title) : r.key ? keyed(r.key, r.title) : r.title,
        detail:
          [
            w && title !== w.branch ? w.branch : null,
            run?.run?.workflow,
            run && (trackOf(run)?.station ?? run.run?.phase),
          ]
            .filter(Boolean)
            .join(SEP) || undefined,
        project: w ? projectName(w.project_id) : r.project?.name,
        keywords: rows.map((x) => (x.session && !isRunRow(x) ? sessionLabel(x.session) : x.title)).join(' '),
        icon: isRunRow(r) ? 'workflow' : 'git-branch',
        ...asRow(r),
        run: () => void dispatch('decision.open', { id: r.id }),
      };
    }),
    ...open
      .filter((w) => !groups.has(w.id) && !tried.has(w.id))
      .map((w) => {
        const title = workTitle(w);
        return {
          id: `work:${w.id}`,
          group: 'Work' as const,
          label: keyed(workKey(w), title),
          detail: title === w.branch ? undefined : w.branch,
          project: projectName(w.project_id),
          icon: 'git-branch',
          state: workState(w),
          // work_resume recreates a closed tab and resumes Claude.
          run: () => void goToWork(w),
        };
      }),
  ];
}

/** Every project, open or closed (a closed one reopens, #363); onpick (ui.pickProject): no Home, the pick handed over. */
export function projectItems(onpick?: (id: ProjectId) => void): PaletteItem[] {
  return projects.list
    .filter((p) => !onpick || !p.builtin)
    .map((p) => ({
      id: `project:${p.id}`,
      group: 'Work' as const,
      label: p.name,
      detail: p.builtin ? t('Home') : p.open ? t('open project') : t('closed project'),
      keywords: p.id,
      icon: p.builtin ? 'house' : 'folder-git-2',
      run: () => void (onpick ? onpick(p.id) : openProject(p.id)),
    }));
}

async function openProject(id: ProjectId): Promise<void> {
  try {
    if (!projects.byId(id)?.open) await projects.open(id);
    await activateProject(id);
  } catch (err) {
    toasts.error(err, t('Opening the project failed'));
  }
}

export function actionItems(): PaletteItem[] {
  const keys = settings.value()?.keys ?? null;
  const platform = currentPlatform();
  const focused = focusedSession();
  return ACTIONS.filter(
    (a) =>
      a.context !== 'external' &&
      // #502: only on a live Claude in no work item, as the sidebar menu.
      (a.id !== 'session.make_work' || (focused !== null && canMakeWorkItem(focused))) &&
      ![
        'palette.open',
        'project.switcher',
        'project.open',
        'page.new',
        'session.new',
        'tickets.refresh',
      ].includes(a.id) && // they open this palette (#660) or New work (#767); refresh needs the focused list
      !a.id.startsWith('project.goto.') &&
      !a.id.startsWith('tool.goto.') &&
      hasAction(a.id) &&
      !settings.hides(a.id),
  ).map((a) => ({
    id: `action:${a.id}`,
    group: 'Actions' as const,
    label: t(a.label),
    icon: 'command',
    kbd: effectiveChords(a.id, keys, platform)[0],
    run: () => void dispatch(a.id),
  }));
}

export function toolItems(): PaletteItem[] {
  return railTools().flatMap((tool) => {
    const mark = toolIcon(tool);
    const item = {
      id: `tool:${tool.id}`,
      group: 'Actions' as const,
      label: t('Open {name}', { name: tool.label }),
      detail: tool.installed === false ? t('not installed') : (tool.description ?? undefined),
      kbd: tool.keybinding ?? undefined,
      icon: isIconName(mark) ? mark : 'wrench',
      missing: tool.installed === false,
      run: () => void dispatch('tools.open', { tool_id: tool.id }),
    };
    if (!tool.needs_project) return [item];
    const forProject = {
      ...item,
      id: `tool-for:${tool.id}`,
      label: t('Open {name} for project…', { name: tool.label }),
      kbd: undefined,
      run: () => void dispatch('tools.open', { tool_id: tool.id, pick_project: true }),
    };
    return [item, forProject];
  });
}

export function newWorkItem(text: string): PaletteItem {
  return {
    id: 'new-work',
    group: 'Actions',
    label: t('New work: {text}', { text }),
    icon: ICON_FOR.new,
    run: () => void dispatch('capture.open', { text }),
  };
}

/**
 * The ctx a command runs with, `null` when it does not apply. Ticket/review/work commands need their
 * subject: a ticket/review detail pane or the focused work item; none on lists or in a global view
 * (the focused pane would be the hidden project's).
 */
function commandCtx(cmd: CommandDef): Partial<TemplateCtx> | null {
  if (!cmd.enabled) return null;
  const pane = focusedPane();
  const content = ui.view ? null : pane?.content;
  switch (cmd.when) {
    case 'terminal':
      return pane !== null && paneSession(pane) !== null ? {} : null;
    case 'ticket':
      if (content?.kind !== 'ticket_detail') return null;
      return ticketCtx(content.ticket, work.forTicket(content.ticket)?.id ?? null, [], projects.activeId);
    case 'review':
      return content?.kind === 'review_detail' ? reviewCtx(content.review, projects.activeId) : null;
    case 'work': {
      const w = focusedWorkItem();
      return w ? workCtx(w) : null;
    }
    default:
      return {};
  }
}

/** Commands from config and enabled plugins (`plugin.command.<id>` handled by L8). */
export function commandItems(): PaletteItem[] {
  const out: PaletteItem[] = [];
  const add = (cmd: CommandDef, origin: string): void => {
    const ctx = commandCtx(cmd);
    if (!ctx) return;
    out.push({
      id: `command:${origin}:${cmd.id}`,
      group: 'Actions',
      label: cmd.title,
      icon: 'command',
      detail: origin,
      kbd: cmd.keybinding ?? undefined,
      run: () => void dispatch(`plugin.command.${cmd.id}`, { ctx }),
    });
  };
  for (const cmd of settings.value()?.commands ?? []) add(cmd, 'config');
  for (const p of plugins.plugins.data ?? []) {
    if (!p.enabled) continue;
    for (const cmd of p.contributes.commands) add(cmd, p.name);
    for (const kind of ['ticket', 'review', 'work'] as const) {
      for (const b of p.contributes[`${kind}_actions`]) {
        add(
          { id: `${p.id}/${b.id}`, title: b.title, do: b.do, when: kind, keybinding: null, enabled: true },
          p.name,
        );
      }
    }
    for (const s of p.contributes.screens) {
      // `<plugin>/open:<screen>` is generated by the backend; global screens open on Home.
      const project = s.scope === 'global' ? (projects.home?.id ?? 'home') : projects.activeId;
      out.push({
        id: `command:${p.name}:${p.id}/open:${s.id}`,
        group: 'Actions',
        label: t('Open {name}', { name: s.title }),
        icon: 'command',
        detail: p.name,
        run: () =>
          void dispatch(`plugin.command.${p.id}/open:${s.id}`, {
            ctx: project ? { extra: { project_id: project } } : {},
          }),
      });
    }
  }
  return out;
}

/** `[[workflows]]` with `on = "global"` (#355): a run with no ticket, in the active project. */
export function workflowItems(): PaletteItem[] {
  const project = projects.activeId;
  if (!project) return [];
  return configWorkflows('global').map((w) => ({
    id: `workflow:${w.name}`,
    group: 'Actions' as const,
    label: t('Run {workflow}', { workflow: w.label }),
    detail: w.description || undefined,
    icon: 'workflow',
    run: () => void runWorkflowOn(project, w, null),
  }));
}

/** A key's value as its palette row shows it; lists, maps and secrets show none (Settings does). */
function valueText(f: LeafField, v: JsonValue | undefined): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (f.kind === 'enum') return enumOptions(f.node, f.path).find((o) => o.value === v)?.label;
  return f.kind === 'int' || f.kind === 'float' || f.kind === 'string' ? String(v) : undefined;
}

/** The settings a person looks for from ⌘K (#660); the full list stays in Settings. */
const PALETTE_KEYS: readonly string[] = [
  'app.theme',
  'terminal.font_family',
  'terminal.font_size',
  'notifications.enabled',
  'app.tracker_views',
];
const PALETTE_SECTIONS: readonly string[] = ['keys', 'notifications'];

/** Those few keys and sections of the loaded schema (label and help as in Settings), then the Changed by you and file rows. */
export function settingsItems(): PaletteItem[] {
  const linux = currentPlatform() === 'linux';
  const sections = settingsSections.filter(
    (s) => (!s.platform || (s.platform === 'linux') === linux) && sectionShown(s.id),
  );
  const schema = settings.schema.data as unknown as SchemaNode | null;
  const current = settings.value() as unknown as JsonValue | null; // All projects: the layer ⌘K's switch writes
  const keys = schema
    ? sections.flatMap((s) =>
        leafFields(schema, SECTION_ROOTS[s.id] ?? [])
          .filter((f) => keyShown(f.path) && PALETTE_KEYS.includes(f.path))
          .map((f): PaletteItem => {
            const label = labelOf(f.path);
            const open = (): void => void dispatch('settings.open', { section: s.id, key: f.path });
            const v = getAt(current ?? undefined, splitPath(f.path));
            return {
              id: `setting-key:${f.path}`,
              group: 'Settings',
              label,
              detail: [f.path, helpOf(f.path, f.node)].filter(Boolean).join(SEP),
              keywords: keywordsOf(f.path).join(' '),
              icon: 'settings',
              open,
              ...(f.kind === 'bool'
                ? { checked: v === true, run: () => toggleSetting(f.path, label) }
                : { value: valueText(f, v), run: open }),
            };
          }),
      )
    : [];
  return [
    ...sections
      .filter((s) => PALETTE_SECTIONS.includes(s.id))
      .map((s) => ({
        id: `setting:${s.id}`,
        group: 'Settings' as const,
        label: t('Settings: {section}', { section: t(s.label) }),
        icon: 'settings',
        run: () => void dispatch('settings.open', { section: s.id }),
      })),
    {
      id: 'settings:changed',
      group: 'Settings' as const,
      label: t('Settings: {section}', { section: t('Changed by you') }),
      icon: 'settings',
      run: () => void dispatch('settings.open', { changed: true }),
    },
    {
      id: 'settings:file',
      group: 'Settings' as const,
      label: t('Edit settings file'),
      icon: 'settings',
      run: () => void dispatch('settings.open', { toml: true }),
    },
    ...keys,
  ];
}

export function reviewItems(): PaletteItem[] {
  const seen: string[] = [];
  const out: PaletteItem[] = [];
  for (const list of Object.values(reviews.lists)) {
    for (const it of list.data?.items ?? []) {
      const r = it.review;
      const key = `${r.ref.account}:${r.ref.repo}#${r.ref.number}`;
      if (seen.includes(key)) continue;
      seen.push(key);
      out.push({
        id: `review:${key}`,
        group: 'Pull requests',
        label: `${r.ref.repo}#${r.ref.number} ${r.title}`,
        detail: r.author.name,
        icon: 'git-pull-request',
        run: () => {
          const project = it.project_ids[0] ?? projects.activeId;
          if (project) {
            void openContent(project, {
              content: { kind: 'review_detail', review: r.ref },
              placement: 'new_tab',
            });
          }
        },
      });
    }
  }
  return out;
}

/** Verbs are offered on the best hits only: 4 rows for each of 20 hits would bury everything else. */
const VERB_HITS = 3;

function openTicket(hit: TicketItem): void {
  const project = hit.project_ids[0] ?? projects.activeId;
  if (project)
    void openContent(project, {
      content: { kind: 'ticket_detail', ticket: hit.ticket.ref },
      placement: 'new_tab',
    });
}

function ticketVerbs(hit: TicketItem): PaletteItem[] {
  const { ref, url } = hit.ticket;
  const id = `ticket:${ref.account}:${ref.key}`;
  const project = hit.project_ids[0] ?? projects.activeId;
  const detail = hit.ticket.title;
  const verb = (name: string, label: string, run: () => void | Promise<void>): PaletteItem => ({
    id: `${id}:${name}`,
    group: 'Tickets',
    label,
    detail,
    icon: 'ticket',
    run,
  });
  return [
    verb('start', t('Start work on {key}', { key: ref.key }), () => void startWorkOnTicket(ref)),
    ...(ticketWork(ref).length > 0
      ? [verb('another', t('Start another PR on {key}', { key: ref.key }), () => void startAnotherPr(ref))]
      : []),
    verb('workflow', t('Run workflow on {key}…', { key: ref.key }), () => void pickWorkflow(ref)),
    verb('move', t('Move {key} to…', { key: ref.key }), () =>
      ui.openSheet('tickets.move', { ticket: hit.ticket, project_id: project }),
    ),
    // A tracker that cannot assign from Kelta (caps) offers no assign verb.
    ...(hit.caps.assign
      ? [
          verb('assign', t('Assign {key} to me', { key: ref.key }), async () => {
            try {
              tickets.patch(await trackerAssign({ ticket: ref, assignee: { kind: 'me' } }));
              toasts.info(t('{key} assigned to you', { key: ref.key }));
            } catch (err) {
              toasts.error(err, t('Assigning {key}', { key: ref.key }));
            }
          }),
        ]
      : []),
    verb(
      'browser',
      t('Open {key} in browser', { key: ref.key }),
      () => void dispatch('tickets.open_in_browser', { url }),
    ),
  ];
}

export function ticketItems(hits: readonly TicketItem[]): PaletteItem[] {
  return hits.flatMap((hit, i) => [
    {
      id: `ticket:${hit.ticket.ref.account}:${hit.ticket.ref.key}`,
      group: 'Tickets' as const,
      label: `${hit.ticket.ref.key} ${hit.ticket.title}`,
      detail: [hit.ticket.status.name, hit.project_ids.map(projectName).join(', ')].filter(Boolean).join(SEP),
      icon: 'ticket',
      run: () => openTicket(hit),
    },
    ...(i < VERB_HITS ? ticketVerbs(hit) : []),
  ]);
}

const RECENT_KEY = 'kelta.palette.recent.v1';

function recentIds(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberRecent(id: string): void {
  try {
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify([id, ...recentIds().filter((r) => r !== id)].slice(0, 5)),
    );
  } catch {
    // storage unavailable: no recents for this window
  }
}

/** The last actions run that still exist, most recent first. */
export function recentItems(all: readonly PaletteItem[]): PaletteItem[] {
  return recentIds().flatMap((id) => {
    const item = all.find((i) => i.id === id);
    return item ? [{ ...item, id: `recent:${id}`, group: 'Recent' as const }] : [];
  });
}

/** Every synchronous item in display order: Work by state (Needs you first, as Home's GROUPS), then projects; Actions; Settings. */
export function buildItems(): PaletteItem[] {
  const urgency = (i: PaletteItem): number => (i.state ? GROUPS.indexOf(i.state) : GROUPS.length);
  const now = Date.now();
  const rows = homeRows(now, true);
  return [
    ...[...workItems(rows, homeRows(now)), ...sessionItems(rows)].sort((a, b) => urgency(a) - urgency(b)),
    ...projectItems(),
    ...actionItems(),
    ...toolItems(),
    ...commandItems(),
    ...workflowItems(),
    ...(settings.trackerViews ? reviewItems() : []),
    ...settingsItems(),
  ];
}
