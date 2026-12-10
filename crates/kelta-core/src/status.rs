//! Pure session status / attention decisions (ARCHITECTURE §7.5, §7.6).
//!
//! Hooks deliver a [`StatusChange`] (from `kelta_server::hooks::map`); the hooks-inactive fallback
//! derives changes from terminal output (heuristic). Both are folded into the session state by the
//! functions below, which are table-tested.

use std::path::Path;
use std::time::{Duration, Instant};

use kelta_proto::hooks::{HookPayload, names};
use kelta_proto::model::{
    Attention, ClaudeTask, ClaudeTaskState, ClaudeTestRun, ClaudeTestState, SessionStatus, StatusChange,
};
use serde_json::Value;

/// Notification candidates; whether they fire is decided by [`crate::notifier`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotifyKind {
    ClaudeNeedsInput,
    ClaudeDone,
    BellBackground,
    ReviewRequested,
    CiFailedMine,
    PrApproved,
    PrChangesRequested,
    /// OSC 9/777 desktop-notification request from a program.
    Program,
}

/// The parts of a session the decisions depend on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SessState {
    pub status: SessionStatus,
    pub attention: Attention,
    pub seen: bool,
    /// Pane on screen (active project, active tab, window visible).
    pub visible: bool,
}

/// Result of folding one change into a session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Decision {
    pub status: SessionStatus,
    pub attention: Attention,
    pub seen: bool,
    /// `Some(true)` on SessionStart.
    pub hooks_active: Option<bool>,
    pub notify: Option<NotifyKind>,
}

impl Decision {
    fn keep(prev: &SessState) -> Self {
        Self {
            status: prev.status,
            attention: prev.attention,
            seen: prev.seen,
            hooks_active: None,
            notify: None,
        }
    }
}

/// A Claude spawned with a prompt works on it from the start (#653), not Idle until UserPromptSubmit.
pub fn started_working(prev: &SessState) -> Decision {
    Decision { status: SessionStatus::Working, ..Decision::keep(prev) }
}

/// Attention for a state the user may not have looked at: none while visible.
fn unless_visible(prev: &SessState, a: Attention) -> (Attention, bool) {
    if prev.visible { (Attention::None, true) } else { (a, false) }
}

/// Fold a hook [`StatusChange`] (ARCHITECTURE §7.6 table).
pub fn apply_hook(prev: &SessState, change: &StatusChange) -> Decision {
    let mut d = Decision::keep(prev);
    // A tool ran after a permission prompt: the user answered, Claude is working again (#278).
    // shortcut: any tool counts, so a parallel tool or subagent can clear another tool's pending
    // prompt; the next Stop or prompt corrects it, match the tool name if that ever bites.
    // A main-thread tool after Stop or idle: Claude resumed without a prompt (a background task
    // finished, a Stop hook blocked).
    let tool_ran = match prev.status {
        SessionStatus::NeedsInput => change.raw_event.split(':').next() == Some(names::POST_TOOL_USE),
        SessionStatus::Done | SessionStatus::WaitingUser => change.raw_event == names::POST_TOOL_USE,
        _ => false,
    };
    let status = if tool_ran && change.status == SessionStatus::Unknown {
        SessionStatus::Working
    } else {
        change.status
    };
    match status {
        // PostToolUse & co: status unchanged.
        SessionStatus::Unknown => {}
        SessionStatus::Starting | SessionStatus::Running => {
            // SessionStart: a Claude already Working (given a prompt at spawn #653, or compacting mid-turn) stays Working.
            if prev.status != SessionStatus::Working {
                d.status = SessionStatus::Running;
            }
            d.hooks_active = Some(true);
        }
        SessionStatus::Working => {
            d.status = SessionStatus::Working;
            let (a, seen) = unless_visible(prev, Attention::Activity);
            d.attention = a;
            d.seen = seen;
        }
        SessionStatus::NeedsInput => {
            d.status = SessionStatus::NeedsInput;
            d.attention = Attention::NeedsInput;
            d.seen = prev.visible;
            d.notify = Some(NotifyKind::ClaudeNeedsInput);
        }
        SessionStatus::WaitingUser => {
            d.status = SessionStatus::WaitingUser;
            if !prev.seen && !prev.visible {
                d.attention = Attention::NeedsInput;
                d.notify = Some(NotifyKind::ClaudeNeedsInput);
            } else if prev.attention == Attention::NeedsInput && prev.status != SessionStatus::NeedsInput {
                d.attention = Attention::None;
            }
        }
        SessionStatus::Done => {
            d.status = SessionStatus::Done;
            let (a, seen) = unless_visible(prev, Attention::Done);
            d.attention = a;
            d.seen = seen;
            d.notify = Some(NotifyKind::ClaudeDone);
        }
        SessionStatus::Error => {
            d.status = SessionStatus::Error;
            d.attention = Attention::Error;
            d.seen = prev.visible;
        }
        SessionStatus::Exited => {
            d.status = SessionStatus::Exited;
            if prev.attention == Attention::NeedsInput {
                d.attention = Attention::None;
            }
        }
    }
    d
}

