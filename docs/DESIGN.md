# Kelta design: Signal

Status: shipped with the Signal hybrid (#644). Where this page and `ui/src/styles/tokens.css` differ, the file wins. `ui/src/styles/tokens-doc.test.ts` checks every token value and the icon table below against the code.

Read this before you touch the UI. Section numbers are stable: code comments cite them (`DESIGN §6.2`).

## 1. Product model

Kelta is a work desk. The unit is a piece of work from intent to merged change: you start Claude sessions and workflow runs in any of your projects, see where each one stands on its project's line, and answer only the decisions that are yours. It is not a terminal multiplexer. Terminals exist to drill down into a session.

### 1.1 The map

Four screens and one overlay. Settings, Find work (the palette) and the tracker views are reached from these and never shown beside them.

| Surface      | Key                          | Where                                                                                                          |
| ------------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Home         | `⌘0`                         | `views/home/HomePane.svelte`, the home screen                                                                  |
| Session page | `↩` on a Home row            | `views/session/SessionPage.svelte` (pane kind `work_item`); opens over Home, and `Esc` returns to the same row |
| Compare      | `1` on a keep-one decision   | `views/session/Compare.svelte`, inside the session page                                                        |
| Terminals    | `⌘1`-`⌘9`, the Terminals tab | `shell/Sidebar.svelte` + `shell/Workspace.svelte` + `shell/PaneHost.svelte`                                    |
| New          | `⌘N`                         | `views/capture/CaptureOverlay.svelte`, an overlay                                                              |

With the default setting you can start Claude anywhere (in the project folder or a fresh worktree), file tickets and hand them to a workflow, see what every session and run is doing, answer Claude without opening its terminal, and split panes beside Claude. Browsing tickets, reviewing pull requests, shipping and merging need the tracker setting.

### 1.2 The tracker setting

- Key `app.tracker_views` (bool), default `false` for new and existing configs.
- UI name "Tickets and pull requests", in Settings › General › Workspace, first row.
- Off hides, without deleting code: Queue, Tickets, Pull requests, the ticket and review details; the sheets reached only from them (Start work, Batch start, Groom, Fix, Ship, Merge, Finish merged, Link ticket, Source picker); the work tab's stage track; the Info drawer sections Ticket, Changes and Pull request; their palette commands and keys; the PR, CI and review bands of `attention.next`; the Settings sections Sources, Reviews and Tags; the notifications for PR, CI and review events.
- Off leaves alone: MCP tools (`claim_ticket`, `report_progress`), background ticket-pass runs, work items and their worktrees, `kelta-ctl`. A workflow that claims a ticket still shows its key on Home; the key opens the tracker in the browser.
- On brings everything above back whole. There is no sidebar group and no header entry: Queue (`⌘⇧0`), Tickets (`⌘⇧B`) and Pull requests (`⌘⇧R`) open from their keys and the palette.

## 2. Tokens

`ui/src/styles/tokens.css` is the source. The Terminals sidebar is the sign panel: dark in both themes, it uses the `--k-sign-*` marks. Selected rows use the `--k-select` or `--k-sign-selected` tint; list rows (Home, the tracker lists) take the `--surface-1` fill and a 3px `--ink-1` bar instead (#658, #665). A view's toolbar and filter row sit on `--ground` with a 1px `--rule-1` rule under the one view header; no band. Light or dark comes from `app.theme`. Themes recolour the terminal only (#586, `lib/theme/index.ts`). Where the dark column repeats the light one, the dark block does not override the token.

The Signal palette (#649): a graphite-green ground; amber (`--signal`) only for Needs you and Your turn (their marks, the decision panel, the ship decision, and the mark's upper branch while decisions wait; `styles/chrome.test.ts` names the files); red only for Failed; warnings, lateness and staleness in ink; no blue in chrome (focus, primary, links and toggles are `--ink-1`); green only in diffs. The old colour names below alias the new tokens, so views not yet ported render in the same palette.

| Token             | Light          | Dark           | Use                                                                             |
| ----------------- | -------------- | -------------- | ------------------------------------------------------------------------------- |
| `--ground`        | `#f3f4f0`      | `#0f1312`      | page ground                                                                     |
| `--surface-1`     | `#ffffff`      | `#151a18`      | panels, inputs                                                                  |
| `--surface-2`     | `#e9ebe6`      | `#1b2220`      | raised layers, menus, cards                                                     |
| `--surface-3`     | `#dfe2dc`      | `#232b28`      | selected rows, wells                                                            |
| `--rule-1`        | `#dce0da`      | `#26302c`      | 1px rules between regions                                                       |
| `--rule-2`        | `#c3c9c3`      | `#3a4641`      | rings on floating layers, tooltips, hover rules                                 |
| `--rule-control`  | `#78817c`      | `#6b746f`      | control boundaries: bordered buttons, inputs, selects, textareas, toggle tracks |
| `--ink-1`         | `#121614`      | `#eef1ea`      | text, focus, primary button, links, toggles                                     |
| `--ink-2`         | `#4a524e`      | `#c3cac4`      | muted text, "Passed" and done                                                   |
| `--ink-3`         | `#59625d`      | `#939c96`      | subtle text                                                                     |
| `--ink-4`         | `#7f8883`      | `#6b746f`      | graphics only, never text                                                       |
| `--signal`        | `#ffb21a`      | `#ffb21a`      | Needs you fill (lamp, button)                                                   |
| `--signal-ink`    | `#1a1200`      | `#1a1200`      | text on a `--signal` fill                                                       |
| `--signal-text`   | `#8f5600`      | `#ffb21a`      | amber text                                                                      |
| `--signal-mark`   | `#b26b00`      | `#ffb21a`      | amber marks                                                                     |
| `--signal-wash`   | `#fff1cf`      | `#2a220c`      | Needs you row ground                                                            |
| `--fail`          | `#c40f2d`      | `#ff5f4f`      | failure text and marks                                                          |
| `--focus`         | `var(--ink-1)` | `var(--ink-1)` | focus ring                                                                      |
| `--diff-add-bg`   | `#dcefe2`      | `#13261e`      | added lines, diffs only                                                         |
| `--diff-add-mark` | `#17783f`      | `#5fd08a`      | added marks and counts, diffs only                                              |
| `--diff-del-bg`   | `#f8e1de`      | `#2c1614`      | removed lines                                                                   |
| `--diff-del-mark` | `#b3261e`      | `#ff8a7a`      | removed marks and counts                                                        |
| `--line-teal`     | `#00897b`      | `#2ec8b8`      | project line colour                                                             |
| `--line-azure`    | `#0b6fd0`      | `#4aa8ff`      | project line colour                                                             |
| `--line-cobalt`   | `#3a4fd6`      | `#6f86ff`      | project line colour                                                             |
| `--line-violet`   | `#6e3fd6`      | `#9c7cff`      | project line colour                                                             |
| `--line-orchid`   | `#a13bb5`      | `#d77be6`      | project line colour                                                             |
| `--line-silver`   | `#7d8782`      | `#aeb9b3`      | project line colour                                                             |

The old colour names, as aliases of the tokens above (the sign panel keeps literals).

| Token                  | Light                       | Dark                        | Use                                                    |
| ---------------------- | --------------------------- | --------------------------- | ------------------------------------------------------ |
| `--k-sign`             | `#151a18`                   | `#151a18`                   | sidebar ground                                         |
| `--k-sign-ink`         | `#eef1ea`                   | `#eef1ea`                   | sidebar text                                           |
| `--k-sign-ink-2`       | `#939c96`                   | `#939c96`                   | sidebar muted text                                     |
| `--k-sign-hover`       | `rgba(255, 255, 255, 0.06)` | `rgba(255, 255, 255, 0.06)` | sidebar row hover                                      |
| `--k-sign-selected`    | `rgba(255, 255, 255, 0.1)`  | `rgba(255, 255, 255, 0.1)`  | sidebar selected row                                   |
| `--k-sign-primary`     | `#eef1ea`                   | `#eef1ea`                   | New row fill on the sign panel                         |
| `--k-sign-primary-ink` | `#0f1312`                   | `#0f1312`                   | text on it                                             |
| `--k-sign-working`     | `#eef1ea`                   | `#eef1ea`                   | Working mark on the sign panel                         |
| `--k-sign-needs`       | `#ffb21a`                   | `#ffb21a`                   | Needs you mark on the sign panel                       |
| `--k-sign-done`        | `#c3cac4`                   | `#c3cac4`                   | Finished mark on the sign panel                        |
| `--k-sign-failed`      | `#ff5f4f`                   | `#ff5f4f`                   | Failed mark on the sign panel                          |
| `--k-sign-idle`        | `#6b746f`                   | `#6b746f`                   | Stalled mark on the sign panel                         |
| `--k-ground`           | `var(--ground)`             | `var(--ground)`             | content                                                |
| `--k-raised`           | `var(--surface-2)`          | `var(--surface-2)`          | detail panels, Info drawer                             |
| `--k-sunken`           | `var(--surface-1)`          | `var(--surface-1)`          | pane label rows                                        |
| `--k-float`            | `var(--surface-2)`          | `var(--surface-2)`          | palette, capture, menus, toasts, dialogs               |
| `--k-line`             | `var(--rule-1)`             | `var(--rule-1)`             | 1px borders between regions                            |
| `--k-line-strong`      | `var(--rule-2)`             | `var(--rule-2)`             | strong decorative rules (scrollbar, gutter, quote bar) |
| `--k-ink`              | `var(--ink-1)`              | `var(--ink-1)`              | text                                                   |
| `--k-ink-2`            | `var(--ink-2)`              | `var(--ink-2)`              | muted text                                             |
| `--k-ink-3`            | `var(--ink-3)`              | `var(--ink-3)`              | subtle text, empty-state icons                         |
| `--k-select`           | `var(--surface-3)`          | `var(--surface-3)`          | selected row                                           |
| `--k-primary`          | `var(--ink-1)`              | `var(--ink-1)`              | primary button fill                                    |
| `--k-primary-ink`      | `var(--ground)`             | `var(--ground)`             | text on a primary fill                                 |
| `--k-focus`            | `var(--focus)`              | `var(--focus)`              | focus ring                                             |
| `--k-overlay`          | `rgba(22, 24, 29, 0.3)`     | `rgba(0, 0, 0, 0.55)`       | scrim under sheets                                     |
| `--k-shadow`           | `0 0 0 1px var(--rule-2)`   | `0 0 0 1px var(--rule-2)`   | floating layers: a 1px ring, no blur                   |

### 2.1 Project colours

- A project colour (`ProjectInfo.color`) is `line:<hue>` or `line:<hue>-cased`, one of the six line hues below. A legacy `theme:<slot>` or `#rrggbb` moves to its nearest line at startup, and `projectLine` (`lib/theme/projectColor.ts`) snaps it at read time until then. `resolveProjectColor` now paints tag and status colours only, where a `#rrggbb` hex is painted as is.
- The picker (`onboarding/LinePicker.svelte`) offers the six lines and presses the one the stored colour snaps to.
- Project colour appears as the 4px line (the lane trunk, the line track, the strip map and Compare's map), as the line swatch (Home's lane header, Terminals rows, the session page header, the view header) and as the 2px top line of the focused pane's label row (`shell/PaneHost.svelte`). The window never takes the project's hue.
- The six line tokens (`--line-teal`, `--line-azure`, `--line-cobalt`, `--line-violet`, `--line-orchid`, `--line-silver`) are the project line palette: hues 172-300 plus silver, no yellow, red or green. `ProjectInfo.color` paints projects with them.

### 2.2 Contrast floor

`ui/src/lib/theme/floor.test.ts` asserts these pairs, in light and dark:

- Text tokens (`--ink-1`, `--ink-2`, `--ink-3`, `--signal-text`, `--fail` and the two diff marks) at 4.5:1 or more on `--ground` and `--surface-2`; `--ink-1`, `--ink-2`, `--ink-3`, `--signal-text` and `--fail` also on `--surface-3` (bands, side panels, selected rows).
- `--ink-4`, `--signal-mark` and the six line tokens at 3:1 or more on `--ground`.
- `--rule-control` and `--ink-4` (the dashed way ahead) at 3:1 or more on `--ground`, `--surface-1` and `--surface-2`.
- `--signal-ink` on `--signal`, and `--k-sign-ink-2` on `--k-sign`, at 4.5:1 or more.
- The `@media` dark block and `:root[data-theme='dark']` hold the same values.

State colours are marks (3:1), never body text. A theme that misses the floor gets fixes from `lib/theme/floor.ts`, listed on its card in Settings › Terminal › Colours.

### 2.3 State marks and tints

Marks are icons, dots and tints. The `--k-warn` and `--k-ok` rows are text colours. "Passed" and done read in ink-2.

| Token                   | Light                | Dark                      | Use                            |
| ----------------------- | -------------------- | ------------------------- | ------------------------------ |
| `--k-state-working`     | `var(--ink-1)`       | `var(--ink-1)`            | Working mark                   |
| `--k-state-needs`       | `var(--signal-mark)` | `var(--signal-mark)`      | Needs you and Your turn mark   |
| `--k-state-done`        | `var(--ink-2)`       | `var(--ink-2)`            | Finished mark                  |
| `--k-state-failed`      | `var(--fail)`        | `var(--fail)`             | Failed mark                    |
| `--k-state-idle`        | `var(--ink-4)`       | `var(--ink-4)`            | Stalled mark                   |
| `--k-state-needs-tint`  | `var(--signal-wash)` | `var(--signal-wash)`      | Needs you row and strip ground |
| `--k-state-failed-tint` | `#fbe7e4`            | `rgba(255, 110, 97, 0.1)` | Failed row and card ground     |
| `--k-warn`              | `var(--ink-1)`       | `var(--ink-1)`            | warning text, in ink           |
| `--k-ok`                | `var(--ink-2)`       | `var(--ink-2)`            | success text                   |

Yellow belongs to Needs you and Your turn and is never a project colour.

### 2.4 Spacing, radius, heights

| Token                 | Value   | Use                                                                                            |
| --------------------- | ------- | ---------------------------------------------------------------------------------------------- |
| `--k-s1`              | `4px`   | spacing scale, 4px base                                                                        |
| `--k-s2`              | `8px`   | spacing                                                                                        |
| `--k-s3`              | `12px`  | spacing                                                                                        |
| `--k-s4`              | `16px`  | spacing                                                                                        |
| `--k-s5`              | `24px`  | spacing                                                                                        |
| `--k-s6`              | `32px`  | spacing                                                                                        |
| `--k-r-control`       | `4px`   | inputs, chips, badges, keycaps, rows                                                           |
| `--k-r-button`        | `6px`   | buttons                                                                                        |
| `--k-r-float`         | `8px`   | palette, capture, menus, toasts, dialogs                                                       |
| `--k-h-header`        | `40px`  | view header                                                                                    |
| `--k-h-sidebar-row`   | `32px`  | sidebar row                                                                                    |
| `--k-h-pane-label`    | `24px`  | pane label row                                                                                 |
| `--k-h-control`       | `32px`  | default control                                                                                |
| `--k-h-control-sm`    | `28px`  | compact control                                                                                |
| `--k-h-menu-item`     | `28px`  | menu item                                                                                      |
| `--k-h-app-header`    | `44px`  | app header; 40px in compact density                                                            |
| `--k-h-lane`          | `28px`  | Home row and project header; 24px in compact density                                           |
| `--k-w-lane-title`    | `300px` | Home title column; 240px in compact density                                                    |
| `--k-w-lane-track`    | `280px` | Home track column; 200px in compact density                                                    |
| `--k-w-station-x0`    | `28px`  | centre of the first station on the lane track and the stations header; 20px in compact density |
| `--k-w-station-pitch` | `56px`  | distance between station centres; 40px in compact density                                      |
| `--k-w-lane-time`     | `88px`  | Home time-in-state column; 64px in compact density                                             |
| `--k-w-toast`         | `360px` | Toast stack width, fixed bottom-right above the key footer                                     |
| `--k-h-strip`         | `80px`  | session strip map; 40px in compact density                                                     |
| `--k-row-height`      | `32px`  | list rows and picker rows, mirrored by `ROW_HEIGHT` in `lib/ui`                                |
| `--k-gutter-hit`      | `12px`  | pane gutter hit area                                                                           |
| `--k-radius-screen`   | `0`     | panes sit flush                                                                                |
| `--k-gap`             | `0px`   | pane gap, kept for plugins                                                                     |

Compact density switches on by itself below 700px of height or 1100px of width (`COMPACT` in `lib/ui/density.ts`): tokens.css swaps the values and components use the same `@media`. The two limits do different jobs (`COMPACT_HEIGHT`, `COMPACT_WIDTH`). Either one gives the dense sizes above, the compact decision panel and the compact Home headline, so a short but wide window keeps its columns. Only width (`COMPACT_WIDTH`, `narrow`) turns the session page into tabs and its strip into 3 names (§6.9); height alone only folds the ship panel into a bar under the centre.

Panes, the sidebar and detail panels have no radius. Borders are 1px `--k-line` between regions only. Lists have no card borders: rows are separated by space. No shadows: floating layers carry a 1px `--rule-2` ring (`--k-shadow`). Radii are 4, 6 and 8px, nothing above.

### 2.5 Layers

| Token          | Value | Use                          |
| -------------- | ----- | ---------------------------- |
| `--k-z-pane`   | `1`   | panes                        |
| `--k-z-drawer` | `25`  | overlay sidebar, Info drawer |
| `--k-z-menu`   | `30`  | menus, palette               |
| `--k-z-sheet`  | `40`  | sheets, capture              |
| `--k-z-dialog` | `50`  | dialogs                      |
| `--k-z-toast`  | `60`  | toasts                       |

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

### 2.7 Tag and tracker colours

`views/onboarding/ColorPicker.svelte` picks the colour of a tag (Settings › Tags, `views/settings/sections/Tags.svelte`) and of a tracker status (`views/settings/TrackerSources.svelte`). Projects never use it: their colour is a line (§2.1).

- It offers the active theme's ANSI slots, red to bright cyan (`SLOTS` in `lib/theme/projectColor.ts`), as 18px chips. A slot that paints like an earlier one is hidden unless it is selected (`pickerSlots`). Tooltips use the slot names ("Green", "Bright blue"): names of terminal slots, not UI accents.
- A pick is stored as `theme:<slot>` and follows the theme (`resolveProjectColor` paints the slot's ANSI colour). A custom `#rrggbb` is kept as typed.
- The swatch hexes stored before #253 read as their closest slot (`LEGACY_SWATCHES`). No startup migration touches tags or status colours, so that mapping stays.

## 3. Type

Archivo (variable, width axis 62-125%) for all UI text, and JetBrains Mono bundled as `Kelta Mono` for code, paths, branches and commands only; both ship in `ui/src/assets/fonts` (OFL) and load with no network. Terminals keep the user's font. Times and counts are tabular (`font-variant-numeric: tabular-nums`). Sentence case everywhere: no uppercase, no tracked labels.

| Token                  | Value                                                                                                             | Use                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `--k-font-ui`          | `'Archivo', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Cantarell, Ubuntu, 'Noto Sans', sans-serif` | all UI text                                          |
| `--k-font-mono`        | `'Kelta Mono', ui-monospace, 'SF Mono', Menlo, 'Cascadia Mono', 'DejaVu Sans Mono', monospace`                    | code, paths, branches, commands                      |
| `--k-text-caption`     | `11px`                                                                                                            | station names; never uppercase                       |
| `--k-leading-caption`  | `16px`                                                                                                            | caption line height                                  |
| `--k-text-meta`        | `12px`                                                                                                            | second lines, elapsed, chips, badges                 |
| `--k-leading-meta`     | `16px`                                                                                                            | meta line height                                     |
| `--k-text-body`        | `13px`                                                                                                            | rows, menus, forms; weight 500 for titles in rows    |
| `--k-leading-body`     | `18px`                                                                                                            | body line height                                     |
| `--k-text-title`       | `15px`                                                                                                            | view header, detail title, capture field; weight 600 |
| `--k-leading-title`    | `20px`                                                                                                            | title line height                                    |
| `--k-text-hero`        | `20px`                                                                                                            | empty-state heading only; weight 600                 |
| `--k-leading-hero`     | `26px`                                                                                                            | hero line height                                     |
| `--k-line-height`      | `1.43`                                                                                                            | default line height                                  |
| `--k-line-height-read` | `1.55`                                                                                                            | long text                                            |
| `--k-measure`          | `68ch`                                                                                                            | longest line of running text                         |
| `--k-weight-medium`    | `500`                                                                                                             | titles in rows                                       |
| `--k-weight-strong`    | `600`                                                                                                             | headings, captions                                   |

The type scale. Each token is a font shorthand; the `font:` shorthand resets `font-stretch`, so the wide tokens are applied with their utility (`.k-type-display`, `.k-type-status`, `.k-caption` in `base.css`), which carries the width and the tracking; never write `font-stretch` by hand.

| Token             | Value                              | Use                                                                                                                                                                                  |
| ----------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--type-display`  | `800 32px/36px var(--k-font-ui)`   | work title on Session, wdth 112%, -0.01em, utility `.k-type-display`                                                                                                                 |
| `--type-status`   | `600 20px/28px var(--k-font-ui)`   | Home headline (counts, state words, the calm and empty sentences) and empty-state titles, and the Terminals view title, wdth 112%, utility `.k-type-status`                          |
| `--type-question` | `700 22px/28px var(--k-font-ui)`   | Claude question, wdth 100%                                                                                                                                                           |
| `--type-title`    | `700 17px/24px var(--k-font-ui)`   | detail and view titles, wdth 100%; the compact Home headline (short or narrow window) uses it at wdth 112% through `.k-type-status` (the component swaps the font the utility reads) |
| `--type-lane`     | `600 15px/20px var(--k-font-ui)`   | lane names, wdth 100%                                                                                                                                                                |
| `--type-body`     | `500 14px/20px var(--k-font-ui)`   | body text, wdth 100%                                                                                                                                                                 |
| `--type-meta`     | `500 13px/18px var(--k-font-ui)`   | second lines, wdth 100%                                                                                                                                                              |
| `--type-label`    | `600 12px/16px var(--k-font-ui)`   | section labels, sentence case, wdth 85%, +0.01em                                                                                                                                     |
| `--type-station`  | `700 11px/14px var(--k-font-ui)`   | station names, wdth 85%                                                                                                                                                              |
| `--type-code`     | `400 12px/18px var(--k-font-mono)` | code, paths, branches, commands                                                                                                                                                      |

Weights in use: 400, 500, 600, 700, 800. The middle dot joins meta segments only: "2 running · 1 failed", "ctx 43% · $1.20".

## 4. Icons

Lucide, through `$lib/ui/Icon.svelte` and the sprite in `$lib/ui/icons.ts`. Stroke 1.75 at every size. Sizes: 14px in 12px text and dense rows, 16px in 13px rows, buttons, the sidebar and state icons, 20px in empty states only. Colour is `currentColor`: state icons take their state mark, object and action icons take the text colour of their row.

An icon is paired with a visible word, except four icon-only buttons that have an accessible name and a tooltip with their shortcut: Settings (`settings`), Info (`panel-right`), Send (`send`), Clear filter (`x`). Rare actions are never icon-only.

One meaning, one icon, used everywhere. Views ask `ICON_FOR` for the meaning, never for the icon name.

| Key             | Meaning                 | Icon                           |
| --------------- | ----------------------- | ------------------------------ |
| `overview`      | Home                    | `radar`                        |
| `workflow`      | Workflows, workflow run | `workflow`                     |
| `new`           | New                     | `plus`                         |
| `claude`        | Claude session          | `bot`                          |
| `shell`         | Shell                   | `square-terminal`              |
| `editor`        | Editor (nvim)           | `file-code`                    |
| `tool`          | Tool                    | `wrench`                       |
| `project`       | Project                 | `folder-git-2`                 |
| `branch`        | Branch, worktree        | `git-branch`                   |
| `ticket`        | Ticket                  | `ticket`                       |
| `pullRequest`   | Pull request            | `git-pull-request`             |
| `queue`         | Queue                   | `inbox`                        |
| `working`       | Working                 | `circle-dot`                   |
| `needs`         | Needs you               | `message-circle-question-mark` |
| `turn`          | Your turn               | `message-circle-reply`         |
| `stalled`       | Stalled                 | `circle-pause`                 |
| `finished`      | Finished                | `circle-check`                 |
| `failed`        | Failed                  | `circle-x`                     |
| `tasks`         | Task list               | `list-checks`                  |
| `files`         | Files touched           | `files`                        |
| `spend`         | Spend                   | `coins`                        |
| `usage`         | Claude usage            | `gauge`                        |
| `send`          | Reply, send             | `send`                         |
| `openInBrowser` | Open in browser         | `external-link`                |
| `stop`          | Stop                    | `square`                       |
| `restart`       | Restart                 | `rotate-ccw`                   |
| `splitRight`    | Split right             | `columns-2`                    |
| `splitDown`     | Split down              | `rows-2`                       |
| `zoom`          | Zoom                    | `maximize-2`                   |
| `info`          | Info drawer             | `panel-right`                  |
| `settings`      | Settings                | `settings`                     |
| `keys`          | Keys                    | `keyboard`                     |
| `notifications` | Notifications           | `bell`                         |
| `integrations`  | Integrations            | `plug`                         |
| `close`         | Close                   | `x`                            |
| `folded`        | Folded                  | `chevron-right`                |
| `unfolded`      | Unfolded                | `chevron-down`                 |

## 5. Terminal palette

The built-in default palettes are in `src/lib/terminal/theme.ts`, the source of truth (Rust needs `#rrggbb`). The tokens mirror them for the terminal fallbacks, and a unit test asserts that `--k-term-bg` and `--k-term-fg` equal theme.ts. A selected theme (`app.dark_theme` / `app.light_theme`, SETTINGS `[themes.<id>]`) is resolved by `src/lib/theme`: it hands its terminal colours to xterm and `terminal_set_palette` in place of the default palette.

| Token                | Light     | Dark      | Use                 |
| -------------------- | --------- | --------- | ------------------- |
| `--k-term-bg`        | `#fcfdfd` | `#18191c` | terminal background |
| `--k-term-fg`        | `#1f2227` | `#d6d7db` | terminal text       |
| `--k-term-cursor`    | `#1f2227` | `#d6d7db` | cursor              |
| `--k-term-selection` | `#caddf6` | `#28394f` | selection           |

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

| State     | Word        | Icon                           | Mark  | When, for sessions                                                                                                                     | When, for workflow runs                                                                |
| --------- | ----------- | ------------------------------ | ----- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Needs you | "Needs you" | `message-circle-question-mark` | amber | status `needs_input`, or an open MCP `ask` question                                                                                    | its Kelta session needs you                                                            |
| Your turn | "Your turn" | `message-circle-reply`         | amber | Claude ended its turn or waits for its first prompt (status `waiting_user`, `done` or `running`), seen or not; only a prompt clears it | n/a                                                                                    |
| Working   | "Working"   | `circle-dot`                   | ink   | status `starting` or `working`, output under 10 min ago                                                                                | no final record, last activity under 10 min ago                                        |
| Stalled   | "Stalled"   | `circle-pause`                 | ink-4 | running, no output for 10 min                                                                                                          | no final record, no activity for 10 min                                                |
| Failed    | "Failed"    | `circle-x`                     | red   | status `error`, or exited non-zero, with its reason ("Exited with code N." or the error preview)                                       | final status other than `completed` or `killed`, with its reason ("Phase: error line") |
| Finished  | "Finished"  | `circle-check`                 | ink-2 | exited 0, dormant, unknown; leaves the lists 24 h after its last output and stays in the palette                                       | final status `completed`; `killed` reads "Stopped"                                     |

- `stateOf`, `stateOfRun` and `stateOfOutside` in `$lib/state.ts` are the only place these rules live. `STALL_MS` is 10 minutes and `FINISHED_LIST_MS` is 24 hours. `STATE_MARK` sends each state to its mark colour: amber only for Needs you and Your turn, red only for Failed. `reasonOf` and `reasonOfRun` give a failed session's or run's reason.
- Home's decisions add the word "Review ready" (`DECISION_WORD`, `views/home/rows.ts`) for a Your turn whose pull request is green and merges by hand. `wordOf` and `shownState` (`views/home/lanes.ts`) give a row its word and state, and the Home row, the session page and the palette all read them, so one item shows one word everywhere. A Review ready row counts as "review ready" in the headline and the lane headers, not as Your turn. The full status vocabulary is Needs you, Your turn, Working, Stalled, Failed, Finished or Stopped, Review ready, Merged and Released.
- A reason never repeats the state word. `reasonOfRun` gives "{phase}: {error}", "at {phase}", "at merge: {error}" or "blocked by {error}" for a Failed run, and "Stopped" for a killed one; `reasonOf` gives a session's.
- Only a workflow run has stations, and `stationsOf` (`views/home/lanes.ts`) is the one source: it returns the run's declared phases and which one the run is at. A plain session (Claude work with no run) has no stations and no track; it keeps Claude's own state words. The line track's tooltip, the group header, the session page's strip and the palette's run detail all read it, so they never name a different station.
- A state is always a word; the icon may sit beside it but never replaces it.
- Stalled comes from `SessionInfo.last_output_ms` (core stamps it at most once a second) compared with the clock at render; no timer runs for it.
- Time in state comes from `SessionInfo.status_at_ms` (core stamps each status or attention change, in memory only); Home shows it as "4 min" or "6 h 40 min".
- Shells and editors have no Claude state: they show their object icon, or Failed when they exited with an error.
- Desktop notifications use the same words: "Needs you: SHOP-142 Rate-limit login".
- Away from the Home list (a session page, Terminals, the tracker views, Settings), a decision that arrives raises one toast in the same words, "Needs you: SHOP-142 Rate-limit login", with Open (its session page). Arrivals while that toast shows merge into "3 need you", whose Open goes Home (`shell/arrivals.ts`).

### 6.2 Terminals and the sidebar

The Terminals tab of the app header carries the open-tab count. The sidebar (`shell/Sidebar.svelte`, width in `shell/sidebar-state.svelte.ts`) shows only in Terminals. It holds one 32px row per open tab across projects, in the `⌘1`-`⌘9` order: the line swatch, the title, and the status word for a Claude tab. Right-click a row for Close, Move to new window or back, Make this a work item and Close project; drag a row out of the window to detach it.

The footer is pinned: the usage line (`sidebar-usage`, `gauge`) as "Claude 3/4 · 5h 41%", "Restart needed" or "Update ready · Restart" when there is one, and the Settings gear.

Width: `SIDEBAR_DEFAULT` 264px, `SIDEBAR_MIN` 200px, `SIDEBAR_MAX` 360px, never over 30vw. Drag the edge, or focus it and use the arrow keys (16px, 64px with Shift). `⌘B` hides the sidebar entirely; there is no icon column.

### 6.3 App header and view header

- The app header (`shell/AppHeader.svelte`) is `--k-h-app-header` high, on `--surface-1` with a `--rule-1` bottom rule. From the left: the mark (a K drawn as a trunk and two 45° branches, `$lib/ui/Mark.svelte`; the junction is the lamp: while decisions wait (`decisions().length > 0`) the upper branch is `--signal-mark` instead of `--line-teal`, with no transition, and the dock badge carries the same count where the platform has one), the Home tab (with the decision count in amber, `--signal-text`, whenever decisions wait and the Home list is not on screen), the Terminals tab with its count, then Find work (`search`, opens the palette) and New. Tabs are 600 weight; the current tab is ink with a 2px ink underline. Keys show in tooltips only. On macOS with custom decorations it leaves 80px for the traffic lights, and it is the window's drag region.
- The view header (`shell/ViewHeader.svelte`) is a 40px strip under the app header. It is bare on Home. On a session page it reads "Home › {title}", except in compact density, where the header is bare there too. In Terminals it holds the tab's icon or state, the title (`.k-type-status`, 20px/28px at wdth 112%, which the 40px strip absorbs so the terminal area does not move), the project chip (`view-header-project`), the branch (`view-header-branch`) in a worktree, the session usage "ctx 43% · $1.20" (in the needs colour above 85% context), the "Live status off" badge with **Fix**, and the Info icon button. In the tracker views it holds the scope button "Shop · Show all projects" (`scope.clear`).

With custom decorations on Linux the view header carries the window buttons (Minimize, Maximize, Close) at its right end, so it is not bare on Home there. On macOS the traffic lights sit in the app header.

### 6.4 Panes and the Info drawer

Panes and the Info drawer belong to Terminals.

- A pane has a 24px label row only when its tab has two or more panes: object icon, name, state. No buttons. The focused pane's label row has a 2px top line in the project colour. Pane actions (close, zoom, split, detach, restart, rename) live in the palette, the keys and the label row's right-click menu.
- The Info drawer (`views/work/InfoDrawer.svelte`) is 320px on the right, closed by default, remembered per tab, toggled with `⌘I`. It holds Claude's task list, the files touched, the session's workflow runs, worktree and branch, model and spend. With the tracker setting on it adds Ticket, Changes and Pull request and the stage track. It slides 12px and fades over `--k-dur-panel`.

### 6.5 ClaudeAnswer and the Needs you strip

`$lib/ui/ClaudeAnswer.svelte` (#580, #617) renders Claude's question: numbered option buttons answered with `1`-`9`, and a reply field with a Send icon button. The strip at the top of a pane (`views/work/AskBar.svelte`, on the needs tint) and the session page's reply (`views/session/ClaudeCentre.svelte`) use it. Home's decision panel answers through `$lib/claudeAnswer` (§6.8). Answering sends the keystrokes and removes the strip.

### 6.6 Find work and which-key panel

`shell/palette/`, `shell/WhichKey.svelte`, `shell/KeyPanel.svelte`. Find work (`palette.open`, `⌘K`) is one palette (#619, #660) does search, jump and actions in three sections: Work (work items, sessions and runs by state, Needs you first, finished ones included, then projects), Actions (commands with their chord as a keycap in the UI font, right-aligned) and Settings (theme, font, notifications, tracker, keys; every other key stays in Settings). Rows sit on one grid: title, project, state 96px, key 120px. It opens at once with row 1 selected (`--k-select`, `--k-ink`). `⌘P` and Open project… open the same palette. The which-key panel shows the prefix key's continuations.

### 6.7 New, sheets, dialogs, menus, toasts

- New (`CaptureOverlay.svelte`, whose body is the shared `NewWorkForm.svelte`) is a `Sheet` 560px wide at 20vh over the 30% overlay. It holds a project select, a primary Start button (`⌘↩` starts Claude in a new worktree), the field "What should get done?" and the "Try 3 ways" toggle (Start then starts three attempts once). `⌘⇧↩` files one ticket and runs the project's ticket-pass workflow. The sheet stays open and a log under the field lists what started, with a state icon for each session. `Esc` closes it and returns focus to where it was.
- The same form is Home's New work panel (§6.8): `NewWorkForm.svelte` takes the id prefix (`capture` for the sheet, `home-capture` for the panel), so both can be on screen without an id or test id collision. Each surface has its own text, pending state and log; the panel is not autofocused, has no key hint line, `Esc` in its field returns focus to Home's list, and its project follows the row Home has selected until you pick one by hand.
- Filing a ticket is disabled with a reason when the project has no tracker.
- Floating layers use `--k-float`, `--k-shadow` and `--k-r-float`. Menus fade and scale in; the palette and New open at once (#660); see §8.

### 6.8 Lists: Home and the tracker lists

Home (`views/home/HomePane.svelte`, #658) lists every work item, grouped by project, each on its own line track (§6.10):

- The headline (`--type-status`) is a run of phrase buttons from `lanes.ts` `phrases(counts())`, for example "2 need you, 1 failed, 1 review ready, 4 working, 2 done today." A click filters the list to that phrase and `Esc` clears it. "Nothing needs you." leads when no decision is open; with nothing open it reads "Nothing needs you. 3 projects, no work yet." (the open projects of your own); with only terminals open it reads "Nothing needs you." One function (`counts()`) feeds the headline and the lane headers.
- The decision panel (`DecisionPanel.svelte`) shows one decision at a time, sticky under the headline and as tall as its content. Its meta line reads "{what} · {i} of {n}, waiting {time}" on the left ("Needs you · 1 of 3, waiting 4 min", {what} from `DECISION_WORD`), and on the right the item's key and title, its line swatch and its project. Under it come the question once in `--type-question` (`--type-title` and 2 lines in compact density), the numbered options (chips with a `--signal` tint over `--signal-wash` and a 1px `--signal-mark` edge) and the reply field "Or answer in your own words, ↩ sends", then Claude's context sentence (one line in compact density) and, for a permission prompt, the note that Always allow adds the command. The decision's own row stays in its lane, where a 2px `--signal` inset on its left edge marks it as the panel's target. Options by kind (`KINDS`):
  - Question: Claude's own options, or for a permission prompt Allow once, "Always allow in {project}" and Deny, with the note that Always allow adds the command to the project's allowed commands.
  - Review ready: Approve and merge, Open the review.
  - Failed: Retry, Open, and Drop.
  - Keep one of {n} attempts: Compare the attempts (§6.15).
    Digits always answer this panel. An answer waits 10 s behind an undo toast "Answered: …", and the panel ignores keys for 250 ms after the decision changes.
- Since you looked (`SinceYouLooked.svelte`, `since.ts`) lists what changed since this window last looked: released, merged, failed, CI failing, one event per item. It is the top of the 332px right column when the container is 1280px wide or more, otherwise one line under the headline that expands. It shows 8 rows, then Show more, and marks an item seen after 3 s on screen. A click lands on the item's row or opens it.
- The right column (`home-side`, 1280px and wider, absent on first run) holds, top to bottom and scrolling as one: Since you looked (only with events), the New work panel (the shared form of §6.7: field, project select with "Claude, new worktree", Try 3 ways, a full-width Start, "Project follows the row you are on.") and the Projects section. Projects lists every open project of your own in sidebar order, each with its line swatch, its name and three icon buttons: New work (puts the project in the panel), Claude and Terminal (start a plain session in a new tab of that project and show it), then an "Add project..." link. Below 1280px the panel is not shown (`⌘N` opens the sheet) and Projects sits at the end of the scrolling list, its New work button opening the sheet on that project.
- A lane is a project: a 28px header (the line swatch, name, base branch, counts in words) and a 4px trunk in the project's colour down the left gutter. Each 28px row branches off the trunk at 45°: title (300px at most, the full title after 500 ms of hover), track 280px, the status word (Needs you in amber, Failed in red, the reason after it), time in the state. A plain row has no track: its title spans the title and track columns. Under the plain rows, each workflow gets a group: a header row (the workflow name, "· {n} running", and its step names centred over the stations, once for the whole group) then its rows, each with a track of N stations for the run's N steps. A workflow that declares no steps shows its name only, and its rows show the run's phase word in the track column. Groups are split by workflow and step list and sorted by name; the headline's "done today" counts workflow runs only, and a plain session that ends leaves Home (it stays in Find work). A project with nothing open has no lane: idle projects are in the Projects section, not in the list.
- A live terminal (shell, editor, tool) of an open project is a row beside the Claude rows, in the lane's plain section and in its start-time order (`terminalRows()`, Home only: the palette, `⌘J`, the dock badge and the session page do not list it). It has no state: no track, no mark, no detail, its kind word ("nvim", the tool's label, "Terminal") in `--ink-3` in the status column, and it never counts in the headline or a lane header. `↩` reveals its pane, `⌘⌫` drops it like a Claude row; `⌘.`, Diff and Approve do not apply. A terminal that exits while Home holds focus keeps its place until focus and pointer leave.
- Inside a lane, Needs you comes first, then Your turn, Review ready and keep-one, then Failed (each oldest first), the rest by start time, ties by title then id. The decision panel's "i of n", Space and ⌘J step through the decisions in that order, lane by lane, the plain rows before the workflow groups. Rows never reorder while Home holds focus or the pointer: a change applies on blur or after 2 s without a key or click. A click on a row selects it, a click on its title or `↩` opens its session page (a double click on the title opens once: the second click never reaches the page), and `→` unfolds the "N done today" fold at the end of the row's group; older finished work leaves Home and stays in Find work.
- Time in state reads `SessionInfo.status_at_ms` (core, in memory) and counts from when this window saw a later change: "<1 min", "4 min", "6 h 40 min", "2 d 1 h". A selected row has the surface-1 fill and a 3px ink bar in the gutter. The amber ground belongs to the decision panel only (#656).
- The 28px key footer (`shell/KeyFooter.svelte`) shows only the keys that apply: Move, Open, then the panel's `1`-`N` Answer and `R` Write a reply, Next decision, Diff, Approve and merge, Drop, Undo, New work and Find work. When the keys do not fit on one line it drops whole items from the end rather than wrapping a hint.

The tracker lists (Queue, Tickets, Pull requests), shown with the setting on, use Home's row grammar through the `.k-signal-row` class (`styles/base.css`): a 1px `--rule-1` rule under each row, at least `--k-h-lane` high (two lines when the row has a detail line), `--type-body`, the `--surface-1` fill and the 3px ink bar when selected. Group headers use `--type-lane`, column headers `--type-station`. Each title starts with its state mark (`StateIcon`, `decisionMark` in `views/work/stage.ts`): Needs you when Claude asks or a review is requested of you, Your turn when Claude replied or left a diff to review, Failed when a check or step failed, Finished when done, none otherwise. Only those two decisions are amber (mark and track lamp); Backlog, Up next, Approved, ages and staleness read in ink (`--ink-2` with the number). Muted rows (started tickets, your own pull requests, Claude sessions Kelta did not start) take an `--ink-2` title, never `opacity`; their actions keep full contrast. Words beyond the state vocabulary (§6.1): the Queue's zones Yours, Working and Waiting on others, its headline "17 yours · 1 working · 1 waiting on others", and Tickets' To start group Started. These views use the Signal colour names only; `styles/chrome.test.ts` keeps the old names out of them.

### 6.9 Session page

`views/session/SessionPage.svelte` (`page.ts`, `review.svelte.ts`) is one piece of work. A session opens it from its Home row, `Esc` returns to the same row. A missing work item shows "Work item not found." (§6.13).

- The header: the title in `--type-display`, the status as "Word, detail", the time in state, the project swatch and the branch. Ghost buttons: Open terminal (`T`), Write to Claude or, in review, Request changes (`R`), and Stop (`⌘.`). The drop confirm sits inline.
- The strip map (`StripMap.svelte`) shows only for a run that declares phases, with those phases as its stations (a plain session's page and a run without phases have none, and the header goes straight to the columns), with their notes: Passed, Ahead, "started HH:MM", "since HH:MM", plus the pull request number and CI. In compact density the notes move into each station's tooltip.
- The left column is 316px: Claude's plan ("{done} of {n} done"), Pull request and Log. Below 1280px of width it is 260px and the ship panel moves under the centre. Below 700px of height the ship panel becomes a 56px bar under the centre and the left column keeps its width (316px, or 260px below 1280px), so a short but wide review keeps its columns.
- The centre depends on the state:
  - Working, Needs you, Your turn: `ClaudeCentre.svelte`, with the reply field "Write to Claude while it works". On Your turn the reply field takes focus.
  - Failed: `FailedCentre.svelte` with "Why it failed", "Failing check: {name}", Retry (`1`), Open terminal (`2`) and Drop.
  - In review (a pull request is open and it is your turn, or the work finished): `DiffView.svelte` and, on the right, the 340px `ShipPanel.svelte` with "Approve and merge after CI", "Then deploy to production", Request changes and Cancel the merge.
  - Keep one attempt: Compare (§6.15).
  - Finished or anything else: "Claude's last message".
- Below 1100px of width, and only then, the page uses tabs (Session, Diff or Attempts, Claude's plan, Pull request, Log) and the ship panel is a 56px bar under the content; the strip names the current station and its neighbours (3 names). `Tabs` (`$lib/ui/Tabs.svelte`) move focus and selection with `←` and `→`.
- The centre's keys work from every tab: pressing one switches to the centre and acts there (Retry and Open terminal on a failed item; the file, line, hunk, comment and viewed keys in review). `A` and `U` act in the ship bar, which stays visible on every tab. The page's own keys (`T`, `R`, `Esc`, `⌘.`, `⌘⌫`) work on every tab too.
- The key footer follows the state (§7). It lists the page's own keys first (answers, review or Compare keys, reply, Drop) and `Esc`, `T`, `⌘.` and `⌘K` last, and `KeyFooter` hides whole items that would wrap.

### 6.10 Line track

`LineTrack.svelte` and `lineStage.ts` draw a work item on its project's line. A track is 280×28 (200×24 in compact density). The travelled part is 4px in the line colour, and a cased line adds a 1px ground stripe. The way ahead is dashed `--ink-4`. On Home a track has one station per step of the workflow run it draws (`count`, the station spacing from `stationX`); plain sessions have no track. Only the tracker views' `lineOf` keep the five stations Plan, Build, Review, Ship and Done. `LineTrunk.svelte` draws the lane's trunk, and `StripMap.svelte` the larger track of the session page. Marks:

- Working: an ink disc.
- Needs you: an amber disc with one pulse.
- Failed: a red 3×16 bar.
- Merged: a ring. Released: a capsule.
- Paused: two ink bars. Ended: a small ink-3 dot.
- Attempts: up to three thin parallel lines.
- A branch leaves the trunk at 45°. Angles are only 0, 45 and 90°.

### 6.11 Chips and badges

- Flat: `--k-r-control` radius, muted text at 12px, no coloured fill. A coloured pill would compete with the state marks.
- Optional chips and badges hide whole when the room runs out (container queries); their text is never cut to a few letters.
- Counts are tabular.

### 6.12 Forms

- Button: 32px high (28px for `sm`), radius `--k-r-control`. Default: `--k-raised` with a 1px `--k-line`. Primary: `--k-primary` fill and `--k-primary-ink`. Disabled primary: `--k-select` fill and a `--k-fg-subtle` label, no opacity. Danger: `--k-danger` fill. Ghost: transparent with a 1px `--k-line-strong` outline. Labels name the action ("Start", "Open").
- TextInput and Select: 1px `--k-line-strong`, radius `--k-r-control`. Focus is the focus ring.
- Toggle: the thumb carries a notch on the on side, so state is not colour-only.
- Tabs: text only; the active tab is 600 with a 2px underline. `←` and `→` move focus and selection to the next enabled tab, wrapping.
- Kbd: one quiet mark per chord in mono 12. macOS writes `⌘⇧K` as one word, Linux joins keys with `+` (`Ctrl+Shift+K`). Inside a Button the chord is plain glyphs, not a keycap.
- Settings: one layout grammar for every section (`views/settings/layout/`): section head, `SectionForm`, groups, rows and cards. Sections add no layout CSS of their own. Settings belongs to no project: it opens over the window like the global views, `Esc` or `⌘,` closes it.
- Path fields: a text input with a **Browse…** button that opens the system picker. Cancel leaves the field alone; typing the path stays possible.
- Line picker: §2.1. Tag and tracker colour picker: §2.7.

### 6.13 Empty and error states

`$lib/ui/EmptyState.svelte` and `ErrorState.svelte`: a 20px icon in `--k-ink-3`, a heading, one sentence, at most one button, top-left, no illustration. Home's first run is the exception: two peer buttons. Home with nothing listed draws a specimen lane under the block: a ghost project and one row, "Your first piece of work", at Plan in `--ink-3` with dashed rules, at least 32px under the last project lane, its station names kept at any width, and "Work you start shows up here, on its project's line." Shipped copy:

- Home, no project: "Add a project to start." with the body "Pick a folder with a git repository. Kelta finds its repos and remotes." and two buttons of equal weight, **Add project...** and **Set up with Claude**.
- Home, nothing running: "Nothing running." with one in-page **New work** button (the header keeps its own, global one), the specimen, and the open projects as rows.
- Session page, work item not found: "Work item not found." with "It was finished and removed, or it belongs to another project."
- New, a project without a tracker: "{project} has no tracker. Add one in Settings › Projects." (`CaptureOverlay.svelte`).

Errors say what failed and what to do: "Could not file the ticket: GitHub said 401. Check the account in Settings › Integrations."

### 6.14 Language (#344)

English, French and German. English is the source: every visible string goes through `t()` or `tn()` (`lib/i18n`), keyed by its English text. `fr.json` and `de.json` hold the translations, and a test fails when a key the source uses is missing from either. `app.language` (`system`, `en`, `fr`, `de`; Settings › General) applies at once, and dates and relative times follow it. Not translated: ticket and PR content, terminal output, config keys and TOML.

French and German run longer than English. Design every label for the longest of the three:

- No width that fits only the English word. Buttons, tabs, sidebar rows, chips and settings rows size to their text or sit in a flexible track.
- Content may end in an ellipsis: a ticket title, a branch, a path. A label may not. If it will not fit in all three languages, shorten the English (a verb, not a sentence) and put the full text in the tooltip.
- An optional mark hides whole when the room runs out. It is never cut to a stub. Required marks stay.
- One message per sentence, with `{name}` placeholders and `tn()` for plurals. Never join fragments: word order moves between languages.
- Chords, keys and ids stay as typed (mono).

Check a change in German and French before it lands: switch the language, then look at the app header, the sidebar, Home, the session page, Compare, New and Settings.

### 6.15 Compare

`views/session/Compare.svelte` shows the attempts of a Try 3 ways side by side, inside the session page. It opens from the keep-one decision on Home ("Keep one of {n} attempts", `1` on the panel) and from the session page of any attempt.

- The map: the trunk splits into one line per attempt. The selected line is 8px, a failed attempt ends in a red bar, and labels read "{n} {state}".
- One column per attempt: an "Attempt N" select button, its status or "Attempt {n} failed at {check}: {reason}", the approach (Claude's message), "+a −d · Took X", the file count and list, and Tests (the CI label and the failing checks).
- `↩` opens the focused attempt's diff at full width, with "Back to the attempts". `D` diffs against the selected attempt and reads "Attempt n against attempt m".
- The primary button reads "Keep 2, drop 1 and 3" (`⌘↩`). It is disabled with "Wait for every attempt to finish" until every attempt has settled. Keeping shows a toast "Kept attempt N" with Undo (`U`).

## 7. Keyboard and focus

The prefix key (`ctrl+shift+space`, then a key) and the Linux modifier rules are in SPEC §4. Default chords live in `crates/kelta-proto/src/actions.rs`.

| Action                                      | macOS         | Linux                               | Prefix    |
| ------------------------------------------- | ------------- | ----------------------------------- | --------- |
| New                                         | `⌘N`          | `Ctrl+Shift+N`                      | `w`       |
| Home                                        | `⌘0`          | `Ctrl+Shift+0`                      | `0`       |
| Terminals 1-9                               | `⌘1`-`⌘9`     | `Ctrl+Shift+1`-`9`                  | `1`-`9`   |
| Next / previous decision                    | `⌘J` / `⌘⇧J`  | `Ctrl+Shift+J` / `Ctrl+Alt+Shift+J` | `u` / `U` |
| Find work                                   | `⌘K`          | `Ctrl+Shift+K`                      | `:`       |
| Switch project                              | `⌘P`          | `Ctrl+Shift+P`                      | `p`       |
| Stop (not in a terminal)                    | `⌘.`          | `Ctrl+Shift+.`                      | `q`       |
| Info drawer                                 | `⌘I`          | `Ctrl+Shift+I`                      | `i`       |
| Toggle sidebar (`rail.toggle`)              | `⌘B`          | `Ctrl+Shift+B`                      | `b`       |
| Back / forward                              | `⌘⌃←` / `⌘⌃→` | `Ctrl+Alt+Shift+[` / `]`            | `-` / `=` |
| New shell or template in this tab           | `⌘T`          | `Ctrl+Shift+T`                      | `c`       |
| Settings                                    | `⌘,`          | `Ctrl+Shift+,`                      | `,`       |
| Queue (tracker setting on)                  | `⌘⇧0`         | `Ctrl+Alt+Shift+0`                  | none      |
| Tickets (tracker setting on)                | `⌘⇧B`         | `Ctrl+Alt+Shift+B`                  | `t`       |
| Pull requests (tracker setting on)          | `⌘⇧R`         | `Ctrl+Alt+Shift+R`                  | `r`       |
| Refresh a tracker list (tracker setting on) | `⌘R`          | `Ctrl+Shift+R`                      | none      |

`⌘E` (`workflows.open`) also opens Home. Split, focus, zoom, close, search, copy and paste keep their chords.

In-view keys, the same on every platform (`lane.*`, `decision.*`, `diff.*`, `compare.*` in `actions.rs`):

- Home: `J` `K` or the arrows move, `↩` opens, `→` unfolds the done row, `Space` goes to the next decision, `1`-`9` answer the panel, `R` replies in the panel, `D` diff, `A` approve merge, `⌘⌫` drop (the row asks "Drop #203? ⌘⌫ again, Esc to keep", then a 10 s undo toast; drops in a row share one, "Dropped 2", and U brings them all back), `U` undoes the latest undo toast (each keeps its own 10 s), with none it cancels the selected row's armed merge, `N` new work. `Esc` follows §6.8.
- Session page: `Esc` goes back, `T` opens the terminal, `R` writes to Claude (Request changes in review), `⌘.` stops, `⌘⌫` drops, `Space` opens the next decision's page, on every tab. The centre's keys below (Retry, Open terminal, and the file, line, hunk, comment and viewed keys) also work from every tab: they switch to the centre and act; `A`/`U` act in the ship bar, which stays visible on every tab. Failed: `1` Retry, `2` Open terminal. In review: `A` approves and merges after CI (`U` cancels the merge), `[` `]` move between files, `J` `K` between lines, `,` `.` between hunks, `C` comments on the line, `V` marks it viewed.
- Compare: `←` `→` focus an attempt, `1`-`9` select it, `↩` opens its diff (`Esc` goes back), `D` diffs against the selected attempt, `⌘↩` keeps the selected attempt.

`Esc` leaves a text field with its draft kept, then the page. "Single-key shortcuts in lists and boards" off turns the plain keys off, not `⌘⌫`. Keys show only in the 28px footer of a page, in tooltips and in menus. When the footer runs out of room it hides whole keys from the end; Esc and the page's main key (`keep` on `FooterKey`) stay. Buttons carry theirs in the tooltip.

Focus ring: 2px `--k-focus`, 1px offset. A page root that takes focus to receive keys (the session page) draws none; the controls inside keep it. Anything shown only on hover also shows on focus-visible.

## 8. Motion

Motion says one thing each time: a phase finished, a decision arrived, a page opened from its lane.

1. A phase completes: the travelled line draws to the new station over 420 ms (`cubic-bezier(0.2, 0.8, 0.2, 1)`), then the station mark drops in over 120 ms. Never on first draw.
2. A decision arrives: the disc turns amber over 160 ms, then one ring pulse of 900 ms. It never loops.
3. The decision panel opens: a 220 ms `clip-path` reveal, `cubic-bezier(0.16, 1, 0.3, 1)`.
4. Opening a work item: the row's track grows into the session's strip map (a view transition) over 260 ms while the other rows fade to 25%. Esc runs it back in 200 ms and lands on the same row.

The palette, the New sheet, menus and J/K focus moves are instant. The Info drawer slides 12px and fades over `--k-dur-panel`.

| Token               | Value                                 | Use                                     |
| ------------------- | ------------------------------------- | --------------------------------------- |
| `--k-dur-panel`     | `160ms`                               | Info drawer                             |
| `--k-ease-overlay`  | `cubic-bezier(0.2, 0.8, 0.2, 1)`      | lane-to-page curve                      |
| `--k-duration-fast` | `90ms`                                | hover, press, out transitions           |
| `--k-duration`      | `150ms`                               | disclosure, toasts                      |
| `--k-ease`          | `cubic-bezier(0.215, 0.61, 0.355, 1)` | default curve (cubic out)               |
| `--k-delay-show`    | `150ms`                               | a loader appears only after this        |
| `--k-shift`         | `1`                                   | movement factor; 0 under reduced motion |

`lib/ui/motion.ts` holds the durations (`DURATION`) and the four motions; Web Animations and Svelte transitions read it, not the CSS.

State has no spinner: Working is its icon and an elapsed time that updates every 30 seconds. `app.animations` sets `<html data-motion>`. `reduced` (automatic under safe graphics) keeps the fades of floating surfaces and drops movement. `reduced`, `off` and `prefers-reduced-motion: reduce` make the four motions above instant; `off` and the OS preference also stop every CSS animation and transition. Nothing loops at idle (the `idle` e2e spec checks it), and only transform, opacity and the panel's clip-path animate (`scripts/check-no-timers.sh`).

## 9. Copy rules

- Short words, sentence case, no exclamation marks, no "simply", no "seamless", no "effortless".
- Say what happens: "Start", "File ticket", "Open", "Mark seen". Not "Submit", not "Proceed".
- Name things the same everywhere: "Claude session", "workflow run", "project", "ticket", "pull request", and the five state words. "Work item" stays an internal term; the UI says "worktree" for the branch folder.
- Errors say what failed and what to do.
- German addresses the reader as Sie (Sie, Ihnen, Ihr), never du; French as vous. A test scans de.json for du, dich, dir, dein and euch.
- Home is a screen: "on Home" ("show on Home", "Nothing open on Home"), never "in Home". The built-in Home project keeps "in the Home project".
- No metaphor words in the UI: floor, fold back, unfold, lit lane, lands in.
- One status vocabulary (§6.1). The time column is always time in the current state. Attempts are numbered 1, 2, 3.

## 10. Decisions

- A work desk, not a multiplexer: the unit is a piece of work from intent to merged change.
- One app header; the sidebar only in Terminals.
- Home is lanes: one list grouped by project, with the headline counts matching the rows (#658).
- One loud thing: only the open decision gets the amber ground (#656).
- Keys live in the footer, tooltips and menus (#661).
- Selection is a tint (#625).
- Themes recolour the terminal only (#586).

## 11. Checks

- `cd ui && pnpm exec vitest run src/styles/tokens-doc.test.ts` diffs the tables above against `tokens.css` and `ICON_FOR`, and rejects the retired words.
- Screenshots: `cd ui && README_SHOTS=1 pnpm exec playwright test readme-shots` rewrites `docs/images/readme/{home,running,review,compare}.webp`.
- Switch to German and French and look at every screen you touched (§6.14).
