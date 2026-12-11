---
name: verify-kelta
description: Drive and prove Kelta's UI (Svelte, run in a headless browser on the mocked backend) with Playwright, and prove core or kelta-ctl behaviour through the Rust integration tests. Use when a change to Kelta must be shown working, when asked to screenshot a screen or check a user path, or before claiming a UI or core fix works. Never touches the installed Kelta.app.
---

# Verify Kelta

Kelta is a Tauri desktop app (Rust core, Svelte UI) plus the `kelta-ctl` CLI. The installed Kelta.app may be running on this Mac with live Claude sessions. This skill never drives, opens or reads it. The helper is `.claude/skills/verify-kelta/verify` (Node, no dependency); run it from anywhere in the worktree.

## What is real and what is not

`pnpm dev:mock` serves the UI in a browser with `VITE_IPC=mock`: an in-memory backend (`ui/src/lib/ipc/mock.ts`, fixtures in `ui/src/lib/ipc/mock/fixtures/`) replaces Tauri.

- Proves: what the UI renders, stores, keyboard shortcuts, layout logic, texts, and which IPC command the UI sends with which arguments (`calls.json`).
- Does not prove: anything in Rust (core, SQLite, sessions, hooks, MCP, ctl socket, git worktrees, trackers), real terminals (xterm shows scripted mock output), the Tauri webview (WebKit on macOS; this runs Chromium), window chrome, menu bar, notifications, real timing. A mock answer such as "Started Claude in Shop" proves the UI asked for `work_start`, not that a worktree exists.
- If a claim depends on those, prove it with `verify rust` (below) and say what is still unproven.

## Isolation (found in the code)

- Data: macOS `$HOME/Library/Application Support/dev.kelta.Kelta` (`kelta.db`, history, bin); Linux `$XDG_DATA_HOME/kelta`. Config `$XDG_CONFIG_HOME/kelta` or `~/.config/kelta`, or `--config-dir`. Logs `~/Library/Logs/Kelta`. Sockets (`ctl.sock`, `keltad.sock`, `s/<sid>/`) in `/tmp/kelta-<uid>/`, or `$KELTA_RUNTIME_DIR` (`crates/kelta-proto/src/dirs.rs`).
- The mock path reads none of it. Keep it that way.
- Trap: `kelta-ctl` ignores `KELTA_RUNTIME_DIR` and uses `KELTA_SOCK`, else `/tmp/kelta-<uid>/ctl.sock`, the live app. A shell started by Kelta (including this agent's) has `KELTA_SOCK`, `KELTA_MCP_URL` and `KELTA_SESSION_ID` pointing at the real app. Never run `kelta-ctl` or call `mcp__kelta__*` tools to verify anything. `verify` strips every `KELTA_*` variable from what it spawns.
- Starting the real desktop binary against fake dirs needs `HOME`, `CFFIXED_USER_HOME`, `KELTA_RUNTIME_DIR` and `--config-dir` all set (this is what `bench/src/run.rs` does), and it opens a window on screen. Not part of this skill; do it only if Louis asks.
- Ports: 21060 dev server, 21061 `verify spec`. Override the first with `KELTA_VERIFY_PORT`.

## Launch

```
pnpm install --frozen-lockfile --offline   # once per worktree; --prefer-offline if it complains
.claude/skills/verify-kelta/verify up       # Vite on 127.0.0.1:21060, mock backend, headless use only
```

Ready when it prints `up: http://127.0.0.1:21060`. No data dir, migration or seed: the mock starts from fixtures on every page load, and nothing persists between runs.

## Doctor

`verify doctor` (read only, exit 1 on failure): the dev server is ours (pid file), the port belongs to that pid, the page serves with `VITE_IPC=mock`, headless Chromium is installed. It prints `KELTA_SOCK`; if set, it is the real app.

## Drive

`verify run <steps.mjs> [--platform macos|linux] [--settings <json>] [--no-boot]` opens a fresh headless Chromium (1440x900, reduced motion), loads the page, waits for the stores and the workspace, then calls your file's default export with `{ page, shot, calls, expect, out }`.

- `page` is a Playwright page. Prefer `getByTestId` (the `data-testid` values in the feature files; `grep -rn 'data-testid="home-row"' ui/src` finds the markup), roles and visible text. The English text on screen is also the i18n key: `grep -rn "Nothing needs you" ui/src` finds the component.
- `shot(name)` saves `<name>.png` in the run folder and returns its path. Take one before and one after each action.
- `calls()` returns every IPC command the UI sent, `[{cmd, args}]`. Use it as the "stored result": assert on `work_start`, `session_write`, `layout_save`.
- The mock is on `window.__keltaMock` (`state`, `emit(event)`, `output(sessionId, text)`, `failNext(cmd, error)`) and the stores on `window.__kelta`. Use them to set up a state (a Claude question, a failed run), never to perform the action under test.
- Default platform is macos (shortcuts are Meta+...). `--platform linux` uses Control+Shift+... and the DOM terminal renderer. On macos xterm draws to a canvas: to assert terminal text pass `--settings '{"terminal.renderer":"dom"}'`.
- A page error or console error fails the run. Steps in `steps/` are runnable examples, one per feature, and `steps/tour.mjs` visits every screen and dialog in one run.

Existing regression suite: `verify spec [file or -g pattern]` runs `playwright test` in `ui/` on port 21061 (starts its own server). Other gates: `pnpm check`, `pnpm lint`, `pnpm test` (vitest), `scripts/qa.sh`.

## Proving core and CLI

`verify rust [package...]` runs `cargo nextest run --no-fail-fast` (default `kelta-ctl kelta-server`; add `kelta-core`, `kelta-work`, `kelta-term` as needed) with `KELTA_*` stripped. These tests start a real `Core` or ctl server on a temp dir (`Dirs::under`), with a fake UI bridge, terminals and trackers, and `kelta-server`'s `e2e_fake_claude` runs the real `kelta-ctl hook` binary against it. They never see Louis's data. `kelta-core`'s `real_claude` test is opt-in (`KELTA_REAL_CLAUDE=1`): do not set it. Not covered: `apps/desktop` glue and the real webview.

## Evidence

Everything goes to `test-results/verify-kelta/` (gitignored, `down` keeps it): `runs/<time>-<steps>/` holds the screenshots, `calls.json`, `page-errors.json` (and `failure.png` on failure); `vite.log` is the server log. Proof standard: drive the real user path (click, type, press the shortcut), never call a store action to do it; show the action and the state after it; pair what is visible with the IPC call that carries it; open the screenshots and look at them; say what the mock could not prove.

## Cleanup

`verify down` stops the Vite process this skill started (by pid) and removes the pid file. Nothing else is started: browsers close at the end of each run. Never kill by process name.

## Features

Read `features/README.md`: one line per file names every screen, menu and dialog, so grep it for the word you have. Then read the file for the feature you touch. Run the tour (`steps/tour.mjs`, with `--settings '{"app.tracker_views":true}'`) to check that the whole map still holds.