/// Inputs of the hooks-inactive heuristic (ARCHITECTURE §7.6, last paragraph).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Heuristic {
    /// Terminal output.
    Output,
    /// BEL / OSC 9 / OSC 777.
    Alert,
    /// 3 s without output after output.
    Quiet,
    /// User input written to the pane (applied with hooks active too).
    Input,
    /// Esc / Ctrl+C written to the pane: Claude stops without a Stop hook (applied with hooks active too).
    Interrupt,
}

pub fn apply_heuristic(prev: &SessState, ev: Heuristic) -> Decision {
    let change = |status| StatusChange {
        status,
        preview: None,
        file_edited: None,
        raw_event: "heuristic".into(),
        session_uuid: None,
    };
    match ev {
        Heuristic::Output => {
            if prev.status == SessionStatus::Working {
                Decision::keep(prev)
            } else {
                apply_hook(prev, &change(SessionStatus::Working))
            }
        }
        Heuristic::Alert => apply_hook(prev, &change(SessionStatus::NeedsInput)),
        Heuristic::Quiet => {
            if prev.status == SessionStatus::Working {
                apply_hook(prev, &change(SessionStatus::Done))
            } else {
                Decision::keep(prev)
            }
        }
        // The keystroke answering a permission prompt / elicitation: the user saw it (#278). Only
        // NeedsInput: an idle_prompt (WaitingUser) waits for UserPromptSubmit.
        Heuristic::Input => {
            let mut d = Decision::keep(prev);
            if prev.status == SessionStatus::NeedsInput {
                d.status = SessionStatus::Working;
                d.attention = Attention::None;
                d.seen = true;
            }
            d
        }
        // Rejecting a prompt or interrupting a turn: Claude waits for the next prompt.
        Heuristic::Interrupt => {
            let mut d = Decision::keep(prev);
            if matches!(prev.status, SessionStatus::Working | SessionStatus::NeedsInput) {
                d.status = SessionStatus::WaitingUser;
                d.attention = Attention::None;
                d.seen = true;
            }
            d
        }
    }
}

/// MCP `ask` (#356): it needs the user like a permission prompt, but the status stays the hooks' (the
/// buttons wait while that status is a real prompt).
pub fn asked(prev: &SessState) -> Decision {
    Decision {
        attention: Attention::NeedsInput,
        seen: prev.visible,
        notify: Some(NotifyKind::ClaudeNeedsInput),
        ..Decision::keep(prev)
    }
}

/// Output on a session not driven by hooks or heuristics (shells, editors, tools, hooked Claude).
pub fn apply_activity(prev: &SessState, kind_is_hooked_claude: bool) -> Decision {
    let mut d = Decision::keep(prev);
    if prev.status == SessionStatus::Starting {
        d.status = SessionStatus::Running;
    }
    if !kind_is_hooked_claude && !prev.visible && prev.attention < Attention::Activity {
        d.attention = Attention::Activity;
        d.seen = false;
    }
    d
}

/// BEL on a plain session (`terminal.bell = attention`).
pub fn apply_bell(prev: &SessState) -> Decision {
    let mut d = Decision::keep(prev);
    if !prev.visible {
        d.attention = d.attention.max(Attention::Activity);
        d.seen = false;
        d.notify = Some(NotifyKind::BellBackground);
    }
    d
}

