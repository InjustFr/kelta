# Settings: integrations and advanced

The Settings pages that connect Kelta to other things (accounts, tools, plugins, triggers, editors), show its health, and configure the ticket and pull request views.

## Sub-features

- `int-accounts` **Accounts**: **Secret storage** status (keychain or file, with advice and unlock), **Connected accounts** cards with **Test** and remove, **No accounts yet** with **Add account**.
- `int-account-wizard` **Add account** wizard: kind, URL, token field or **Sign in with browser** device code, **Save and test**, result.
- `int-tools` **Tools**: **Add tool** form, **Your tools** list (id, command, kind `pty` or `web`, source badge) each with **Check**; shortcuts per tool.
- `int-plugins` **Plugins**: **Install plugin...**, installed list with **Enabled**, **Grant** (permissions), **Uninstall**.
- `int-triggers` **Triggers**: **All triggers**, **Test** / **Run test**, **Recent runs**, **Refresh**, **Edit TOML**.
- `int-editors` **Editors**: Open files in, When Claude edits a file, editor presets.
- `adv-performance` **Performance**: **Show performance overlay**, **Live memory**, web views.
- `adv-health` **Health**: known problems with a fix button (**Install hooks**, **Install MCP**...); the count shows as a badge on **Advanced**.
- `adv-graphics` **Linux graphics** (Linux only): graphics workarounds.
- `src-sources` **Sources** (tracker views): a card per source with **Board**, views (**Add view...**, remove), status colours, **Ticket fields**, **Routes** (**Add route**), **Add source**, **Refresh**.
- `src-reviews` **Reviews** (tracker views): which pull requests show.
- `src-tags` **Tags** (tracker views): **New tag**, rename, colour, delete.

## How to get to it (user POV)

- Settings (Meta+,) then the page in the left list; Integrations and Advanced hold several parts on one page.
- **Add account**: also from a source picker or a ticket empty state ("Add a ticket source").
- **Install plugin**: also palette or `kelta-ctl plugin install <src>`.
- **Fix** next to **Live status off** in the view header opens Health or Diagnostics.
- Sources, Reviews, Tags exist only with tracker views on.

## Driving it with verify

Preconditions: `verify up`, tracker views on. Tour parts `settings`, `settings-extras`, `integrations-dialogs`.

- **Accounts.** Integrations page: `accounts-section`, `backend-status`; `Add account` opens `account-wizard`; account cards `account`.
- **Tools.** `Add tool` opens `add-tool`; `Check` per tool.
- **Plugins.** `Install plugin...` opens the dialog `Install plugin`.
- **Triggers.** `Test` button per trigger; the run result is a toast or `test-result`.
- **Performance.** `Show performance overlay` shows `perf-hud`; click again to hide.
- **Health.** `health-count`, `health-problem` rows with their fix button.
- **Sources.** Sources page: `source-card`, `source-routes`, `add-source` (opens the source picker sheet).
- **Tags.** `New tag` shows `tag-new`.

## Gotchas

- The mock has no accounts, so **Test** results and device sign-in are not real; `account-test-result` shows the mock's answer.
- Tokens never appear in config files; the secret field writes to the keychain or an unlock-protected file.
- Installing plugins or hooks changes real files in the app: not driven here.
- Reviews has no visible controls in the mock fixtures.
