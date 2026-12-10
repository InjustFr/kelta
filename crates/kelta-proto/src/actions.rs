//! ActionId catalog with platform default chords (SPEC §4). Exported to `ui/src/lib/gen/actions.ts`.
//!
//! Chord syntax: lowercase modifiers `ctrl`, `shift`, `alt`/`opt`, `cmd`, `mod` joined with `+`, then a
//! key named after `KeyboardEvent.code` semantics (`k`, `1`, `]`, `enter`, `left`, `pagedown`, `,`).

use std::collections::BTreeMap;

use serde::Serialize;

/// Action id: a built-in id from [`ACTIONS`] or `plugin.command.<command-id>`.
pub type ActionId = String;

/// Where an action may be triggered.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionContext {
    /// Anywhere, including terminals.
    Global,
    /// Anywhere but a text field: ticket views and terminals (`work.start`, #441).
    NoTextField,
    /// Anywhere but a terminal: a focused terminal keeps the chord (`session.stop`'s ⌘., #654).
    NoTerminal,
    /// Editor pane.
    Editor,
    /// Terminal pane.
    Terminal,
    /// Inside a page (Home, Workflows, a work page: `[data-page]`), outside its text fields, menus and dialogs: plain keys (#661).
    Page,
    /// Not bound in-app (compositor / `kelta-ctl`).
    External,
}

/// One catalog entry.
#[derive(Debug, Clone, Serialize)]
pub struct ActionMeta {
    pub id: &'static str,
    pub label: &'static str,
    pub mac: &'static [&'static str],
    /// Linux chords when the rule of [`ActionMeta::linux`] does not apply (Cmd+Ctrl chords); `None` derives them.
    #[serde(skip)]
    pub linux_override: Option<&'static [&'static str]>,
    /// Key after the app-prefix.
    pub prefix: Option<&'static str>,
    pub context: ActionContext,
}

macro_rules! a {
    // The `linux [..]` arm comes first: `$p:expr` would parse `linux[..]` as an index and fail hard on a second chord.
    ($id:literal, $label:literal, [$($m:literal),*], linux [$($l:literal),*], $p:expr, $ctx:ident) => {
        ActionMeta {
            id: $id,
            label: $label,
            mac: &[$($m),*],
            linux_override: Some(&[$($l),*]),
            prefix: $p,
            context: ActionContext::$ctx,
        }
    };
    ($id:literal, $label:literal, [$($m:literal),*], $p:expr, $ctx:ident) => {
        ActionMeta {
            id: $id,
            label: $label,
            mac: &[$($m),*],
            linux_override: None,
            prefix: $p,
            context: ActionContext::$ctx,
        }
    };
}

impl ActionMeta {
    /// Linux default chords (`keys.linux_modifier = "ctrl_shift"`, #541): Cmd → Ctrl+Shift, so no default is a plain
    /// Ctrl chord a terminal needs. Cmd+Shift+X takes Ctrl+Alt+Shift+X when an action has Cmd+X (#525), Cmd+Alt+X always.
    /// With `"super"` the UI uses `mac` as is.
    pub fn linux(&self) -> Vec<String> {
        if let Some(chords) = self.linux_override {
            return chords.iter().map(|c| (*c).to_owned()).collect();
        }
        self.mac
            .iter()
            .map(|mac| {
                let (alt, key) = match (mac.strip_prefix("cmd+alt+"), mac.strip_prefix("cmd+shift+")) {
                    (Some(key), _) => (true, key),
                    (None, Some(key)) => {
                        (ACTIONS.iter().any(|a| a.mac.contains(&format!("cmd+{key}").as_str())), key)
                    }
                    _ => (false, mac.strip_prefix("cmd+").unwrap_or(mac)),
                };
                format!("ctrl+{}shift+{key}", if alt { "alt+" } else { "" })
            })
            .collect()
    }
}