/// `session_mark_seen`: clears everything but a pending needs-input.
pub fn mark_seen(prev: &SessState) -> Decision {
    let mut d = Decision::keep(prev);
    d.seen = true;
    if !(prev.attention == Attention::NeedsInput && prev.status == SessionStatus::NeedsInput) {
        d.attention = Attention::None;
    }
    d
}

/// Maximum preview length (chars).
pub const PREVIEW_MAX: usize = 200;

pub fn truncate_preview(s: &str) -> String {
    let t = s.trim();
    if t.chars().count() <= PREVIEW_MAX { t.to_owned() } else { t.chars().take(PREVIEW_MAX).collect() }
}

/// Fold a hook into Claude's task list (#406); true when it changed. `TodoWrite` replaces the list,
/// `TaskCreate` appends, `TaskUpdate` changes one task, `SessionStart` `clear` empties it. Unknown
/// tools and shapes leave it as is.
pub fn apply_tasks(tasks: &mut Vec<ClaudeTask>, p: &HookPayload) -> bool {
    let before = tasks.clone();
    let input = p.tool_input.as_ref();
    let field =
        |v: Option<&Value>, k: &str| v.and_then(|v| v.get(k)).and_then(Value::as_str).map(str::to_owned);
    let event = p.hook_event_name.as_str();
    if event == names::SESSION_START && p.source.as_deref() == Some("clear") {
        tasks.clear();
    }
    if event != names::POST_TOOL_USE {
        return *tasks != before;
    }
    match p.tool_name.as_deref() {
        Some("TodoWrite") => {
            let todos = input.and_then(|i| i.get("todos")).and_then(Value::as_array);
            let parsed = todos.and_then(|todos| {
                todos
                    .iter()
                    .map(|t| {
                        let state = task_state(&field(Some(t), "status")?)?;
                        Some(ClaudeTask { id: None, title: field(Some(t), "content")?, state })
                    })
                    .collect::<Option<Vec<_>>>()
            });
            if let Some(list) = parsed {
                *tasks = list;
            }
        }
        Some("TaskCreate") => {
            if let Some(title) = field(input, "subject") {
                // Claude numbers its tasks from 1; the response carries the id `TaskUpdate` names.
                let id = field(p.extra.get("tool_response").and_then(|r| r.get("task")), "id")
                    .unwrap_or_else(|| (tasks.len() + 1).to_string());
                tasks.push(ClaudeTask { id: Some(id), title, state: ClaudeTaskState::Pending });
            }
        }
        Some("TaskUpdate") => {
            let id = field(input, "taskId");
            if let Some(i) = tasks.iter().position(|t| id.is_some() && t.id == id) {
                match field(input, "status").as_deref() {
                    Some("deleted") => {
                        tasks.remove(i);
                    }
                    status => {
                        if let Some(st) = status.and_then(task_state) {
                            tasks[i].state = st;
                        }
                        if let Some(title) = field(input, "subject") {
                            tasks[i].title = title;
                        }
                    }
                }
            }
        }
        _ => {}
    }
    *tasks != before
}

pub const TESTS_MAX: usize = 10;
pub const FIRST_PROMPT_MAX: usize = 2000;

const RUNNERS: &[&str] = &[
    "pytest", "py.test", "tox", "nox", "vitest", "jest", "mocha", "ava", "phpunit", "pest", "rspec", "ctest",
    "bats",
];
const CHECK_WORDS: &[&str] =
    &["test", "tests", "check", "checks", "qa", "gate", "ci", "lint", "verify", "e2e", "spec", "typecheck"];

fn is_assignment(token: &str) -> bool {
    token.split_once('=').is_some_and(|(name, _)| {
        name.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    })
}

fn is_check_name(name: &str) -> bool {
    name.split([':', '-', '_', '.']).any(|w| CHECK_WORDS.contains(&w))
}

