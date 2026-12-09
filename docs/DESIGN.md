# Kelta design: Wayfinding

Status: shipped in 1.21.0 (redesign epic #570). Where this page and `ui/src/styles/tokens.css` differ, the file wins. `ui/src/styles/tokens-doc.test.ts` checks every token value and the icon table below against the code.

Read this before you touch the UI. Section numbers are stable: code comments cite them (`DESIGN §6.2`).

## 1. Product model

Kelta is where you start Claude sessions and workflow runs in any of your projects, then watch them in one list until each one needs you or is done.

### 1.1 The map

Three surfaces and one overlay. Everything else (Settings, the palette, the tracker views) is reached from these and never shown beside them.

| Surface | Key | Where |
| --- | --- | --- |
| Home | `⌘0` | `views/overview/OverviewPane.svelte`, the home screen |
| Session | `⌘1`-`⌘9` | `shell/Workspace.svelte` + `shell/PaneHost.svelte` |
| Workflows | `⌘E` | `views/workflows/WorkflowBoardPane.svelte` |
| New | `⌘N` | `views/capture/CaptureOverlay.svelte`, an overlay |

With the default setting you can start Claude anywhere (in the project folder or a fresh worktree), file tickets and hand them to a workflow, see what every session and run is doing, answer Claude without opening its terminal, and split panes beside Claude. Browsing tickets, reviewing pull requests, shipping and merging need the tracker setting.

### 1.2 The tracker setting

- Key `app.tracker_views` (bool), default `false` for new and existing configs.
- UI name "Tickets and pull requests", in Settings › General › Workspace, first row.
- Off hides, without deleting code: Queue, Tickets, Pull requests, the ticket and review details; the sheets reached only from them (Start work, Batch start, Groom, Fix, Ship, Merge, Finish merged, Link ticket, Source picker); the work tab's stage track; the Info drawer sections Ticket, Changes and Pull request; their palette commands and keys; the PR, CI and review bands of `attention.next`; the Settings sections Sources, Reviews and Tags; the notifications for PR, CI and review events.
- Off leaves alone: MCP tools (`claim_ticket`, `report_progress`), background ticket-pass runs, work items and their worktrees, `kelta-ctl`. A workflow that claims a ticket still shows its key on Overview and Workflows; the key opens the tracker in the browser.
- On adds a TRACKER group to the sidebar (Queue, Tickets, Pull requests) under Workflows, and brings everything above back whole.

## 2. Tokens

`ui/src/styles/tokens.css` is the source. The sidebar is the sign panel: dark in both themes, it uses the `--k-sign-*` marks. Selected rows use the `--k-select` or `--k-sign-selected` tint only, with no side bar (#625). Light or dark comes from `app.theme`. Themes recolour the terminal only (#586, `lib/theme/index.ts`). Where the dark column repeats the light one, the dark block does not override the token.

The Signal palette (#649): a graphite-green ground; amber (`--signal`) only for Needs you; no blue in chrome (focus, primary, links and toggles are `--ink-1`); green only in diffs. The old colour names below alias the new tokens, so views not yet ported render in the same palette.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--ground` | `#f3f4f0` | `#0f1312` | page ground |
| `--surface-1` | `#ffffff` | `#151a18` | panels, inputs |
| `--surface-2` | `#e9ebe6` | `#1b2220` | raised layers, menus, cards |
| `--surface-3` | `#dfe2dc` | `#232b28` | selected rows, wells |
| `--rule-1` | `#dce0da` | `#26302c` | 1px rules between regions |
| `--rule-2` | `#c3c9c3` | `#3a4641` | input borders, rings on floating layers |
| `--ink-1` | `#121614` | `#eef1ea` | text, focus, primary button, links, toggles |
| `--ink-2` | `#4a524e` | `#c3cac4` | muted text, "Passed" and done |
| `--ink-3` | `#5f6863` | `#939c96` | subtle text |
| `--ink-4` | `#7f8883` | `#6b746f` | graphics only, never text |
| `--signal` | `#ffb21a` | `#ffb21a` | Needs you fill (lamp, button) |
| `--signal-ink` | `#1a1200` | `#1a1200` | text on a `--signal` fill |
| `--signal-text` | `#8f5600` | `#ffb21a` | amber text |
| `--signal-mark` | `#b26b00` | `#ffb21a` | amber marks |
| `--signal-wash` | `#fff1cf` | `#2a220c` | Needs you row ground |
| `--fail` | `#c8102e` | `#ff5f4f` | failure text and marks |
| `--focus` | `var(--ink-1)` | `var(--ink-1)` | focus ring |
| `--diff-add-bg` | `#dcefe2` | `#13261e` | added lines, diffs only |
| `--diff-add-mark` | `#17783f` | `#5fd08a` | added marks and counts, diffs only |
| `--diff-del-bg` | `#f8e1de` | `#2c1614` | removed lines |
| `--diff-del-mark` | `#b3261e` | `#ff8a7a` | removed marks and counts |
| `--line-teal` | `#00897b` | `#2ec8b8` | project line colour |
| `--line-azure` | `#0b6fd0` | `#4aa8ff` | project line colour |
| `--line-cobalt` | `#3a4fd6` | `#6f86ff` | project line colour |
| `--line-violet` | `#6e3fd6` | `#9c7cff` | project line colour |
| `--line-orchid` | `#a13bb5` | `#d77be6` | project line colour |
| `--line-silver` | `#7d8782` | `#aeb9b3` | project line colour |

The old colour names, as aliases of the tokens above (the sign panel keeps literals).

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--k-sign` | `#151a18` | `#151a18` | sidebar ground |
| `--k-sign-ink` | `#eef1ea` | `#eef1ea` | sidebar text |
| `--k-sign-ink-2` | `#939c96` | `#939c96` | sidebar muted text |
| `--k-sign-hover` | `rgba(255, 255, 255, 0.06)` | `rgba(255, 255, 255, 0.06)` | sidebar row hover |
| `--k-sign-selected` | `rgba(255, 255, 255, 0.1)` | `rgba(255, 255, 255, 0.1)` | sidebar selected row |
| `--k-sign-primary` | `#eef1ea` | `#eef1ea` | New row fill on the sign panel |
| `--k-sign-primary-ink` | `#0f1312` | `#0f1312` | text on it |
| `--k-sign-working` | `#eef1ea` | `#eef1ea` | Working mark on the sign panel |
| `--k-sign-needs` | `#ffb21a` | `#ffb21a` | Needs you mark on the sign panel |
| `--k-sign-done` | `#c3cac4` | `#c3cac4` | Finished mark on the sign panel |
| `--k-sign-failed` | `#ff5f4f` | `#ff5f4f` | Failed mark on the sign panel |
| `--k-sign-idle` | `#6b746f` | `#6b746f` | Stalled mark on the sign panel |
| `--k-ground` | `var(--ground)` | `var(--ground)` | content |
| `--k-raised` | `var(--surface-2)` | `var(--surface-2)` | detail panels, Info drawer |
| `--k-sunken` | `var(--surface-1)` | `var(--surface-1)` | pane label rows |
| `--k-float` | `var(--surface-2)` | `var(--surface-2)` | palette, capture, menus, toasts, dialogs |
| `--k-line` | `var(--rule-1)` | `var(--rule-1)` | 1px borders between regions |
| `--k-line-strong` | `var(--rule-2)` | `var(--rule-2)` | input borders |
| `--k-ink` | `var(--ink-1)` | `var(--ink-1)` | text |
| `--k-ink-2` | `var(--ink-2)` | `var(--ink-2)` | muted text |
| `--k-ink-3` | `var(--ink-3)` | `var(--ink-3)` | subtle text, empty-state icons |
| `--k-select` | `var(--surface-3)` | `var(--surface-3)` | selected row |
| `--k-primary` | `var(--ink-1)` | `var(--ink-1)` | primary button fill |
| `--k-primary-ink` | `var(--ground)` | `var(--ground)` | text on a primary fill |
| `--k-focus` | `var(--focus)` | `var(--focus)` | focus ring |
| `--k-overlay` | `rgba(22, 24, 29, 0.3)` | `rgba(0, 0, 0, 0.55)` | scrim under sheets |
| `--k-shadow` | `0 0 0 1px var(--rule-2)` | `0 0 0 1px var(--rule-2)` | floating layers: a 1px ring, no blur |

### 2.1 Project colours

- A project colour (`ProjectInfo.color`) is a theme slot or a custom hex. `theme:<slot>` names one of the 12 ANSI hues every theme has (`red`, `green`, `yellow`, `blue`, `magenta`, `cyan` = ANSI 1-6, `bright-red` to `bright-cyan` = ANSI 9-14) and is re-resolved on every theme change. A `#rrggbb` hex never changes with the theme. `resolveProjectColor` (`lib/theme/projectColor.ts`) turns either into the hex to paint.
- The pre-#253 swatch hexes read as the slot closest in oklch hue (harbor to blue, moss to green, ochre to yellow, brick to red, plum to magenta, teal to cyan, rose to bright-magenta, cobalt to bright-blue, olive to bright-yellow). Slate has no slot and stays a hex. This is a read-time table; no config file is rewritten.
- The picker offers the active theme's slot colours minus the ones the theme paints alike (within 0.05 in oklab of an earlier slot), unless that slot is the selected one.
- Project colour appears in three places only: the 4x14px line chip (sidebar group, Overview row, view header), the 2px top line of the focused pane's label row (`shell/PaneHost.svelte`), and the chip on Workflows cards. The window never takes the project's hue.
- The six line tokens (`--line-teal`, `--line-azure`, `--line-cobalt`, `--line-violet`, `--line-orchid`, `--line-silver`) are the project line palette: hues 172-300 plus silver, no yellow, red or green. Lanes adopt them later; `ProjectInfo.color` still paints projects today.

### 2.2 Contrast floor

`ui/src/lib/theme/floor.test.ts` asserts these pairs, in light and dark:

- Text tokens (`--ink-1`, `--ink-2`, `--ink-3`, `--signal-text`, `--fail` and the two diff marks) at 4.5:1 or more on `--ground` and `--surface-2`.
- `--ink-4`, `--signal-mark` and the six line tokens at 3:1 or more on `--ground`.
- `--signal-ink` on `--signal`, and `--k-sign-ink-2` on `--k-sign`, at 4.5:1 or more.
- The `@media` dark block and `:root[data-theme='dark']` hold the same values.

State colours are marks (3:1), never body text. A theme that misses the floor gets fixes from `lib/theme/floor.ts`, listed on its card in Settings › Terminal › Colours.

### 2.3 State marks and tints

Marks are icons, dots and tints. The `--k-warn` and `--k-ok` rows are text colours. "Passed" and done read in ink-2.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--k-state-working` | `var(--ink-1)` | `var(--ink-1)` | Working mark |
| `--k-state-needs` | `var(--signal-mark)` | `var(--signal-mark)` | Needs you and Your turn mark |
| `--k-state-done` | `var(--ink-2)` | `var(--ink-2)` | Finished mark |
| `--k-state-failed` | `var(--fail)` | `var(--fail)` | Failed mark |
| `--k-state-idle` | `var(--ink-4)` | `var(--ink-4)` | Stalled mark |
| `--k-state-needs-tint` | `var(--signal-wash)` | `var(--signal-wash)` | Needs you row and strip ground |
| `--k-state-failed-tint` | `#fbe7e4` | `rgba(255, 110, 97, 0.1)` | Failed row and card ground |
| `--k-warn` | `var(--signal-text)` | `var(--signal-text)` | warning text |
| `--k-ok` | `var(--ink-2)` | `var(--ink-2)` | success text |

Yellow belongs to Needs you and Your turn and is never a project colour.

### 2.4 Spacing, radius, heights

| Token | Value | Use |
| --- | --- | --- |
| `--k-s1` | `4px` | spacing scale, 4px base |
| `--k-s2` | `8px` | spacing |
| `--k-s3` | `12px` | spacing |
| `--k-s4` | `16px` | spacing |
| `--k-s5` | `24px` | spacing |
| `--k-s6` | `32px` | spacing |
| `--k-r-control` | `4px` | inputs, chips, badges, keycaps, rows |
| `--k-r-button` | `6px` | buttons |
| `--k-r-float` | `8px` | palette, capture, menus, toasts, dialogs |
| `--k-h-header` | `40px` | view header |
| `--k-h-sidebar-row` | `32px` | sidebar row |
| `--k-h-overview-row` | `44px` | Overview row, two lines |
| `--k-h-run-row` | `36px` | run row |
| `--k-h-pane-label` | `24px` | pane label row |
| `--k-h-control` | `32px` | default control |
| `--k-h-control-sm` | `28px` | compact control |
| `--k-h-menu-item` | `28px` | menu item |
| `--k-dot-mini` | `6px` | station dot of the mini line |
| `--k-row-height` | `32px` | list rows and picker rows, mirrored by `ROW_HEIGHT` in `lib/ui` |
| `--k-gutter-hit` | `10px` | pane gutter hit area |
| `--k-radius-screen` | `0` | panes sit flush |
| `--k-gap` | `0px` | pane gap, kept for plugins |

Panes, the sidebar and detail panels have no radius. Borders are 1px `--k-line` between regions only. Lists have no card borders: rows are separated by space. No shadows: floating layers carry a 1px `--rule-2` ring (`--k-shadow`). Radii are 4, 6 and 8px, nothing above.

### 2.5 Layers

| Token | Value | Use |
| --- | --- | --- |
| `--k-z-pane` | `1` | panes |
| `--k-z-drawer` | `25` | overlay sidebar, Info drawer |
| `--k-z-menu` | `30` | menus, palette |
| `--k-z-sheet` | `40` | sheets, capture |
| `--k-z-dialog` | `50` | dialogs |
| `--k-z-toast` | `60` | toasts |

### 2.6 Old names

These names stay as aliases for plugin screens and older components (`lib/plugin-host/bridge.ts` `THEME_TOKENS` pushes the colour ones into plugin frames). Each one points at a Signal token in `tokens.css`. New code uses the Signal names.

- Type: `--k-font-size-xs`, `--k-font-size-sm`, `--k-font-size`, `--k-font-size-lg`, `--k-font-size-xl`.
- Space: `--k-space-1`, `--k-space-2`, `--k-space-3`, `--k-space-4`, `--k-space-5`, `--k-space-6`, `--k-space-7`, `--k-space-8`.
- Radius: `--k-radius-sm`, `--k-radius`, `--k-radius-lg`.
- Heights: `--k-sidebar-row-height`, `--k-toolbar-height`, `--k-pane-header-height`, `--k-control-height`, `--k-control-height-sm`.
- Colours: `--k-ground`, `--k-raised`, `--k-sunken`, `--k-float`, `--k-line`, `--k-line-strong`, `--k-ink`, `--k-ink-2`, `--k-ink-3`, `--k-select`, `--k-primary`, `--k-primary-ink`, `--k-focus`, `--k-state-working`, `--k-state-needs`, `--k-state-done`, `--k-state-failed`, `--k-state-idle`, `--k-warn`, `--k-ok`.
- Surfaces: `--k-bg`, `--k-bg-elev`, `--k-bg-sunken`, `--k-bg-float`, `--k-bg-hover`, `--k-bg-active`, `--k-bg-selected`, `--k-bg-selected-row`.
- Text: `--k-fg`, `--k-fg-strong`, `--k-fg-muted`, `--k-fg-subtle`, `--k-fg-chrome`, `--k-fg-subtle-sel`, `--k-fg-muted-sel`.
- Borders: `--k-border`, `--k-border-strong`.
- Accent and status: `--k-accent`, `--k-accent-fg`, `--k-danger`, `--k-danger-fg`, `--k-info`.

## 3. Type

Archivo (variable, width axis 62-125%) for all UI text, and JetBrains Mono bundled as `Kelta Mono` for code, paths, branches and commands only; both ship in `ui/src/assets/fonts` (OFL) and load with no network. Terminals keep the user's font. Times and counts are tabular (`font-variant-numeric: tabular-nums`). Sentence case everywhere: no uppercase, no tracked labels.

| Token | Value | Use |
| --- | --- | --- |
| `--k-font-ui` | `'Archivo', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Cantarell, Ubuntu, 'Noto Sans', sans-serif` | all UI text |
| `--k-font-mono` | `'Kelta Mono', ui-monospace, 'SF Mono', Menlo, 'Cascadia Mono', 'DejaVu Sans Mono', monospace` | code, paths, branches, commands |
| `--k-text-caption` | `11px` | station names; never uppercase |
| `--k-leading-caption` | `16px` | caption line height |
| `--k-text-meta` | `12px` | second lines, elapsed, chips, badges |
| `--k-leading-meta` | `16px` | meta line height |
| `--k-text-body` | `13px` | rows, menus, forms; weight 500 for titles in rows |
| `--k-leading-body` | `18px` | body line height |
| `--k-text-title` | `15px` | view header, detail title, capture field; weight 600 |
| `--k-leading-title` | `20px` | title line height |
| `--k-text-hero` | `20px` | empty-state heading only; weight 600 |
| `--k-leading-hero` | `26px` | hero line height |
| `--k-line-height` | `1.43` | default line height |
| `--k-line-height-read` | `1.55` | long text |
| `--k-measure` | `68ch` | longest line of running text |
| `--k-weight-medium` | `500` | titles in rows |
| `--k-weight-strong` | `600` | headings, captions |

The type scale. Each token is a font shorthand; apply the width as `font-stretch` and the tracking as `letter-spacing`.

| Token | Value | Use |
| --- | --- | --- |
| `--type-display` | `800 32px/36px var(--k-font-ui)` | work title on Session, wdth 112%, -0.01em |
| `--type-status` | `600 20px/28px var(--k-font-ui)` | status line, wdth 100% |
| `--type-question` | `700 22px/28px var(--k-font-ui)` | Claude question, wdth 100% |
| `--type-title` | `700 17px/24px var(--k-font-ui)` | detail and view titles, wdth 100% |
| `--type-lane` | `600 15px/20px var(--k-font-ui)` | lane names, wdth 100% |
| `--type-body` | `500 14px/20px var(--k-font-ui)` | body text, wdth 100% |
| `--type-meta` | `500 13px/18px var(--k-font-ui)` | second lines, wdth 100% |
| `--type-label` | `600 12px/16px var(--k-font-ui)` | section labels, sentence case, wdth 85%, +0.01em |
| `--type-station` | `700 11px/14px var(--k-font-ui)` | station names, wdth 85% |
| `--type-code` | `400 12px/18px var(--k-font-mono)` | code, paths, branches, commands |

Weights in use: 400, 500, 600, 700, 800. The middle dot joins meta segments only: "2 running · 1 failed", "ctx 43% · $1.20".

## 4. Icons

Lucide, through `$lib/ui/Icon.svelte` and the sprite in `$lib/ui/icons.ts`. Stroke 1.75 at every size. Sizes: 14px in 12px text and dense rows, 16px in 13px rows, buttons, the sidebar and state icons, 20px in empty states only. Colour is `currentColor`: state icons take their state mark, object and action icons take the text colour of their row.

An icon is paired with a visible word, except four icon-only buttons that have an accessible name and a tooltip with their shortcut: Settings (`settings`), Info (`panel-right`), Send (`send`), Clear filter (`x`). Rare actions are never icon-only.

One meaning, one icon, used everywhere. Views ask `ICON_FOR` for the meaning, never for the icon name.

| Key | Meaning | Icon |
| --- | --- | --- |
| `overview` | Overview | `radar` |
| `workflow` | Workflows, workflow run | `workflow` |
| `new` | New | `plus` |
| `claude` | Claude session | `bot` |
| `shell` | Shell | `square-terminal` |
| `editor` | Editor (nvim) | `file-code` |
| `tool` | Tool | `wrench` |
| `project` | Project | `folder-git-2` |
| `branch` | Branch, worktree | `git-branch` |
| `ticket` | Ticket | `ticket` |
| `pullRequest` | Pull request | `git-pull-request` |
| `queue` | Queue | `inbox` |
| `working` | Working | `circle-dot` |
| `needs` | Needs you | `message-circle-question-mark` |
| `turn` | Your turn | `message-circle-reply` |
| `stalled` | Stalled | `circle-pause` |
| `finished` | Finished | `circle-check` |
| `failed` | Failed | `circle-x` |
| `tasks` | Task list | `list-checks` |
| `files` | Files touched | `files` |
| `spend` | Spend | `coins` |
| `usage` | Claude usage | `gauge` |
| `send` | Reply, send | `send` |
| `openInBrowser` | Open in browser | `external-link` |
| `stop` | Stop | `square` |
| `restart` | Restart | `rotate-ccw` |
| `splitRight` | Split right | `columns-2` |
| `splitDown` | Split down | `rows-2` |
| `zoom` | Zoom | `maximize-2` |
| `info` | Info drawer | `panel-right` |
| `settings` | Settings | `settings` |
| `keys` | Keys | `keyboard` |
| `notifications` | Notifications | `bell` |
| `integrations` | Integrations | `plug` |
| `close` | Close | `x` |
| `folded` | Folded | `chevron-right` |
| `unfolded` | Unfolded | `chevron-down` |

## 5. Terminal palette

The built-in default palettes are in `src/lib/terminal/theme.ts`, the source of truth (Rust needs `#rrggbb`). The tokens mirror them for the terminal fallbacks, and a unit test asserts that `--k-term-bg` and `--k-term-fg` equal theme.ts. A selected theme (`app.dark_theme` / `app.light_theme`, SETTINGS `[themes.<id>]`) is resolved by `src/lib/theme`: it hands its terminal colours to xterm and `terminal_set_palette` in place of the default palette.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--k-term-bg` | `#fcfdfd` | `#18191c` | terminal background |
| `--k-term-fg` | `#1f2227` | `#d6d7db` | terminal text |
| `--k-term-cursor` | `#1f2227` | `#d6d7db` | cursor |
| `--k-term-selection` | `#caddf6` | `#28394f` | selection |

ANSI 0-15:

```
DARK   #1e232a #e0675f #79b88a #d6b163 #6e9bd1 #b48bcb #5fb3b8 #c4cbd3
       #5e6873 #f08a82 #96d2a6 #e9ca86 #92b6e6 #cba8de #84cbcf #eef1f4
LIGHT  #1b2026 #b8352e #2f7a47 #8a6400 #2e62a8 #87459e #1d7a80 #b9c0c7
       #5f6873 #d24a42 #3e9259 #a87b00 #3f78c2 #a05cb8 #2a9299 #858e98
```

The cursor is neutral, never project-coloured.

## 6. Components

### 6.1 State: `StateIcon` and the vocabulary

`$lib/ui/StateIcon.svelte` (props `state`, `label`, `name`, `size`) draws the icon in its state mark colour and carries the word as its accessible name. Six states, the same icon, colour and word on every surface:

| State | Word | Icon | Mark | When, for sessions | When, for workflow runs |
| --- | --- | --- | --- | --- | --- |
| Needs you | "Needs you" | `message-circle-question-mark` | amber | status `needs_input`, or an open MCP `ask` question | its Kelta session needs you |
| Your turn | "Your turn" | `message-circle-reply` | amber | Claude ended its turn or waits for its first prompt (status `waiting_user`, `done` or `running`), seen or not; only a prompt clears it | n/a |
| Working | "Working" | `circle-dot` | blue | status `starting` or `working`, output under 10 min ago | no final record, last activity under 10 min ago |
| Stalled | "Stalled" | `circle-pause` | grey | running, no output for 10 min | no final record, no activity for 10 min |
| Failed | "Failed" | `circle-x` | red | status `error`, or exited non-zero, with its reason ("Exited with code N." or the error preview) | final status other than `completed` or `killed`, with its reason ("Phase: error line") |
| Finished | "Finished" | `circle-check` | green | exited 0, dormant, unknown; leaves the lists 24 h after its last output and stays in the palette | final status `completed`; `killed` reads "Stopped" |

- `stateOf`, `stateOfRun` and `stateOfOutside` in `$lib/state.ts` are the only place these rules live. `STALL_MS` is 10 minutes and `FINISHED_LIST_MS` is 24 hours. `STATE_MARK` sends each state to its mark colour: amber only for Needs you and Your turn, red only for Failed. `reasonOf` and `reasonOfRun` give a failed session's or run's reason.
- A state is always a word; the icon may sit beside it but never replaces it.
- Stalled comes from `SessionInfo.last_output_ms` (core stamps it at most once a second) compared with the clock at render; no timer runs for it.
- Shells and editors have no Claude state: they show their object icon, or Failed when they exited with an error.
- Desktop notifications use the same words: "Needs you: SHOP-142 Rate-limit login".

### 6.2 Sidebar

`shell/Sidebar.svelte`, width in `shell/sidebar-state.svelte.ts`. The only navigation. Top to bottom:

1. macOS traffic lights inset, a 40px drag region.
2. New (`plus`, `⌘N`): the only filled row, `--k-sign-primary` ground.
3. Overview (`radar`): badge with the decisions waiting (Needs you plus Your turn), plus a second red number when something failed.
4. Workflows (`workflow`): badge with the running count, neutral.
5. With the tracker setting on, the caption TRACKER, then Queue, Tickets, Pull requests, one line each.
6. The caption PROJECTS, then a group per open project: the line chip and the name (13px, 600; a click folds it), then a row per tab. A tab row shows the state icon for a Claude tab or the object icon (`square-terminal`, `file-code`, `wrench`), the title, and elapsed time only when Working or Needs you.
7. The footer, pinned: the usage line (`sidebar-usage`, `gauge`), "Restart needed" or "Update ready · Restart" when there is one, and the Settings gear, aligned with the row icons.

Width: `SIDEBAR_DEFAULT` 264px, `SIDEBAR_MIN` 200px, `SIDEBAR_MAX` 360px, never over 30vw. Drag the edge, or focus it and use the arrow keys (16px, 64px with Shift). `⌘B` hides the sidebar entirely; there is no icon column.

Spacing (#626, `Sidebar.svelte` styles): 12px panel padding, 16px at the bottom, 2px between rows, 8px under New, 12px between project groups, 24px above a caption and 8px below it. Rows are 32px; tab rows indent 24px so their icon sits under the project name.

### 6.3 View header

`shell/ViewHeader.svelte`, filled from `shell/Shell.svelte`. A 40px drag region at the top of the content: an icon or state mark, the title, then meta (the project chip `view-header-project`, the branch `view-header-branch` in a worktree), then at most two controls on the right:

- the Overview project filter chip;
- the tracker scope button "Shop · Show all projects" (`scope.clear`);
- the session usage "ctx 43% · $1.20" (in the needs colour above 85% context);
- the "Live status off" badge with **Fix**;
- the Info icon button.

With custom decorations (Linux) it is the title bar and the window buttons sit at its right end. It is the only bar above content.

### 6.4 Panes and the Info drawer

- A pane has a 24px label row only when its tab has two or more panes: object icon, name, state. No buttons. The focused pane's label row has a 2px top line in the project colour. Pane actions (close, zoom, split, detach, restart, rename) live in the palette, the keys and the label row's right-click menu.
- The Info drawer (`views/work/InfoDrawer.svelte`) is 320px on the right, closed by default, remembered per tab, toggled with `⌘I`. It holds Claude's task list, the files touched, the session's workflow runs, worktree and branch, model and spend. With the tracker setting on it adds Ticket, Changes and Pull request and the stage track. It slides 12px and fades over `--k-dur-panel`.

### 6.5 ClaudeAnswer and the Needs you strip

`$lib/ui/ClaudeAnswer.svelte` (#580, #617) renders Claude's question: numbered option buttons answered with `1`-`9`, and a reply field with a Send icon button. The Overview detail and the strip at the top of a pane (`views/work/AskBar.svelte`, on the needs tint) both use it. Answering sends the keystrokes and removes the strip.

### 6.6 Command palette and which-key panel

`shell/palette/`, `shell/WhichKey.svelte`, `shell/KeyPanel.svelte`. One palette (#619, #660) does search, jump and actions in three sections: Work (work items, sessions and runs by state, Needs you first, finished ones included, then projects), Actions (commands with their chord as a keycap in the UI font, right-aligned) and Settings (theme, font, notifications, tracker, keys; every other key stays in Settings). Rows sit on one grid: title, project, state 96px, key 120px. It opens at once with row 1 selected (`--k-select`, `--k-ink`). `⌘P` and Open project… open the same palette. The which-key panel shows the prefix key's continuations.

### 6.7 Capture, sheets, dialogs, menus, toasts

- Capture is a `Sheet` 560px wide at 20vh over the 30% overlay (`CaptureOverlay.svelte`). Two modes with icons and words: Claude session and Ticket (`⌘1`, `⌘2`, remembered). A project picker, a "Where" select (Project folder or New worktree) in Claude mode, a "Then" select (Nothing or Run a workflow) in Ticket mode. `Enter` submits, `Shift+Enter` adds a line, the field clears and keeps focus, and a log under it lists what the capture made. `Esc` closes and returns focus to where it was.
- Ticket mode is disabled with a reason when the project has no tracker.
- Floating layers use `--k-float`, `--k-shadow` and `--k-r-float`. Menus fade and scale in; the palette and capture open at once (#660); see §8.

### 6.8 Lists: Overview and the tracker lists

Overview rows (`views/overview/OverviewRow.svelte`) are 44px and two lines:

- Line 1: state icon (16px), title (13px, 500; the ticket key in mono), project chip and name, then on the right the object icon (`bot` for a session, `workflow` for a run) and elapsed time.
- Line 2 (12px muted, one line): what is happening now. Needs you shows the question or permission line. Working and Stalled show Claude's in-progress task and "Last output 3 min ago", or for a run "Phase › agent" and the mini line (§6.10). Your turn and Finished show Claude's last message. Failed shows its reason: the exit code, the error, or "Phase: error line" for a run.
- Groups, in order: Needs you, Your turn, Failed, Stalled, Working, Finished, each with a caps caption and a count. Finished is folded by default. An empty group is not drawn.
- Order inside a group: Every group but Finished oldest first; Finished newest first.
- A row entering Needs you moves with a 160ms FLIP and takes the needs tint once, fading over 600ms.
- Your turn stays until you send a prompt; opening the session does not clear it. A Finished session leaves the list 24 hours after its last output.

The detail (`OverviewDetail.svelte`) opens on the right at `max(360px, 38cqi)`: title, project, branch, then for a session the task list, the last 20 terminal lines (mono, read-only) and, when it needs you, the question and reply. For a run it shows the phases as a vertical line. One primary button: **Open** (`Enter`).

The tracker lists (Queue, Tickets, Pull requests), shown with the setting on, keep their row grammar from `styles/base.css`.

### 6.9 Workflows board and run detail

`views/workflows/WorkflowBoardPane.svelte`, `board.ts`, `RunDetail.svelte` (#627).

- A left list, 220px: every workflow found, its name and "2 running · 1 failed" under it, state colours on the numbers only. Workflows with a run in the last 24 hours come first.
- Columns: one per phase in `meta.phases` (a phase not declared there gets a dashed header and the note "Not in meta.phases"), then Finished. Each is 248-320px wide and scrolls on its own. An empty column shows its header only.
- A card is one run in the column of its current phase. Line 1: state icon, key (mono), elapsed. Line 2: title, two lines at most. Line 3: project chip, then the current agent, "Stalled", or the result. Needs you and Failed cards carry the word and the tint and sit at the top of their column. Failed and stalled runs stay in the phase where they stopped.
- When a run changes phase, its card crossfades to the new column in 160ms. Under reduced motion it fades only, with motion off it jumps.
- The run detail is 360px (`RunDetail.svelte`): the result status, each phase as a vertical line with its agents, the last 10 log lines, and links (Open session, Ticket, Pull request).

### 6.10 Station line

The station line borrows from transit signage. Dots of `--k-dot-mini` (6px) show a run's phases in the Overview row, with an accessible name such as "Phase 2 of 7, Spec". The board draws the same dots across its column headers.

### 6.11 Chips and badges

- Flat: `--k-r-control` radius, muted text at 12px, no coloured fill. A coloured pill would compete with the state marks.
- Optional chips and badges hide whole when the room runs out (container queries); their text is never cut to a few letters.
- Counts are tabular.

### 6.12 Forms

- Button: 32px high (28px for `sm`), radius `--k-r-control`. Default: `--k-raised` with a 1px `--k-line`. Primary: `--k-primary` fill and `--k-primary-ink`. Danger: `--k-danger` fill. Ghost: transparent with a 1px `--k-line-strong` outline. Labels name the action ("Start", "Open").
- TextInput and Select: 1px `--k-line-strong`, radius `--k-r-control`. Focus is the focus ring.
- Toggle: the thumb carries a notch on the on side, so state is not colour-only.
- Tabs: text only; the active tab is 600 with a 2px underline.
- Kbd: one quiet mark per chord in mono 12. macOS writes `⌘⇧K` as one word, Linux joins keys with `+` (`Ctrl+Shift+K`). Inside a Button the chord is plain glyphs, not a keycap.
- Settings: one layout grammar for every section (`views/settings/layout/`): section head, `SectionForm`, groups, rows and cards. Sections add no layout CSS of their own. Settings belongs to no project: it opens over the window like the global views, `Esc` or `⌘,` closes it.
- Path fields: a text input with a **Browse…** button that opens the system picker. Cancel leaves the field alone; typing the path stays possible.
- Project colour picker: the theme's slot colours as 18px chips (tooltip "Green", "Bright blue"), then a custom hex field.

### 6.13 Empty and error states

`$lib/ui/EmptyState.svelte` and `ErrorState.svelte`: a 20px icon in `--k-ink-3`, a heading, one sentence, at most one button, top-left, no illustration. Shipped copy:

- Overview, no project: "Add a project to start." with **Add project...** and a "Set up with Claude" link.
- Overview, nothing running: "Nothing running." with "Press ⌘N to start Claude in a project." and the open projects as rows.
- Overview filter with no match: "No session matches "{query}"." with **Clear filter**.
- Workflows, none found: "No workflows yet." with where Kelta looks.
- Workflows, no run in 24 hours: the column headers and "No run in the last 24 hours."
- Capture, Ticket mode without a tracker: "{project} has no tracker. Add one in Settings › Projects." (`CaptureOverlay.svelte`).

Errors say what failed and what to do: "Could not file the ticket: GitHub said 401. Check the account in Settings › Integrations."

### 6.14 Language (#344)

English, French and German. English is the source: every visible string goes through `t()` or `tn()` (`lib/i18n`), keyed by its English text. `fr.json` and `de.json` hold the translations, and a test fails when a key the source uses is missing from either. `app.language` (`system`, `en`, `fr`, `de`; Settings › General) applies at once, and dates and relative times follow it. Not translated: ticket and PR content, terminal output, config keys and TOML.

French and German run longer than English. Design every label for the longest of the three:

- No width that fits only the English word. Buttons, tabs, sidebar rows, chips and settings rows size to their text or sit in a flexible track.
- Content may end in an ellipsis: a ticket title, a branch, a path. A label may not. If it will not fit in all three languages, shorten the English (a verb, not a sentence) and put the full text in the tooltip.
- An optional mark hides whole when the room runs out. It is never cut to a stub. Required marks stay.
- One message per sentence, with `{name}` placeholders and `tn()` for plurals. Never join fragments: word order moves between languages.
- Chords, keys and ids stay as typed (mono).

Check a change in German and French before it lands: switch the language, then look at the sidebar, the view header, Overview, Workflows, capture and Settings.

## 7. Keyboard and focus

The prefix key (`ctrl+shift+space`, then a key) and the Linux modifier rules are in SPEC §4. Default chords live in `crates/kelta-proto/src/actions.rs`.

| Action | macOS | Linux | Prefix |
| --- | --- | --- | --- |
| New (quick capture) | `⌘N` | `Ctrl+Shift+N` | `w` |
| Drop (inline confirm, 10 s undo) | `⌘⌫` | `Ctrl+Shift+Backspace` | none |
| Overview | `⌘0` | `Ctrl+Shift+0` | `0` |
| Workflows | `⌘E` | `Ctrl+Shift+E` | `W` |
| Terminals 1-9 | `⌘1`-`⌘9` | `Ctrl+Shift+1`-`9` | `1`-`9` |
| Next / previous decision (Needs you, Your turn) | `⌘J` / `⌘⇧J` | `Ctrl+Shift+J` / `Ctrl+Alt+Shift+J` | `u` / `U` |
| Palette | `⌘K` | `Ctrl+Shift+K` | `:` |
| Palette (switch project) | `⌘P` | `Ctrl+Shift+P` | `p` |
| Actions of what has focus | `⇧⌘.` | `Ctrl+Alt+Shift+.` | `>` |
| Stop (not in a terminal) | `⌘.` | `Ctrl+Shift+.` | `.` |
| Info drawer | `⌘I` | `Ctrl+Shift+I` | `i` |
| Toggle sidebar (`rail.toggle`) | `⌘B` | `Ctrl+Shift+B` | `b` |
| Back / forward | `⌘⌃←` / `⌘⌃→` | `Ctrl+Alt+Shift+[` / `]` | `-` / `=` |
| New shell or template in this tab | `⌘T` | `Ctrl+Shift+T` | `c` |
| Settings | `⌘,` | `Ctrl+Shift+,` | `,` |

Split, focus, zoom, close, search, copy and paste keep their chords.

In-view keys:

- One map on Home and work pages, the same on every platform: `R` write to Claude, `D` diff, `A` approve merge, `⌘⌫` drop (the row asks "Drop #203? ⌘⌫ again, Esc to keep", then a 10 s undo toast), `U` undo, `N` new work, `Space` next decision, `J` `K` and the arrows move, `Enter` opens, `1`-`9` choose in the open decision. `Esc` leaves a text field with its draft kept, then the page. Overview keeps `i` (fold Finished), `/` (filter by text) and `p` (filter by project). "Single-key shortcuts in lists and boards" off turns the plain keys off, not `⌘⌫`.
- Keys show only in the 28px footer of a page, in tooltips and in menus. Buttons carry theirs in the tooltip.
- Workflows: `j` `k` and the arrows move between cards in a column, `h` `l` and the arrows between columns, `[` `]` switch workflow, `Enter` opens the run's session (its detail when it has none), `Space` opens the detail, `o` opens its ticket, `Esc` closes the detail, then leaves the page.

Focus ring: 2px `--k-focus`, 1px offset. Anything shown only on hover also shows on focus-visible.

## 8. Motion

Four motions, nothing else:

1. Overlays (menus): opacity 0 to 1 and scale 0.98 to 1 over `--k-dur-overlay` with `--k-ease-overlay`; out over `--k-dur-overlay-out`, opacity only. The palette and capture appear at once (#660).
2. Detail panel and Info drawer: slide 12px and fade over `--k-dur-panel`.
3. A card or row changing group: move over `--k-dur-move`.
4. A row entering Needs you: the needs tint fades out over `--k-dur-tint`, once.

| Token | Value | Use |
| --- | --- | --- |
| `--k-dur-overlay` | `120ms` | overlay in |
| `--k-dur-overlay-out` | `90ms` | overlay out |
| `--k-dur-panel` | `160ms` | detail panel, Info drawer |
| `--k-dur-move` | `160ms` | a row or card moving |
| `--k-dur-tint` | `600ms` | needs tint fade |
| `--k-ease-overlay` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | overlay curve |
| `--k-duration-fast` | `90ms` | hover, press, out transitions |
| `--k-duration` | `150ms` | disclosure, toasts |
| `--k-ease` | `cubic-bezier(0.215, 0.61, 0.355, 1)` | default curve (cubic out) |
| `--k-delay-show` | `150ms` | a loader appears only after this |
| `--k-shift` | `1` | movement factor; 0 under reduced motion |
| `--k-pulses` | `3` | attention pulses; 0 under reduced motion |

`lib/ui/motion.ts` mirrors the durations for Svelte transitions (`DURATION`: fast 90, base 150, move 160).

State has no spinner: Working is its icon and an elapsed time that updates every 30 seconds. `app.animations` sets `<html data-motion>`. `reduced` (automatic under safe graphics) keeps fades and drops movement; `off` and `prefers-reduced-motion: reduce` end every transition and animation at once. Nothing loops at idle (the `idle` e2e spec checks it), and only transform and opacity animate (`scripts/check-no-timers.sh`).

## 9. Copy rules

- Short words, sentence case, no exclamation marks, no "simply", no "seamless", no "effortless".
- Say what happens: "Start", "File ticket", "Open", "Mark seen". Not "Submit", not "Proceed".
- Name things the same everywhere: "Claude session", "workflow run", "project", "ticket", "pull request", and the five state words. "Work item" stays an internal term; the UI says "worktree" for the branch folder.
- Errors say what failed and what to do.

## 10. Decisions

- A clean break: The flat pass (#552) changed colour and borders, not structure. The problem was too many surfaces and the same fact said three or four times, so the structure changed.
- One sidebar, no bars: The sidebar is the only navigation. The old toolbar, the footer strip, pane buttons and the docked side panel are gone; their jobs moved to the palette, the view header, the footer and the Info drawer.
- Overview is home: One list of every session and run, grouped by state, answers "what needs me?" in one look.
- A board, not lines (#627): Workflows draws a card per run in a column per phase: more readable than one line per run. The Overview keeps its mini station line.
- Selection is a tint (#625): A selected row takes the tint and nothing else, so no row looks like an alert.
- Themes recolour the terminal only (#586): The UI has light and dark and nothing else.

## 11. Checks

- `cd ui && pnpm exec vitest run src/styles/tokens-doc.test.ts` diffs the tables above against `tokens.css` and `ICON_FOR`, and rejects the retired words.
- Screenshots: `cd ui && README_SHOTS=1 pnpm exec playwright test readme-shots` rewrites `docs/images/readme/*.webp`.
- Switch to German and French and look at every screen you touched (§6.14).