/// Built-in actions. Plugin commands use ids `plugin.command.<command-id>`.
pub const ACTIONS: &[ActionMeta] = &[
    a!("palette.open", "Find work", ["cmd+k"], Some(":"), Global),
    a!("project.switcher", "Switch project", ["cmd+p"], Some("p"), Global),
    // The switcher filtered to closed projects (#363).
    a!("project.open", "Open project…", [], None, Global),
    a!("project.new", "Add project", [], None, Global),
    // shortcut: `project.goto.N` selects sidebar tab N (any project); the id is misnamed but keeps
    // `[keys.bindings]` overrides valid. Rename it with an alias in `lib/keys/manager.ts` if that matters.
    a!("project.goto.1", "Terminal 1", ["cmd+1"], Some("1"), Global),
    a!("project.goto.2", "Terminal 2", ["cmd+2"], Some("2"), Global),
    a!("project.goto.3", "Terminal 3", ["cmd+3"], Some("3"), Global),
    a!("project.goto.4", "Terminal 4", ["cmd+4"], Some("4"), Global),
    a!("project.goto.5", "Terminal 5", ["cmd+5"], Some("5"), Global),
    a!("project.goto.6", "Terminal 6", ["cmd+6"], Some("6"), Global),
    a!("project.goto.7", "Terminal 7", ["cmd+7"], Some("7"), Global),
    a!("project.goto.8", "Terminal 8", ["cmd+8"], Some("8"), Global),
    a!("project.goto.9", "Terminal 9", ["cmd+9"], Some("9"), Global),
    // Tool N of the rail's Tools section.
    a!("tool.goto.1", "Open tool 1", ["cmd+alt+1"], None, Global),
    a!("tool.goto.2", "Open tool 2", ["cmd+alt+2"], None, Global),
    a!("tool.goto.3", "Open tool 3", ["cmd+alt+3"], None, Global),
    a!("tool.goto.4", "Open tool 4", ["cmd+alt+4"], None, Global),
    a!("tool.goto.5", "Open tool 5", ["cmd+alt+5"], None, Global),
    a!("tool.goto.6", "Open tool 6", ["cmd+alt+6"], None, Global),
    a!("tool.goto.7", "Open tool 7", ["cmd+alt+7"], None, Global),
    a!("tool.goto.8", "Open tool 8", ["cmd+alt+8"], None, Global),
    a!("tool.goto.9", "Open tool 9", ["cmd+alt+9"], None, Global),
    a!("overview.open", "Home", ["cmd+0"], Some("0"), Global),
    // Only with app.tracker_views on (settings.hides); Linux derives ctrl+alt+shift+0 beside overview.open's cmd+0.
    a!("inbox.open", "Open Queue", ["cmd+shift+0"], None, Global),
    // `cmd+ctrl` has no Linux twin: `ctrl+<arrow>` is word motion in shells and editors.
    a!("project.next", "Next project", ["cmd+ctrl+]"], linux["ctrl+shift+pagedown"], Some(")"), Global),
    a!("project.prev", "Previous project", ["cmd+ctrl+["], linux["ctrl+shift+pageup"], Some("("), Global),
    a!("tab.next", "Next tab", ["cmd+shift+]"], Some("n"), Global),
    a!("tab.prev", "Previous tab", ["cmd+shift+["], Some("N"), Global),
    a!("session.new", "New session", ["cmd+t"], Some("c"), Global),
    a!("session.rename", "Rename session", [], None, Global),
    a!("session.restart", "Restart session", [], None, Global),
    a!("session.make_work", "Make this a work item", [], None, Global),
    // #654: not in a terminal, where ⌘. reaches the program; Linux derives ctrl+shift+.
    a!("session.stop", "Stop session", ["cmd+."], Some("q"), NoTerminal),
    a!("pane.split_right", "Split right", ["cmd+d"], Some("%"), Global),
    a!("pane.split_down", "Split down", ["cmd+shift+d"], Some("\""), Global),
    a!("pane.focus_left", "Focus pane left", ["cmd+alt+left"], Some("h"), Global),
    a!("pane.focus_down", "Focus pane down", ["cmd+alt+down"], Some("j"), Global),
    a!("pane.focus_up", "Focus pane up", ["cmd+alt+up"], Some("k"), Global),
    a!("pane.focus_right", "Focus pane right", ["cmd+alt+right"], Some("l"), Global),
    a!("pane.zoom", "Zoom pane", ["cmd+shift+enter"], Some("z"), Global),
    a!("pane.close", "Close pane", ["cmd+w"], Some("x"), Global),
    a!("pane.detach", "Move pane to new window", [], None, Global),
    // Mod+J / Mod+Shift+J belong to the jump queue (ticket #136).
    a!("tickets.open", "Open tickets", ["cmd+shift+b"], Some("t"), Global),
    a!("tickets.board", "Open project board", [], None, Global),
    a!("tickets.groom", "Groom tickets", [], None, Global),
    a!("reviews.open", "Open pull requests", ["cmd+shift+r"], Some("r"), Global),
    // Refreshes the Queue, Tickets or Pull requests list or detail in focus (#763); its cmd+r sends reviews.open to ctrl+alt+shift+r on Linux.
    a!("tickets.refresh", "Refresh", ["cmd+r"], None, Global),
    a!("scope.clear", "Show all projects", [], None, Global),
    a!("workflows.open", "Open Workflows", ["cmd+e"], Some("W"), Global),
    // The active project's Tickets beside Reviews For me over Reviews Mine, in one tab (#374).
    a!("tickets.overview", "Open tickets and pull requests side by side", [], None, Global),
    a!("attention.next", "Next waiting", ["cmd+j"], Some("u"), Global),
    a!("attention.prev", "Previous waiting", ["cmd+shift+j"], Some("U"), Global),
    a!("nav.back", "Go back", ["cmd+ctrl+left"], linux["ctrl+alt+shift+["], Some("-"), Global),
    a!("nav.forward", "Go forward", ["cmd+ctrl+right"], linux["ctrl+alt+shift+]"], Some("="), Global),
    // The one key map of Home and work pages (#661, DECISIONS Keys). Plain keys: the same on every platform.
    a!("lane.reply", "Write to Claude", ["r"], linux["r"], None, Page),
    a!("lane.diff", "Diff", ["d"], linux["d"], None, Page),
    a!("lane.approve", "Approve and merge", ["a"], linux["a"], None, Page),
    a!("lane.drop", "Drop", ["cmd+backspace"], None, Page),
    a!("page.undo", "Undo", ["u"], linux["u"], None, Page),
    a!("page.new", "New work", ["n"], linux["n"], None, Page),
    a!("page.leave", "Back", ["escape"], linux["escape"], None, Page),
    a!("decision.next", "Next decision", ["space"], linux["space"], None, Page),
    a!("lane.next", "Move down", ["j", "down"], linux["j", "down"], None, Page),
    a!("lane.prev", "Move up", ["k", "up"], linux["k", "up"], None, Page),
    a!("lane.open", "Open", ["enter"], linux["enter"], None, Page),
    a!("page.terminal", "Open terminal", ["t"], linux["t"], None, Page),
    a!("page.ship", "Ship", ["p"], linux["p"], None, Page),
    a!("page.pause", "Pause Claude", ["shift+p"], linux["shift+p"], None, Page),
    a!("diff.next_file", "Next file", ["]"], linux["]"], None, Page),
    a!("diff.prev_file", "Previous file", ["["], linux["["], None, Page),
    a!("diff.next_hunk", "Next hunk", ["."], linux["."], None, Page),
    a!("diff.prev_hunk", "Previous hunk", [","], linux[","], None, Page),
    a!("diff.comment", "Comment on line", ["c"], linux["c"], None, Page),
    a!("diff.viewed", "Mark viewed", ["v"], linux["v"], None, Page),
    a!("decision.choose.1", "Choose 1", ["1"], linux["1"], None, Page),
    a!("decision.choose.2", "Choose 2", ["2"], linux["2"], None, Page),
    a!("decision.choose.3", "Choose 3", ["3"], linux["3"], None, Page),
    a!("decision.choose.4", "Choose 4", ["4"], linux["4"], None, Page),
    a!("decision.choose.5", "Choose 5", ["5"], linux["5"], None, Page),
    a!("decision.choose.6", "Choose 6", ["6"], linux["6"], None, Page),
    a!("decision.choose.7", "Choose 7", ["7"], linux["7"], None, Page),
    a!("decision.choose.8", "Choose 8", ["8"], linux["8"], None, Page),
    a!("decision.choose.9", "Choose 9", ["9"], linux["9"], None, Page),
    a!("compare.prev", "Previous attempt", ["left"], linux["left"], None, Page),
    a!("compare.next", "Next attempt", ["right"], linux["right"], None, Page),
    a!("compare.keep", "Keep the selected attempt", [], None, Page),
    a!("work.start", "Start or continue work", ["cmd+enter"], Some("s"), NoTextField),
    a!("toast.run_last", "Run last toast action", ["cmd+shift+o"], Some("o"), Global),
    // Quick capture (DIRECTION §5.4, #578); Linux derives ctrl+shift+n.
    a!("capture.open", "New work", ["cmd+n"], Some("w"), Global),
    a!("editor.send_selection", "Send selection to Claude", ["cmd+shift+l"], Some("@"), Editor),
    a!("editor.quickfix_claude", "Quickfix: files Claude touched", [], None, Global),
    // Linux: ctrl+shift+f, the GNOME Terminal / Konsole / Ghostty search chord (#525).
    a!("terminal.search", "Search terminal", ["cmd+f"], Some("/"), Terminal),
    // ctrl+c / ctrl+v stay SIGINT / literal-next on Linux.
    a!("page.focus", "Leave the terminal", ["cmd+escape"], None, Terminal),
    a!("terminal.copy", "Copy", ["cmd+c"], Some("["), Terminal),
    a!("terminal.paste", "Paste", ["cmd+v"], Some("]"), Terminal),
    a!("settings.open", "Open settings", ["cmd+,"], Some(","), Global),
    a!("rail.toggle", "Toggle sidebar", ["cmd+b"], Some("b"), Global),
    a!("app.restart", "Restart Kelta", [], None, Global),
    a!("claude.setup", "Set up with Claude", [], None, Global),
    // Work menu and its entries for the focused tab's work item (FLOW §2.5, §3.5).
    a!("work.menu", "Work menu", [], Some("."), Global),
    a!("work.next", "Work: Next action", [], Some("Enter"), Global),
    a!("info.toggle", "Info", ["cmd+i"], Some("i"), Global),
    a!("work.review_delta", "Work: Review changes since last look", [], Some("v"), Global),
    a!("work.review_diff", "Work: Review diff", [], None, Global),
    a!("work.ship", "Work: Ship / Push", [], None, Global),
    a!("work.mark_reviewed", "Work: Mark reviewed", [], None, Global),
    a!("work.edit_note", "Work: Edit next: note", [], None, Global),
    a!("work.fix", "Work: Fix with Claude", [], None, Global),
    a!("work.rebase", "Work: Rebase", [], None, Global),
    a!("work.rebase_continue", "Work: Continue rebase", [], None, Global),
    a!("work.rebase_abort", "Work: Abort rebase", [], None, Global),
    a!("work.conflicts", "Work: Open conflicts in nvim", [], None, Global),
    a!("work.skip_step", "Work: Skip step", [], None, Global),
    a!("work.go_claude", "Work: Go to Claude", [], Some("g"), Global),
    a!("work.start_claude", "Work: Start Claude", [], None, Global),
    a!("work.link", "Work: Link to ticket", [], None, Global),
    a!("work.create_ticket", "Work: Create ticket", [], None, Global),
    a!("work.open_ticket", "Work: Open ticket", [], None, Global),
    a!("work.open_pr", "Work: Open PR", [], None, Global),
    a!("work.finish", "Finish worktree", [], None, Global),
    a!("work.park", "Work: Park", [], None, Global),
    a!("work.force_push", "Work: Force push…", [], None, Global),
    a!("work.rebase_ask_claude", "Work: Ask Claude to resolve conflicts", [], None, Global),
    a!("work.rerequest_review", "Work: Re-request review", [], None, Global),
    a!("work.resolve_threads", "Work: Resolve sent threads", [], None, Global),
    a!("work.finish_merged", "Finish all merged", [], None, Global),
    a!("window.toggle", "Toggle window (kelta-ctl toggle)", [], None, External),
];