fn segment_is_test(segment: &str) -> bool {
    let mut t: Vec<&str> = segment.split_whitespace().collect();
    loop {
        let skip = match t.as_slice() {
            [a, ..] if is_assignment(a) => 1,
            ["rtk" | "time" | "npx" | "pnpx" | "bunx" | "nice", ..] => 1,
            ["timeout", _, ..] => 2,
            ["uv" | "poetry" | "pipenv", "run", ..] | ["bundle", "exec", ..] => 2,
            ["pnpm" | "yarn" | "npm", "exec", ..] => 2,
            _ => break,
        };
        t.drain(..skip);
    }
    let Some(program) = t.first().map(|p| p.rsplit('/').next().unwrap_or(p)) else { return false };
    let rest = &t[1..];
    let sub = rest.first().copied();
    match program {
        "cargo" => matches!(sub, Some("test" | "nextest" | "clippy" | "check")),
        "go" => matches!(sub, Some("test" | "vet")),
        "python" | "python3" => sub == Some("-m") && matches!(rest.get(1), Some(&("pytest" | "unittest"))),
        "playwright" | "mix" | "dotnet" | "swift" | "deno" => sub == Some("test"),
        "rake" => matches!(sub, Some("test" | "spec")),
        "mvn" => matches!(sub, Some("test" | "verify")),
        "gradle" | "gradlew" => rest.iter().any(|a| matches!(*a, "test" | "check")),
        "xcodebuild" => rest.contains(&"test"),
        "make" | "just" | "task" => {
            rest.iter().find(|a| !a.starts_with('-')).is_some_and(|a| is_check_name(a))
        }
        "npm" | "pnpm" | "yarn" | "bun" => {
            let args: Vec<&str> = rest.iter().copied().filter(|a| !a.starts_with('-')).collect();
            let args = match args.as_slice() {
                ["run" | "run-script", tail @ ..] => tail,
                all => all,
            };
            match args.first() {
                Some(&"t") => true,
                Some(script) => is_check_name(script) || segment_is_test(&args.join(" ")),
                None => false,
            }
        }
        _ => RUNNERS.contains(&program),
    }
}

/// Whether a `Bash` command runs tests or a project check (#902): a known runner or a gate-like script name in any of its `&&`, `||`, `;`, `|` or line segments.
pub fn is_test_command(cmd: &str) -> bool {
    cmd.split(['\n', ';', '|', '&']).any(segment_is_test)
}

fn command_line(p: &HookPayload) -> Option<String> {
    let line = p.tool_input.as_ref()?.get("command")?.as_str()?.lines().find(|l| !l.trim().is_empty())?;
    Some(truncate_preview(line))
}

fn exit_code_of(error: &str) -> Option<i32> {
    let digits = error.split_once("Exit code ")?.1;
    let end = digits.find(|c: char| !c.is_ascii_digit()).unwrap_or(digits.len());
    digits[..end].parse().ok()
}

