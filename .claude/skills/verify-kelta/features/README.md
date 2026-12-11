# Kelta verification map

Recipes for the user paths that matter most in Kelta. Read this index, then the file for the feature you touched. All of them run on the mock backend through `verify run` (see `../SKILL.md` for what that proves and what it does not).

## Baseline

- `verify up`, then `verify doctor` must pass.
- The mock starts from fixtures on every page load: projects **Shop** (open, branch `main`), **Billing**, **Kelta tools**; a Claude session on `SHOP-142 Rate-limit login attempts` (session id `0199a6b2-0000-7000-8000-000000000001`, working) and one on Billing's `4567 Invoice rounding differs from ledger` (`...0005`, asks you); 9 terminal tabs; a failed workflow run `#138 Validate coupon codes`. Ticket and pull request views are hidden unless the setting `app.tracker_views` is on (`--settings '{"app.tracker_views":true}'`).
- Default platform is macos: shortcuts are Meta+key. The app boots on Terminals.
- Shortcuts only work while focus is not in a text field, except those with a modifier.

## Features

- [Home: decisions](./home-decisions.md): the headline, the one decision on top, answering a question from the keyboard.
- [New work](./new-work.md): start a Claude task from the Meta+N overlay or from Home's panel.
- [Session page](./session-page.md): open one session from Home, read its state, steer, stop, go back.
- [Terminals](./terminals.md): tabs, panes, splits, live terminal output.
- [Find work](./find-work.md): Meta+K palette that jumps to work, sessions, projects and actions.

Not mapped yet: Settings, plugins and tools, review and ship panel, detached windows, quit and update dialogs. Check `ui/tests/e2e/` for specs on those and add a feature file when you drive one.