/// Prefix for actions generated from plugin/config commands.
pub const PLUGIN_COMMAND_PREFIX: &str = "plugin.command.";

/// Chords terminals use on Linux (SPEC §4 principles); used by `findConflicts`. `ctrl+<letter>` and
/// `alt+<any>` are reserved as classes (see `RESERVED_CLASSES`). Kelta binds no plain `ctrl+<letter>` by
/// default; one a user binds is left to a focused terminal (`keys.linux_terminal`).
pub const RESERVED_CHORDS: &[&str] = &["shift+tab", "ctrl+space", "ctrl+\\"];

/// Reserved chord classes: `ctrl+<letter>`, `alt+*`, `meta+*`, `ctrl+alt+*` (without Shift), `super+*`.
pub const RESERVED_CLASSES: &[&str] = &["ctrl+<letter>", "alt+*", "meta+*", "ctrl+alt+*", "super+*"];

pub fn find(id: &str) -> Option<&'static ActionMeta> {
    ACTIONS.iter().find(|a| a.id == id)
}

/// Default `keys.prefix_bindings` (platform independent).
pub fn default_prefix_bindings() -> BTreeMap<String, String> {
    ACTIONS.iter().filter_map(|a| a.prefix.map(|p| (a.id.to_owned(), p.to_owned()))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_unique_and_prefixes_unique() {
        let mut ids: Vec<_> = ACTIONS.iter().map(|a| a.id).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), ACTIONS.len());
        let mut prefixes: Vec<_> = ACTIONS.iter().filter_map(|a| a.prefix).collect();
        let n = prefixes.len();
        prefixes.sort_unstable();
        prefixes.dedup();
        assert_eq!(prefixes.len(), n);
        assert!(find("palette.open").is_some());
    }

    #[test]
    fn linux_follows_mac_with_ctrl_shift() {
        let linux = |id| find(id).unwrap().linux();
        for (id, want) in [
            ("pane.split_right", "ctrl+shift+d"),
            ("pane.split_down", "ctrl+alt+shift+d"),
            ("attention.next", "ctrl+shift+j"),
            ("attention.prev", "ctrl+alt+shift+j"),
            ("rail.toggle", "ctrl+shift+b"),
            ("tickets.open", "ctrl+alt+shift+b"),
            ("reviews.open", "ctrl+alt+shift+r"),
            ("tickets.refresh", "ctrl+shift+r"),
            ("work.start", "ctrl+shift+enter"),
            ("pane.zoom", "ctrl+alt+shift+enter"),
            ("project.goto.1", "ctrl+shift+1"),
            ("inbox.open", "ctrl+alt+shift+0"),
            ("overview.open", "ctrl+shift+0"),
            ("workflows.open", "ctrl+shift+e"),
            ("tool.goto.1", "ctrl+alt+shift+1"),
            ("pane.focus_left", "ctrl+alt+shift+left"),
            ("settings.open", "ctrl+shift+,"),
            ("session.stop", "ctrl+shift+."),
            ("palette.open", "ctrl+shift+k"),
            ("project.next", "ctrl+shift+pagedown"),
            ("nav.back", "ctrl+alt+shift+["),
            ("nav.forward", "ctrl+alt+shift+]"),
            ("terminal.copy", "ctrl+shift+c"),
            ("terminal.paste", "ctrl+shift+v"),
            ("terminal.search", "ctrl+shift+f"),
            ("page.focus", "ctrl+shift+escape"),
            ("capture.open", "ctrl+shift+n"),
            ("lane.drop", "ctrl+shift+backspace"),
        ] {
            assert_eq!(linux(id), [want], "{id}");
        }
        assert_eq!(find("terminal.search").unwrap().mac, ["cmd+f"]);
        assert_eq!(find("capture.open").unwrap().mac, ["cmd+n"]);
        assert!(find("work.new").is_none());
        // Every Mac chord has a Linux one holding Ctrl+Shift and no chord repeats a modifier.
        for a in ACTIONS {
            if a.context == ActionContext::Page && a.linux_override.is_some() {
                assert_eq!(a.linux(), a.mac, "{}", a.id);
                continue;
            }
            let chords = a.linux();
            assert_eq!(chords.is_empty(), a.mac.is_empty(), "{}", a.id);
            for c in chords {
                let mods: Vec<_> = c.split('+').collect();
                let mut uniq = mods.clone();
                uniq.sort_unstable();
                uniq.dedup();
                assert_eq!(uniq.len(), mods.len(), "{}: {c}", a.id);
                assert!(!c.contains("cmd"), "{}: {c}", a.id);
                assert!(mods.contains(&"ctrl") && mods.contains(&"shift"), "{}: {c}", a.id);
            }
        }
    }

    #[test]
    fn page_keys_are_one_map_on_every_platform() {
        let mut keys: Vec<(String, Vec<&str>)> = vec![
            ("lane.reply".into(), vec!["r"]),
            ("lane.diff".into(), vec!["d"]),
            ("lane.approve".into(), vec!["a"]),
            ("page.undo".into(), vec!["u"]),
            ("page.new".into(), vec!["n"]),
            ("page.leave".into(), vec!["escape"]),
            ("decision.next".into(), vec!["space"]),
            ("lane.next".into(), vec!["j", "down"]),
            ("lane.prev".into(), vec!["k", "up"]),
            ("lane.open".into(), vec!["enter"]),
            ("page.terminal".into(), vec!["t"]),
            ("page.ship".into(), vec!["p"]),
            ("page.pause".into(), vec!["shift+p"]),
            ("diff.next_file".into(), vec!["]"]),
            ("diff.prev_file".into(), vec!["["]),
            ("diff.next_hunk".into(), vec!["."]),
            ("diff.prev_hunk".into(), vec![","]),
            ("diff.comment".into(), vec!["c"]),
            ("diff.viewed".into(), vec!["v"]),
            ("compare.prev".into(), vec!["left"]),
            ("compare.next".into(), vec!["right"]),
        ];
        for n in ["1", "2", "3", "4", "5", "6", "7", "8", "9"] {
            keys.push((format!("decision.choose.{n}"), vec![n]));
        }
        for (id, mac) in keys {
            let a = find(&id).unwrap();
            assert_eq!(a.mac, mac.as_slice(), "{id}");
            assert_eq!(a.linux(), mac, "{id}");
            assert_eq!(a.context, ActionContext::Page, "{id}");
        }
        assert_eq!(find("lane.drop").unwrap().mac, ["cmd+backspace"]);
        assert!(find("work.menu").unwrap().mac.is_empty());
        assert!(find("compare.keep").unwrap().mac.is_empty());
        assert_eq!(find("work.ship").unwrap().prefix, None);
        assert_eq!(find("palette.open").unwrap().label, "Find work");
        assert_eq!(find("overview.open").unwrap().label, "Home");
        assert_eq!(find("project.goto.1").unwrap().label, "Terminal 1");
    }

    /// One action per chord on macOS, Linux `super` (the Mac set as is) and Linux `ctrl_shift` (#585). Global
    /// actions fire in terminals and editors too, so a chord is unique across the catalog, whatever its context.
    #[test]
    fn no_chord_conflicts_on_any_platform() {
        fn norm(chord: &str) -> String {
            let mut parts: Vec<_> = chord.split('+').collect();
            let key = parts.pop().unwrap();
            parts.sort_unstable();
            parts.push(key);
            parts.join("+")
        }
        type Chords = fn(&ActionMeta) -> Vec<String>;
        let mac: Chords = |a| a.mac.iter().map(|c| (*c).to_owned()).collect();
        let modes: [(&str, Chords); 2] =
            [("macos and linux super", mac), ("linux ctrl_shift", ActionMeta::linux)];
        for (mode, chords) in modes {
            let mut seen = BTreeMap::new();
            for a in ACTIONS {
                for c in chords(a) {
                    if let Some(other) = seen.insert(norm(&c), a.id) {
                        panic!("{mode}: {c} bound to {other} and {}", a.id);
                    }
                }
            }
        }
    }
}