/// Fold a hook into the test runs Claude made (#902); true when they changed. A `Bash` test command opens a
/// run at the front, its `PostToolUse` / `PostToolUseFailure` closes it, a turn's end stops the ones left running.
pub fn apply_tests(runs: &mut Vec<ClaudeTestRun>, p: &HookPayload, now_ms: u64) -> bool {
    let event = p.hook_event_name.as_str();
    let id = p.extra.get("tool_use_id").and_then(Value::as_str);
    let is_bash = p.tool_name.as_deref() == Some("Bash");
    let flag =
        |v: Option<&Value>, key: &str| v.and_then(|v| v.get(key)).and_then(Value::as_bool) == Some(true);
    let finish = |runs: &mut Vec<ClaudeTestRun>, state: ClaudeTestState, exit_code: Option<i32>| {
        let command = command_line(p);
        let found = runs.iter_mut().find(|r| {
            r.state == ClaudeTestState::Running
                && match (id, r.tool_use_id.as_deref()) {
                    (Some(a), Some(b)) => a == b,
                    _ => command.as_deref() == Some(r.command.as_str()),
                }
        });
        let Some(r) = found else { return false };
        (r.state, r.exit_code, r.ended_ms) = (state, exit_code, Some(now_ms));
        true
    };
    match event {
        names::PRE_TOOL_USE if is_bash => {
            if flag(p.tool_input.as_ref(), "run_in_background") {
                return false;
            }
            let raw = p.tool_input.as_ref().and_then(|i| i.get("command")).and_then(Value::as_str);
            let Some(command) = raw.filter(|c| is_test_command(c)).and_then(|_| command_line(p)) else {
                return false;
            };
            runs.insert(
                0,
                ClaudeTestRun {
                    tool_use_id: id.map(str::to_owned),
                    command,
                    state: ClaudeTestState::Running,
                    exit_code: None,
                    started_ms: now_ms,
                    ended_ms: None,
                },
            );
            runs.truncate(TESTS_MAX);
            true
        }
        names::POST_TOOL_USE if is_bash => {
            if flag(p.extra.get("tool_response"), "interrupted") {
                finish(runs, ClaudeTestState::Stopped, None)
            } else {
                finish(runs, ClaudeTestState::Passed, Some(0))
            }
        }
        names::POST_TOOL_USE_FAILURE if is_bash => {
            if p.extra.get("is_interrupt").and_then(Value::as_bool) == Some(true) {
                finish(runs, ClaudeTestState::Stopped, None)
            } else {
                let code = p.extra.get("error").and_then(Value::as_str).and_then(exit_code_of);
                finish(runs, ClaudeTestState::Failed, code)
            }
        }
        names::STOP | names::STOP_FAILURE | names::SESSION_END => {
            let mut changed = false;
            for r in runs.iter_mut().filter(|r| r.state == ClaudeTestState::Running) {
                (r.state, r.ended_ms, changed) = (ClaudeTestState::Stopped, Some(now_ms), true);
            }
            changed
        }
        _ => false,
    }
}

/// The session's first prompt (#902): the first non-blank one, cut at [`FIRST_PROMPT_MAX`] chars.
pub fn apply_first_prompt(first: &mut Option<String>, p: &HookPayload) -> bool {
    if p.hook_event_name != names::USER_PROMPT_SUBMIT || first.is_some() {
        return false;
    }
    let Some(prompt) = p.prompt.as_deref().map(str::trim).filter(|t| !t.is_empty()) else { return false };
    let mut text: String = prompt.chars().take(FIRST_PROMPT_MAX).collect();
    if prompt.chars().nth(FIRST_PROMPT_MAX).is_some() {
        text.push('…');
    }
    *first = Some(text);
    true
}

pub const ACTIVITY_INTERVAL: Duration = Duration::from_secs(1);

/// Folds a hook into Claude's activity (#670): `Some(wait)` publishes the session after `wait`, `None` when nothing changed or a publish is already due. `published` is the last or next publish.
pub fn claude_activity(
    activity: &mut Option<String>,
    published: &mut Option<Instant>,
    p: &HookPayload,
    now: Instant,
) -> Option<Duration> {
    let turn_end = match p.hook_event_name.as_str() {
        names::PRE_TOOL_USE => false,
        names::STOP | names::STOP_FAILURE | names::SESSION_END | names::USER_PROMPT_SUBMIT => true,
        _ => return None,
    };
    let next = if turn_end { None } else { activity_words(p) };
    if *activity == next {
        return None;
    }
    *activity = next;
    let wait = match *published {
        Some(t) if !turn_end && t > now => return None,
        Some(t) if !turn_end => (t + ACTIVITY_INTERVAL).saturating_duration_since(now),
        _ => Duration::ZERO,
    };
    *published = Some(now + wait);
    Some(wait)
}

fn activity_words(p: &HookPayload) -> Option<String> {
    let input = p.tool_input.as_ref()?;
    let text = |k: &str| input.get(k).and_then(Value::as_str);
    let file = || {
        let path = Path::new(text("file_path")?);
        let short =
            p.cwd.as_deref().and_then(|c| path.strip_prefix(c).ok()).or(path.file_name().map(Path::new))?;
        Some(short.display().to_string())
    };
    match p.tool_name.as_deref()? {
        "Edit" | "Write" | "MultiEdit" => Some(format!("Editing {}", file()?)),
        "Read" => Some(format!("Reading {}", file()?)),
        "Bash" => {
            let line = text("command")?.lines().find(|l| !l.trim().is_empty())?;
            Some(format!("Running {}", truncate_preview(line)))
        }
        _ => None,
    }
}

