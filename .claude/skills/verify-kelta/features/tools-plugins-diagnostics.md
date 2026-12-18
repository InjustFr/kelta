# Tools, plugins and Diagnostics

Programs and extensions that open next to Claude (lazygit, a web tool like Sapling ISL, a plugin's screen) and the Diagnostics pane that checks the install.

## Sub-features

- `tool-open` open a tool in a pane: it starts in the project, reuses a live one, can be hidden. Pty tools run in a terminal pane; web tools show a web pane.
- `tool-web` web tool pane: **Restart**, **Open in browser**, **Relaunch**.
- `tool-picker` **Open {tool} for project...** shows **Choose a project**.
- `tool-missing` "not installed" next to a tool in the palette; **Check** in Settings shows whether its program is found.
- `plugin-screen` a plugin's screen in a pane: **Reload screen**, **Disable plugin**; the plugin asks permissions for each call.
- `plugin-buttons` plugin buttons on a ticket or pull request; plugin commands in the palette.
- `plugin-install` **Install plugin** dialog: **Source** (path, git URL or archive), **Inspect**, the permissions list ("See your projects", ...), SHA-256, **Install**.
- `diag-pane` Diagnostics pane: summary, check list with **Check again**, **Copy report**, **Environment** (app info).
- `diag-badge` **Live status off** badge in the view header with **Fix**, which opens Diagnostics or installs the hooks.

## How to get to it (user POV)

- Tools: Meta+Alt+1 to 9 (nth tool), palette `Open {tool}` and `Open {tool} for project...`, tool icons, a pane menu.
- Plugin screen: a plugin command or button; plugin screens open in a tab.
- Plugin install: Settings > Integrations > **Install plugin...**, or `kelta-ctl plugin install <src>`.
- Diagnostics: the **Diagnostics** row in the sidebar (fixtures), **Fix** on **Live status off**, **Open diagnostics** on a terminal error, Settings > Advanced > Health.

## Driving it with verify

Preconditions: `verify up`. Tour parts `tools-and-diagnostics`, `integrations-dialogs`.

- **Web tool.** Meta+Alt+3 (Sapling ISL in the fixtures): buttons `Open in browser` and `Restart` visible.
- **Picker.** Palette `Open Sapling ISL for project`, Enter: the palette lists projects.
- **Diagnostics.** Click the column row `Diagnostics` (a `sidebar-session` with the kind word Diagnostics): `diagnostics-summary`, `check`, `app-info`; buttons `Copy report`, `Check again`.
- **Plugin install.** Settings > Integrations > `Install plugin...`: dialog `Install plugin`. Typing a Source and Inspect needs a plugin on disk: `ui/tests/e2e/plugins/hello-screen.spec.ts` does it with the example plugin.

## Gotchas

- Tool panes in the mock show a placeholder; the real web page and program are not proven.
- Meta+Alt+N opens the Nth visible tool; the order depends on settings.
- Plugin screens run sandboxed with granted permissions; the plugin screen pane and **Reload screen** are driven only by the plugin spec, not the tour.
- Installing a plugin copies files into Kelta's data folder in the real app.
