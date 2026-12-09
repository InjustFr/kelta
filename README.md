# Kelta

Start Claude Code sessions and workflow runs in any of your projects, then watch them in one list until each one
needs you or is done. nvim and a shell sit beside Claude, in one light desktop window.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/InjustFr/kelta)](https://github.com/InjustFr/kelta/releases)
![Platforms: macOS 13+, Linux](https://img.shields.io/badge/platforms-macOS%2013%2B%20%7C%20Linux-lightgrey.svg)

![Overview: every Claude session and workflow run across projects, grouped by state, with the detail of one that needs you](docs/images/readme/overview.webp)

| A Claude session with nvim | Workflows, a card per run | New: start Claude in any project |
|---|---|---|
| ![Claude Code and nvim side by side in the SHOP-142 worktree](docs/images/readme/work-item.webp) | ![The Workflows board: a column per phase, a card per run](docs/images/readme/workflows.webp) | ![New over the Overview: one task started, the next typed](docs/images/readme/capture.webp) |

## Why Kelta

- **One list for every Claude.** Overview groups every session and workflow run across your projects as Needs you,
  Your turn, Failed, Stalled, Working and Finished. Answer Claude's question from the list, without opening its terminal.
- **Start many things fast.** `Cmd+N` opens quick capture over whatever you are doing: pick a project, start Claude
  in its folder or in a new worktree, or file a ticket and hand it to a workflow. It stays open for the next one.
- **Many projects, one light window.** Every project and session stays live when you switch. Memory budget: under
  220 MB on macOS (250 MB on Linux) for 3 projects and 10 live sessions, 60 MB with the window closed.

## Features

Kelta 1.0 runs on macOS 13+ and on Ubuntu 24.04+ (Hyprland, Sway, GNOME). Desktop app built with Tauri v2,
Svelte 5 and Rust. The [user guide](docs/user/README.md) covers everything below.

**Claude sessions**

- **Overview** lists every Claude session in every project, started in Kelta or outside it, by state. Six states
  (needs you, your turn, working, stalled, failed, finished) come from Claude Code hooks:
  [status on every pane](docs/user/claude-code.md#status-on-every-pane).
- Answer a question or a permission prompt from Overview or from the strip above the pane, with number keys:
  [questions from Claude](docs/user/claude-code.md#questions-from-claude).
- The Info drawer (`Cmd+I`) shows the task list, files touched, workflow runs, worktree, model and spend.
- Sessions you start in another terminal show on Overview, and Kelta can run Claude in your own terminal or tmux:
  [sessions started outside Kelta](docs/user/claude-code.md#sessions-started-outside-kelta),
  [Claude in your own terminal](docs/user/claude-code.md#claude-in-your-own-terminal).
- Kelta's MCP tools work in any Claude session. Set Kelta up by asking Claude (**Set up with Claude**):
  [set up with Claude](docs/user/claude-code.md#set-up-with-claude).

**Workflows**

- A board of workflow runs: a column per phase, a card per run, stalled and failed runs on top, and a run detail
  with its phases, log and links: [workflow board](docs/user/claude-code.md#workflow-board).
- Hand a ticket to a workflow from quick capture; write your own orchestrator: [orchestrators](docs/user/orchestrators.md).

**Panes and tools**

- Split panes, open nvim or a shell beside Claude, drag a pane out into its own window.
- lazygit, lazydocker, k9s, `sl web` or an app like Fork, defined once in Global settings and opened in the tab
  you are on, from their key or the palette: [tools](docs/user/tools.md).

**Tickets and pull requests (optional)**

Behind Settings › General › Workspace › **Tickets and pull requests** (`app.tracker_views`), off by default.

- Jira, Redmine, GitHub Issues and Projects v2, GitLab, Gitea/Forgejo and Linear, several sources per project:
  [working with tickets](docs/user/tickets.md#sources).
- The **Queue** shows where your work waits, **Tickets** and **Pull requests** list what to pick from, and each
  work item gets its own tab: [the loop](docs/user/getting-started.md#the-loop).
- Start work from a ticket in the right project, with tags, grouping and bulk moves:
  [starting a session](docs/user/tickets.md#starting-a-session), [keys](docs/user/tickets.md#keys).
- Review requests and your own PRs (GitHub, GitLab, Bitbucket Cloud, Gitea/Forgejo) with CI and review state;
  approve, comment, request changes, or review locally in a worktree: [reviews](docs/user/reviews.md),
  [Bitbucket](docs/user/bitbucket.md), [Gitea](docs/user/gitea.md).

**Interface**

- English, French and German (`app.language`); a sidebar you can resize and hide (`Cmd+B`, `Ctrl+Shift+B`);
  panes you drag to rearrange: [getting started](docs/user/getting-started.md#the-sidebar).
- Light and dark. Themes recolour the terminal, with import from VS Code, iTerm2, Ghostty, Kitty, Alacritty or
  base16: [themes](docs/user/themes.md).

**Plugins**

- Tools, palette commands, screens, and actions on tickets, PRs and work items:
  [writing a plugin](docs/plugins-guide/README.md), [act on a ticket, a PR or a branch](docs/plugins-guide/acting-on-work.md).

## Install

Download a build from the [Releases page](https://github.com/InjustFr/kelta/releases). There are two channels:

- **Stable**: the numbered releases (1.0.0 and later). Take the latest one.
- **Nightly**: the rolling `nightly` prerelease, rebuilt every night from the newest `main` commit that passed CI,
  when `main` has moved. It has the newest changes and rough edges.

| Platform | Stable | Nightly |
|---|---|---|
| macOS 13+, Apple silicon (no Intel Macs) | `Kelta_*_aarch64.dmg` | same |
| Linux, any distro | `kelta_*_amd64.AppImage` / `kelta_*_aarch64.AppImage` | same |
| Debian, Ubuntu 24.04+ | `kelta_*_amd64.deb` / `kelta_*_arm64.deb` | same |

`SHA256SUMS` is attached to each release. The nightly's notes list the commit and the changes since the previous
build. If no build fits your machine, [build from source](#build-from-source).

Kelta updates itself, on the channel it was installed from: a stable install gets stable releases, a nightly
install gets nightlies, and neither moves to the other. To change channel, install the other build. The new
version installs in the background and a banner offers **Restart** (sessions kept by keltad keep running).
Settings > General > Updates shows the version and channel and has **Check now**; `app.updates = false` stops the
automatic checks. Two installs cannot update themselves: a `.deb` (apt owns the files, so install the new `.deb`
from the Releases page), and a macOS app that is not in `/Applications`.

**macOS.** Open the dmg and drag Kelta to Applications. The app is ad-hoc signed, not notarized, so macOS asks
you to confirm the first launch: right-click Kelta and choose **Open**. On macOS 15 and later, open Kelta once,
then go to System Settings > Privacy & Security and click **Open Anyway**. Or remove the quarantine flag:

```sh
xattr -dr com.apple.quarantine /Applications/Kelta.app
```

Closing the window keeps sessions running (background mode); `kelta-ctl toggle` brings it back.

**Linux.** `chmod +x kelta_*_aarch64.AppImage && ./kelta_*_aarch64.AppImage`, or
`sudo apt install ./kelta_*_arm64.deb`. On x86_64 take the `amd64` files. It needs `libwebkit2gtk-4.1` and GTK 3.

- Hyprland and Sway: no title bar (`window.decorations = "auto"`); bind `kelta-ctl toggle` to a key
  ([compositors](docs/user/compositors.md)).
- NVIDIA proprietary driver: Kelta turns off the DMABUF renderer and explicit sync; if the window stays blank,
  run `kelta --safe-graphics` ([graphics](docs/user/graphics.md)).
- GTK3 renders at integer scales, so fractional scaling can blur text.
- Notifications need a daemon (mako, dunst, swaync) and stored tokens a Secret Service provider
  ([keyring and notifications](docs/user/keyring-and-notifications.md)).

## Quick start

1. **Add a project**: **Add project** in the sidebar, or `kelta-ctl open ~/code/shop`.
2. **Add a ticket source**: an account in Settings > Accounts, then **Pick a board** in Tickets (or **Add source**
   in Settings > Sources). Or let Claude do steps 1 and 2: the welcome sheet and the palette have **Set up with
   Claude**.
3. **Start work on a ticket**: **Tickets** (`Cmd+Shift+B`), select one, press `s`.
4. **Review and ship**: when Claude stops, the item waits under Your move in the **Queue** (`Cmd+0`, or `Cmd+J`
   for the next thing that needs you); `Enter` reviews its changes, `p` opens the pull request.
5. **Review a PR**: **Pull requests** (`Cmd+Shift+R`), select one, **Approve** or **Review locally**.

The details are in [getting started](docs/user/getting-started.md).

## Build from source

Requirements: Rust 1.99, Node 22, pnpm 9, and on Linux `libwebkit2gtk-4.1-dev libgtk-3-dev
librsvg2-dev libayatana-appindicator3-dev libssl-dev libxdo-dev patchelf`.

```sh
pnpm install --frozen-lockfile
pnpm --filter @kelta/ui run build
cargo run -p kelta-desktop          # dev build (uses the Vite dev server: pnpm dev)
bash packaging/build.sh             # installers: deb + AppImage on Linux, dmg on macOS
```

## Contributing, security, license

- Bugs and feature requests: see
  [reporting bugs and requesting features](CONTRIBUTING.md#reporting-bugs-and-requesting-features).
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Before a pull request run `bash scripts/ci-local.sh`.
- CI time budget: each `ci` job ≤ 10 min with a warm cache, each `nightly`/`release` OS ≤ 25 min. The jobs time
  out at 15 min (ci rust), 10 min (ci ui) and 30 min (nightly, release), so a regression fails loudly.
- Security: report vulnerabilities as described in [SECURITY.md](SECURITY.md).
- License: [MIT](LICENSE).
