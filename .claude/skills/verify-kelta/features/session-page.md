# Session page

The page of one Claude session or workflow run: status word, project and branch, what Claude is doing, its plan, the changes, and the buttons to steer or stop. It opens over Home.

## Sub-features

- `session-open` open from a Home row (click, then Enter) or from Find work.
- `session-status` the status word (`Working`, `Your turn`, `Failed`...) in `session-status`, with `session-time`.
- `session-steer` write to Claude while it works (`steer-field`: Send note, Redirect, Pause).
- `session-stop` `session-stop` interrupts Claude at once; a second click within 3 seconds asks `Stop and close` (`stop-confirm`).
- `session-back` `session-back` or Esc returns to Home.

## How to get to it (user POV)

- Home, click a row, press Enter.
- Meta+K, type the title, Enter (see find-work).
- Click an answer's row in the Needs you strip.

## Driving it with verify

Preconditions: `verify up` done. Runnable recipe: `steps/session.mjs`.

- **Open.** Click `header-home`, click `[data-testid="home-row"][data-id="0199a6b2-0000-7000-8000-000000000001"]`, press Enter. Expect `session-page` focused.
- **Read.** `session-status` contains `Working`; the title reads `SHOP-142 Rate-limit login attempts`. Screenshot `1-session.png`.
- **Steer.** Fill `steer-field` with `use the ledger`, click `steer-note`. `calls()` holds `session_write` for that session whose bytes spell the text, then a final Enter (byte 13).
- **Stop.** Click `session-stop` once: `calls()` holds one `session_stop`. (A second click within 3 s opens `stop-confirm` instead.)
- **Back.** Click `session-back`; `home-pane` is visible and `session-page` gone.

## Gotchas

- `session_write` data is an object of byte values: rebuild the text with `String.fromCharCode(...Object.values(data))`.
- Steer text goes to the terminal as a bracketed paste (`ESC [200~ ... ESC [201~`), so it is inside the bytes, not a separate field.
- The page layout depends on the item kind: plain session, workflow run, failed, review ready. A row on a ticket or run shows different panes (`run-*`, `failed-*`, `ship-*` ids).
- Status here comes from the mock's session state; the real value comes from Claude hooks through the core.
