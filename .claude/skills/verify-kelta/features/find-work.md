# Find work

The palette finds work items, sessions, projects, actions, tickets, pull requests and settings; Enter jumps to or runs the choice.

## Sub-features

- `find-open` opens with the first row selected, no animation; Esc closes and gives the keyboard back.
- `find-recent` **Recent** group first.
- `find-work` **Work** group: work items, sessions, projects; a work row shows its project, state word (`Asks you`, `Working`).
- `find-actions` `>` prefix: every command with its key (Split right, Open Queue, Zoom pane...), **Open {tool}** and **Open {tool} for project...** (with "not installed" when missing), **Run {workflow}**, plugin commands, **New work: {text}**.
- `find-tickets` `#` prefix (tracker views): **Start work on**, **Run workflow on**, **Move ... to**, **Assign ... to me**, **Open ... in browser**.
- `find-prs` `!` prefix (tracker views): pull requests with repo, number, title, author.
- `find-settings` `,` prefix: **Settings: Keys**, **Settings: Notifications**, **Changed by you**, **Edit settings file**, and individual settings with their value (changing a switch there writes it). Typing `settings` without a prefix puts **Open settings** first.
- `find-project` **Choose a project** picker: the same component restricted to projects (Meta+P, and after **for project...**).

## How to get to it (user POV)

- Meta+K, the **Find work** box in the header, or the prefix key then `:`.
- Meta+P for the project picker.
- Prefix characters typed as the first character of the query.

## Driving it with verify

Preconditions: `verify up`; tracker views on for `#` and `!`. Runnable: `steps/palette.mjs`; tour part `palette`.

- **Open.** `Meta+K`: `palette`, `palette-input` focused; rows are `palette-item` with `data-group` (`Work`, `Actions`...).
- **Search.** Fill `billing claude`: first row contains `Billing` and `Asks you`.
- **Jump.** Enter: palette closes, `session-page` has `data-id="0199a6b2-0000-7000-8000-000000000005"`; Esc returns to Home.
- **Actions.** Fill `>`: items such as `Add project`, `Home`, `Open Queue`, `Split right`, `Work menu`.
- **Open settings.** Fill `settings`: the first row is `Open settings`.
- **Prefixes.** `!` lists pull requests, `,` lists settings.

## Gotchas

- On `--platform linux` the shortcut is Control+Shift+K.
- Which rows appear depends on fixtures and on the active tab (work actions only list for a work tab).
- `#` returned nothing in the mock for an empty query; type a key or word.
- Click a row with the mouse only when no sheet is open: the backdrop of an open sheet blocks clicks.