fn task_state(s: &str) -> Option<ClaudeTaskState> {
    match s {
        "pending" => Some(ClaudeTaskState::Pending),
        "in_progress" => Some(ClaudeTaskState::InProgress),
        "completed" => Some(ClaudeTaskState::Completed),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn hook(v: Value) -> HookPayload {
        serde_json::from_value(v).unwrap()
    }

    fn tool(name: &str, input: Value) -> HookPayload {
        hook(json!({ "hook_event_name": "PostToolUse", "tool_name": name, "tool_input": input }))
    }

    fn task(id: Option<&str>, title: &str, state: ClaudeTaskState) -> ClaudeTask {
        ClaudeTask { id: id.map(Into::into), title: title.into(), state }
    }

    #[test]
    fn test_commands_are_told_from_other_bash_commands() {
        for yes in [
            "cargo test -p x",
            "cargo nextest run",
            "cargo clippy --all-targets",
            "pnpm test",
            "npm t",
            "npm run test:unit",
            "pnpm check",
            "bun run lint",
            "make qa",
            "make gate",
            "just ci",
            "FOO=1 pytest -k a",
            "cd ui && pnpm vitest run",
            "rtk cargo test",
            "uv run pytest",
            "bundle exec rspec",
            "go test ./...",
            "./gradlew check",
            "xcodebuild -scheme A test",
            "git add . && make -j4 check",
            "pnpm exec playwright test",
        ] {
            assert!(is_test_command(yes), "{yes}");
        }
        for no in [
            "cargo build",
            "make",
            "make build",
            "npm install",
            "git status",
            "cat test.txt",
            "echo test",
            "ls tests/",
            "",
        ] {
            assert!(!is_test_command(no), "{no}");
        }
    }

    fn bash(event: &str, id: &str, command: &str, extra: Value) -> HookPayload {
        let mut p = hook(json!({
            "hook_event_name": event,
            "tool_name": "Bash",
            "tool_input": { "command": command },
            "tool_use_id": id,
        }));
        p.extra.extend(extra.as_object().cloned().unwrap_or_default());
        p
    }

    #[test]
    fn test_runs_follow_their_hooks() {
        let mut runs = Vec::new();
        assert!(apply_tests(&mut runs, &bash("PreToolUse", "a", "cargo test -p x\necho", json!({})), 10));
        assert_eq!((runs[0].state, runs[0].command.as_str()), (ClaudeTestState::Running, "cargo test -p x"));

        assert!(apply_tests(&mut runs, &bash("PostToolUse", "a", "cargo test -p x", json!({})), 20));
        assert_eq!(
            (runs[0].state, runs[0].exit_code, runs[0].ended_ms),
            (ClaudeTestState::Passed, Some(0), Some(20))
        );

        apply_tests(&mut runs, &bash("PreToolUse", "b", "make qa", json!({})), 30);
        let failure = json!({ "error": "Exit code 2\nboom" });
        assert!(apply_tests(&mut runs, &bash("PostToolUseFailure", "b", "make qa", failure), 40));
        assert_eq!((runs[0].state, runs[0].exit_code), (ClaudeTestState::Failed, Some(2)));

        apply_tests(&mut runs, &bash("PreToolUse", "c", "make qa", json!({})), 50);
        let interrupt = json!({ "error": "Interrupted", "is_interrupt": true });
        apply_tests(&mut runs, &bash("PostToolUseFailure", "c", "make qa", interrupt), 60);
        assert_eq!(runs[0].state, ClaudeTestState::Stopped);

        apply_tests(&mut runs, &bash("PreToolUse", "d", "make qa", json!({})), 70);
        let interrupted = json!({ "tool_response": { "interrupted": true } });
        apply_tests(&mut runs, &bash("PostToolUse", "d", "make qa", interrupted), 80);
        assert_eq!(runs[0].state, ClaudeTestState::Stopped);

        apply_tests(&mut runs, &bash("PreToolUse", "e", "make qa", json!({})), 90);
        assert!(apply_tests(&mut runs, &hook(json!({ "hook_event_name": "Stop" })), 100));
        assert_eq!((runs[0].state, runs[0].ended_ms), (ClaudeTestState::Stopped, Some(100)));
        assert!(!apply_tests(&mut runs, &hook(json!({ "hook_event_name": "Stop" })), 110));
    }

    #[test]
    fn test_runs_ignore_other_tools_and_keep_ten() {
        let mut runs = Vec::new();
        let mut background = bash("PreToolUse", "bg", "make qa", json!({}));
        background.tool_input = Some(json!({ "command": "make qa", "run_in_background": true }));
        assert!(!apply_tests(&mut runs, &background, 1));
        assert!(!apply_tests(&mut runs, &bash("PreToolUse", "a", "git status", json!({})), 1));
        assert!(!apply_tests(&mut runs, &tool("Read", json!({ "command": "cargo test" })), 1));
        for i in 0..11 {
            apply_tests(
                &mut runs,
                &bash("PreToolUse", &i.to_string(), &format!("cargo test t{i}"), json!({})),
                i,
            );
        }
        assert_eq!(runs.len(), TESTS_MAX);
        assert_eq!(runs[0].command, "cargo test t10");
        assert_eq!(runs[9].command, "cargo test t1");
    }

    #[test]
    fn test_runs_without_an_id_match_by_command() {
        let mut runs = Vec::new();
        let mut pre = bash("PreToolUse", "", "cargo test", json!({}));
        let mut post = bash("PostToolUse", "", "cargo test", json!({}));
        pre.extra.remove("tool_use_id");
        post.extra.remove("tool_use_id");
        apply_tests(&mut runs, &pre, 1);
        assert!(apply_tests(&mut runs, &post, 2));
        assert_eq!(runs[0].state, ClaudeTestState::Passed);
    }

    #[test]
    fn the_first_prompt_is_the_first_non_blank_one() {
        let prompt = |text: &str| hook(json!({ "hook_event_name": "UserPromptSubmit", "prompt": text }));
        let mut first = None;
        assert!(!apply_first_prompt(&mut first, &prompt("  \n")));
        assert!(apply_first_prompt(&mut first, &prompt(&format!(" {} ", "é".repeat(2001)))));
        let text = first.clone().unwrap();
        assert_eq!(text.chars().count(), FIRST_PROMPT_MAX + 1);
        assert!(text.ends_with('…'));
        assert!(!apply_first_prompt(&mut first, &prompt("later")));
        assert_eq!(first.unwrap(), text);
    }

    #[test]
    fn activity_in_words_cleared_at_turn_end_and_throttled() {
        let pre = |tool: &str, input: Value| {
            hook(
                json!({ "hook_event_name": "PreToolUse", "cwd": "/repo", "tool_name": tool, "tool_input": input }),
            )
        };
        let t0 = Instant::now();
        let ms = Duration::from_millis;
        let mut a = None;
        let mut published = None;

        let edit = pre("Edit", json!({ "file_path": "/repo/src/auth/login.rs" }));
        assert_eq!(claude_activity(&mut a, &mut published, &edit, t0), Some(Duration::ZERO));
        assert_eq!(a.as_deref(), Some("Editing src/auth/login.rs"));

        let bash = pre("Bash", json!({ "command": "cargo test -p auth\necho done" }));
        assert_eq!(claude_activity(&mut a, &mut published, &bash, t0 + ms(400)), Some(ms(600)));
        assert_eq!(a.as_deref(), Some("Running cargo test -p auth"));

        let read = pre("Read", json!({ "file_path": "/elsewhere/invoices.rs" }));
        assert_eq!(claude_activity(&mut a, &mut published, &read, t0 + ms(700)), None);
        assert_eq!(a.as_deref(), Some("Reading invoices.rs"));

        let post = tool("Read", json!({ "file_path": "/repo/a.rs" }));
        assert_eq!(claude_activity(&mut a, &mut published, &post, t0 + ms(750)), None);
        assert_eq!(a.as_deref(), Some("Reading invoices.rs"));

        let grep = pre("Grep", json!({ "pattern": "x" }));
        assert_eq!(claude_activity(&mut a, &mut published, &grep, t0 + ms(780)), None);
        assert_eq!(a, None);
        assert_eq!(claude_activity(&mut a, &mut published, &read, t0 + ms(790)), None);

        let stop = hook(json!({ "hook_event_name": "Stop" }));
        assert_eq!(claude_activity(&mut a, &mut published, &stop, t0 + ms(800)), Some(Duration::ZERO));
        assert_eq!(a, None);
        assert_eq!(claude_activity(&mut a, &mut published, &stop, t0 + ms(900)), None);
    }

    #[test]
    fn todo_write_replaces_the_list() {
        let mut tasks = vec![task(Some("1"), "old", ClaudeTaskState::Pending)];
        let p = tool(
            "TodoWrite",
            json!({ "todos": [
                { "content": "Read", "status": "completed", "activeForm": "Reading" },
                { "content": "Write", "status": "in_progress", "activeForm": "Writing" },
            ] }),
        );
        assert!(apply_tasks(&mut tasks, &p));
        assert_eq!(
            tasks,
            vec![
                task(None, "Read", ClaudeTaskState::Completed),
                task(None, "Write", ClaudeTaskState::InProgress)
            ]
        );
        assert!(!apply_tasks(&mut tasks, &p), "same list: no change");
    }

    #[test]
    fn task_create_appends_and_task_update_changes_a_state() {
        let mut tasks = vec![];
        let mut create =
            tool("TaskCreate", json!({ "subject": "Parse", "description": "d", "activeForm": "Parsing" }));
        create.extra.insert("tool_response".into(), json!({ "task": { "id": "7", "subject": "Parse" } }));
        assert!(apply_tasks(&mut tasks, &create));
        // No response: the next number.
        assert!(apply_tasks(&mut tasks, &tool("TaskCreate", json!({ "subject": "Test" }))));
        assert_eq!(
            tasks,
            vec![
                task(Some("7"), "Parse", ClaudeTaskState::Pending),
                task(Some("2"), "Test", ClaudeTaskState::Pending)
            ]
        );

        assert!(apply_tasks(
            &mut tasks,
            &tool("TaskUpdate", json!({ "taskId": "7", "status": "in_progress" }))
        ));
        assert_eq!(tasks[0].state, ClaudeTaskState::InProgress);
        assert!(!apply_tasks(
            &mut tasks,
            &tool("TaskUpdate", json!({ "taskId": "99", "status": "completed" }))
        ));
        assert!(apply_tasks(&mut tasks, &tool("TaskUpdate", json!({ "taskId": "2", "status": "deleted" }))));
        assert_eq!(tasks.len(), 1);
    }

    #[test]
    fn unknown_tools_and_shapes_are_ignored() {
        let mut tasks = vec![task(Some("1"), "a", ClaudeTaskState::Pending)];
        for p in [
            tool("Bash", json!({ "command": "ls" })),
            tool("TodoWrite", json!({ "todos": "nope" })),
            tool("TodoWrite", json!({ "todos": [{ "content": "x", "status": "weird" }] })),
            tool("TaskCreate", json!({ "title": "no subject" })),
            tool("TaskUpdate", json!({ "taskId": "1", "status": "weird" })),
            tool("TaskUpdate", json!(null)),
            hook(json!({ "hook_event_name": "SessionStart", "source": "resume" })),
            hook(json!({ "hook_event_name": "Stop" })),
        ] {
            assert!(!apply_tasks(&mut tasks, &p), "{p:?}");
        }
    }

    #[test]
    fn clear_empties_the_list() {
        let mut tasks = vec![task(None, "a", ClaudeTaskState::Completed)];
        assert!(apply_tasks(
            &mut tasks,
            &hook(json!({ "hook_event_name": "SessionStart", "source": "clear" }))
        ));
        assert!(tasks.is_empty());
    }

    #[test]
    fn preview_truncates_on_chars() {
        let s = "é".repeat(300);
        assert_eq!(truncate_preview(&s).chars().count(), PREVIEW_MAX);
    }
}
