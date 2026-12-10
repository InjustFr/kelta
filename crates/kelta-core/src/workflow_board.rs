//! `workflow_board` (#564, ARCHITECTURE §7.7): one Claude Code workflow's phases (the script's
//! `meta.phases`) and its runs of the last 24 h on this machine, placed by the phase each is in now.
//!
//! Everything is read from disk on each call and nothing is written: the script, then every
//! `~/.claude/projects/*/*/subagents/workflows/wf_*` (Kelta's sessions and any other), its journal, its final
//! record and, for a run still going, the `Workflow` call in the session transcript. This is not a watcher:
//! the pane polls while it is visible and refreshes on `workflow.updated`. Reads are cached by mtime and
//! the transcripts are read from their last offset. `workflow_runs_recent` (#598) lists the same runs of every
//! workflow at once, for the Overview.

use std::collections::HashMap;
use std::io::{BufRead, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use kelta_proto::codehost::ReviewRef;
use kelta_proto::error::KeltaError;
use kelta_proto::model::{
    Fact, RunAgent, RunAgentState, RunChanges, RunCommand, RunOutcome, RunStep, RunStepState, WorkflowBoard,
    WorkflowBoardPhase, WorkflowBoardRun, WorkflowInfo, WorkflowRecentRun, WorkflowRunDetail, WorkflowSource,
};
use kelta_proto::settings::ProjectConfig;
use kelta_proto::tracker::{StatusCategory, TicketRef};
use serde_json::Value;

use crate::Core;
use crate::claude_runs::{
    Agent, find_run_id, read_agents, read_json, read_tail, safe_id, script_copy, script_name, truncate,
};
use crate::projects::repo_path;
use crate::run_facts::{Facts, collect, preview};
use crate::workflows::{parse_meta, parse_phases, parse_steer, scan};

const WINDOW: Duration = Duration::from_secs(24 * 3600);
/// The phase of an agent the journal gives none (as `read_run`).
pub(crate) const OTHER: &str = "Other";
const ARGS_CHARS: usize = 4000;
const RESULT_CHARS: usize = 4000;
const AGENT_RESULT_CHARS: usize = 2000;
const DOING_CHARS: usize = 300;
const COMMAND_CHARS: usize = 200;
const COMMANDS: usize = 20;

/// (journal mtime, final record mtime): what a cached read was made from.
type Stamp = (Option<SystemTime>, Option<SystemTime>);
/// (workflow name, run) of one scanned run.
type Scanned = (Option<String>, WorkflowBoardRun);

#[derive(Default)]
pub(crate) struct Cache {
    runs: HashMap<String, (Stamp, Info)>,
    transcripts: HashMap<PathBuf, Transcript>,
    launches: HashMap<String, Launch>,
    activity: HashMap<PathBuf, ((u64, Option<SystemTime>), Activity)>,
    /// Ticket link per run id; a miss is cached too.
    pub(crate) tickets: HashMap<String, Option<TicketRef>>,
}

/// A session transcript read up to `offset`; `uses` holds the `Workflow` inputs not yet answered.
#[derive(Default)]
struct Transcript {
    offset: u64,
    uses: HashMap<String, Value>,
}

/// What an agent transcript shows: first and last timestamps, last assistant text, last Bash calls.
#[derive(Clone, Default)]
struct Activity {
    start_ms: Option<u64>,
    end_ms: Option<u64>,
    doing: Option<String>,
    commands: Vec<RunCommand>,
}

#[derive(Clone)]
struct Launch {
    workflow: Option<String>,
    args: Option<Value>,
    started_ms: Option<u64>,
}

#[derive(Clone)]
struct Info {
    workflow: Option<String>,
    args: Option<Value>,
    phase: Option<String>,
    agent: Option<String>,
    status: Option<String>,
    error: Option<String>,
    start_ms: Option<u64>,
    duration_ms: Option<u64>,
    agents: Arc<Vec<Agent>>,
    ret: Option<Arc<Value>>,
}

fn mtime(p: &Path) -> Option<SystemTime> {
    std::fs::metadata(p).ok()?.modified().ok()
}

pub(crate) fn ms(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// The name of `~/.claude/projects/<slug>` for a path: every char outside `[A-Za-z0-9]` becomes `-`.
fn slug(p: &Path) -> String {
    p.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect()
}

/// `args` as an object, whether it is one or a JSON string of one.
fn args_value(v: &Value) -> Option<Value> {
    match v {
        Value::Object(_) => Some(v.clone()),
        Value::String(s) => serde_json::from_str(s).ok().filter(Value::is_object),
        _ => None,
    }
}

/// (phase, agent) now: the phase of the last agent started (`Other` without one; `None` before any), and
/// the label of the last started agent without a result, else of the last started one.
fn current(agents: &[Agent]) -> (Option<String>, Option<String>) {
    let started = || agents.iter().rev().filter(|a| a.started);
    let phase = started().next().map(|a| if a.phase.is_empty() { OTHER.to_owned() } else { a.phase.clone() });
    let agent = started().find(|a| !a.done).or_else(|| started().next());
    (phase, agent.map(|a| if a.label.is_empty() { a.id.clone() } else { a.label.clone() }))
}

fn read_one(sess: &Path, run_id: &str) -> Info {
    let fin = read_json(&sess.join("workflows").join(format!("{run_id}.json"))).filter(Value::is_object);
    let agents = read_agents(&sess.join("subagents/workflows").join(run_id));
    let (phase, agent) = current(&agents);
    let get = |k: &str| fin.as_ref().and_then(|f| f.get(k));
    let text = |v: Option<&Value>| v.and_then(Value::as_str).map(str::to_owned);
    Info {
        workflow: text(get("workflowName")).or_else(|| script_name(sess, run_id)),
        args: get("args").and_then(args_value),
        phase,
        agent,
        status: fin.as_ref().map(|_| text(get("status")).unwrap_or_else(|| "finished".into())),
        error: crate::claude_runs::error_line(get("error")),
        start_ms: get("startTime").and_then(Value::as_u64),
        duration_ms: get("durationMs").and_then(Value::as_u64),
        ret: get("result").filter(|r| !r.is_null()).map(|r| Arc::new(r.clone())),
        agents: Arc::new(agents),
    }
}

fn rfc3339_ms(s: &str) -> Option<u64> {
    let d = time::OffsetDateTime::parse(s, &time::format_description::well_known::Rfc3339).ok()?;
    u64::try_from(d.unix_timestamp_nanos() / 1_000_000).ok()
}

/// The text of a `tool_result` item (a string, or text blocks).
fn result_text(item: &Value) -> String {
    match item.get("content") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(a)) => {
            a.iter().filter_map(|b| b.get("text")?.as_str()).collect::<Vec<_>>().join("\n")
        }
        _ => String::new(),
    }
}

/// Reads the new whole lines of a session transcript and records the `Workflow` launches in them:
/// the tool_use input (`name` / `scriptPath`, `args`) joined by `tool_use_id` to the result that
/// holds `runId` (`toolUseResult`, else `Run ID:` in the text).
fn read_launches(path: &Path, cache: &mut Cache) {
    let Ok(mut file) = std::fs::File::open(path) else { return };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let t = cache.transcripts.entry(path.to_owned()).or_default();
    if len < t.offset {
        *t = Transcript::default();
    }
    let mut buf = Vec::new();
    if len == t.offset || file.seek(SeekFrom::Start(t.offset)).is_err() || file.read_to_end(&mut buf).is_err()
    {
        return;
    }
    // A line still being written stays for the next read.
    let Some(end) = buf.iter().rposition(|b| *b == b'\n') else { return };
    t.offset += end as u64 + 1;
    for line in String::from_utf8_lossy(&buf[..end]).lines() {
        if !line.contains("\"Workflow\"") && !line.contains("\"runId\"") && !line.contains("Run ID:") {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        let content: &[Value] =
            v.pointer("/message/content").and_then(Value::as_array).map_or(&[], Vec::as_slice);
        // Claude writes each tool_use twice (args as an object, then as a string): the later one wins.
        for i in content.iter().filter(|i| i.get("name").and_then(Value::as_str) == Some("Workflow")) {
            if let (Some(id), Some(input)) = (i.get("id").and_then(Value::as_str), i.get("input")) {
                t.uses.insert(id.to_owned(), input.clone());
            }
        }
        let res = v.get("toolUseResult").filter(|r| r.is_object());
        let result = content.iter().find(|i| i.get("type").and_then(Value::as_str) == Some("tool_result"));
        let text = result.map(result_text).unwrap_or_default();
        let str_of =
            |r: Option<&Value>, k: &str| r.and_then(|r| r.get(k)).and_then(Value::as_str).map(str::to_owned);
        let Some(run_id) = str_of(res, "runId")
            .or_else(|| text.contains("Run ID:").then(|| find_run_id(&text)).flatten())
            .filter(|id| safe_id(id))
        else {
            continue;
        };
        let input = result.and_then(|r| r.get("tool_use_id")?.as_str()).and_then(|id| t.uses.remove(id));
        let script =
            str_of(res, "scriptPath").or_else(|| str_of(input.as_ref(), "scriptPath")).or_else(|| {
                text.lines().find_map(|l| l.trim().strip_prefix("Script file:")).map(|p| p.trim().to_owned())
            });
        let workflow = str_of(res, "workflowName").or_else(|| str_of(input.as_ref(), "name")).or_else(|| {
            let src = std::fs::read_to_string(script?).ok()?;
            parse_meta(&src).map(|m| m.0)
        });
        let started_ms = v.get("timestamp").and_then(Value::as_str).and_then(rfc3339_ms);
        let args = input.as_ref().and_then(|i| i.get("args")).and_then(args_value);
        cache.launches.insert(run_id, Launch { workflow, args, started_ms });
    }
}

fn dirs(p: &Path) -> Vec<PathBuf> {
    let mut v: Vec<_> = std::fs::read_dir(p)
        .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect())
        .unwrap_or_default();
    v.sort();
    v
}

/// Where one run lives: `~/.claude/projects/<slug>/<session>/subagents/workflows/<id>`.
struct RunAt<'a> {
    slug_dir: &'a Path,
    uuid: &'a str,
    id: &'a str,
}

impl RunAt<'_> {
    fn sess(&self) -> PathBuf {
        self.slug_dir.join(self.uuid)
    }

    fn dir(&self) -> PathBuf {
        self.sess().join("subagents/workflows").join(self.id)
    }

    /// (final record mtime, last activity): a finished run's last activity is its final record (written
    /// last), else the newest file of its dir.
    fn activity(&self) -> (Option<SystemTime>, Option<SystemTime>) {
        let fin_m = mtime(&self.sess().join("workflows").join(format!("{}.json", self.id)));
        let last = fin_m
            .or_else(|| std::fs::read_dir(self.dir()).ok()?.flatten().filter_map(|e| mtime(&e.path())).max());
        (fin_m, last)
    }
}

/// Every run of the last 24 h under `home/.claude/projects`, with the workflow it belongs to.
/// The ticket link is left for the async part.
pub(crate) fn scan_runs(
    home: &Path,
    projects: &[Arc<ProjectConfig>],
    now: SystemTime,
    cache: &mut Cache,
) -> Vec<Scanned> {
    let mut out = Vec::new();
    for slug_dir in dirs(&home.join(".claude/projects")) {
        for sess in dirs(&slug_dir) {
            let Some(uuid) = sess.file_name().and_then(|n| n.to_str()).map(str::to_owned) else { continue };
            for run_dir in dirs(&sess.join("subagents/workflows")) {
                let Some(id) = run_dir
                    .file_name()
                    .and_then(|n| n.to_str())
                    .filter(|n| n.starts_with("wf_") && safe_id(n))
                else {
                    continue;
                };
                let at = RunAt { slug_dir: &slug_dir, uuid: &uuid, id };
                let (fin_m, last) = at.activity();
                // shortcut: an agent file touched after the final record is ignored
                let Some(last) = last.filter(|l| now.duration_since(*l).unwrap_or_default() <= WINDOW) else {
                    continue;
                };
                out.push(scan_one(home, projects, cache, &at, fin_m, last).0);
            }
        }
    }
    out
}

fn scan_one(
    home: &Path,
    projects: &[Arc<ProjectConfig>],
    cache: &mut Cache,
    at: &RunAt,
    fin_m: Option<SystemTime>,
    last: SystemTime,
) -> (Scanned, Info) {
    let id = at.id;
    let sess = at.sess();
    let stamp = (mtime(&at.dir().join("journal.jsonl")), fin_m);
    let info = match cache.runs.get(id) {
        Some((s, i)) if *s == stamp => i.clone(),
        _ => {
            let i = read_one(&sess, id);
            cache.runs.insert(id.to_owned(), (stamp, i.clone()));
            i
        }
    };
    if info.status.is_none() && !cache.launches.contains_key(id) {
        read_launches(&at.slug_dir.join(format!("{}.jsonl", at.uuid)), cache);
    }
    let launch = cache.launches.get(id);
    let workflow = info.workflow.clone().or_else(|| launch?.workflow.clone());
    let args = info.args.clone().or_else(|| launch?.args.clone());
    let started_at_ms = info.start_ms.or(launch.and_then(|l| l.started_ms)).unwrap_or(ms(last));
    let facts = collect(
        args.as_ref(),
        Some(started_at_ms),
        &info.agents,
        |_| None,
        info.ret.as_deref(),
        fin_m.map(ms),
    );
    let (ticket_key, title, project_text) = match facts.subject() {
        Some(Fact::Subject { key, title, project, .. }) => {
            (Some(key.clone()), title.clone(), project.clone())
        }
        _ => (None, None, None),
    };
    let project = project_text
        .as_deref()
        .and_then(|t| {
            projects.iter().find(|p| p.id.as_str().eq_ignore_ascii_case(t) || p.name.eq_ignore_ascii_case(t))
        })
        .or_else(|| {
            let name = at.slug_dir.file_name()?.to_str()?;
            projects.iter().find(|p| p.repos.iter().any(|r| slug(&repo_path(&r.path, home)) == name))
        });
    let pr = facts.pr();
    let run = WorkflowBoardRun {
        run_id: id.to_owned(),
        session_uuid: at.uuid.to_owned(),
        phase: info.phase.clone().unwrap_or_default(),
        agent: info.agent.clone(),
        started_at_ms,
        last_activity_ms: ms(last),
        ended_at_ms: fin_m.map(ms),
        duration_ms: info.duration_ms,
        status: info.status.clone(),
        outcome: facts.outcome(info.status.as_deref()),
        error: info.error.clone().or_else(|| facts.returned_failure().map(str::to_owned)),
        ticket_key,
        title,
        project: project
            .map(|p| if p.name.is_empty() { p.id.to_string() } else { p.name.clone() })
            .or(project_text),
        project_id: project.map(|p| p.id.clone()),
        ticket: None,
        review: pr.as_ref().and_then(|pr| review_of(&pr.url, projects)),
        pr,
    };
    ((workflow, run), info)
}

/// `(owner/repo, number)` of a review web url: `/pull/<n>` (GitHub), `/pulls/<n>` (Gitea),
/// `/pull-requests/<n>` (Bitbucket) or `/-/merge_requests/<n>` (GitLab).
fn review_parts(url: &str) -> Option<(String, u64)> {
    let path = url.split_once("://")?.1.split(['?', '#']).next()?;
    let segs: Vec<&str> = path.split('/').skip(1).filter(|s| !s.is_empty()).collect();
    let at = segs.iter().position(|s| matches!(*s, "pull" | "pulls" | "pull-requests" | "merge_requests"))?;
    let number = segs.get(at + 1)?.parse().ok()?;
    let end = if segs[..at].last() == Some(&"-") { at - 1 } else { at };
    (end >= 2).then(|| (segs[..end].join("/"), number))
}

/// The review of a `pr` url, when its repo is the code host repo of a configured project.
fn review_of(url: &str, projects: &[Arc<ProjectConfig>]) -> Option<ReviewRef> {
    let (repo, number) = review_parts(url)?;
    let ch = projects
        .iter()
        .flat_map(|p| &p.repos)
        .filter_map(|r| r.code_host.as_ref())
        .find(|ch| ch.repo.eq_ignore_ascii_case(&repo))?;
    Some(ReviewRef { account: ch.account.clone(), repo: ch.repo.clone(), number })
}

fn timestamp_ms(line: &Value) -> Option<u64> {
    line.get("timestamp").and_then(Value::as_str).and_then(rfc3339_ms)
}

/// The first and last timestamps of an agent transcript, its last assistant text and last Bash calls
/// (read from the tail of the file).
fn read_activity(path: &Path) -> Activity {
    let start_ms = std::fs::File::open(path).ok().and_then(|f| {
        let mut first = String::new();
        std::io::BufReader::new(f).read_line(&mut first).ok()?;
        timestamp_ms(&serde_json::from_str(&first).ok()?)
    });
    let mut out = Activity { start_ms, ..Activity::default() };
    let Ok(tail) = read_tail(path) else { return out };
    let mut calls: Vec<(String, RunCommand)> = Vec::new();
    for raw in tail.lines() {
        let Ok(v) = serde_json::from_str::<Value>(raw) else { continue };
        let at = timestamp_ms(&v);
        out.end_ms = at.or(out.end_ms);
        let content = v.pointer("/message/content");
        let items: &[Value] = content.and_then(Value::as_array).map_or(&[], Vec::as_slice);
        let kind = v.get("type").and_then(Value::as_str);
        if let (Some("assistant"), Some(Value::String(s))) = (kind, content) {
            out.doing = Some(truncate(s, DOING_CHARS)).filter(|t| !t.is_empty());
        }
        for it in items {
            let field = |k: &str| it.get(k).and_then(Value::as_str);
            match (kind, field("type")) {
                (Some("assistant"), Some("text")) => {
                    out.doing = field("text").map(|t| truncate(t, DOING_CHARS)).filter(|t| !t.is_empty());
                }
                (Some("assistant"), Some("tool_use")) if field("name") == Some("Bash") => {
                    let command = it.pointer("/input/command").and_then(Value::as_str).unwrap_or_default();
                    calls.push((
                        field("id").unwrap_or_default().to_owned(),
                        RunCommand { command: truncate(command, COMMAND_CHARS), ok: None, at_ms: at },
                    ));
                }
                (Some("user"), Some("tool_result")) => {
                    let ok = !it.get("is_error").and_then(Value::as_bool).unwrap_or(false);
                    if let Some(id) = field("tool_use_id")
                        && let Some((_, c)) = calls.iter_mut().find(|(i, _)| i == id)
                    {
                        c.ok = Some(ok);
                    }
                }
                _ => {}
            }
        }
    }
    let skip = calls.len().saturating_sub(COMMANDS);
    out.commands = calls.into_iter().skip(skip).map(|(_, c)| c).collect();
    out
}

fn agent_activity(cache: &mut Cache, run_dir: &Path, id: &str) -> Activity {
    let path = run_dir.join(format!("agent-{id}.jsonl"));
    let meta = std::fs::metadata(&path).ok();
    let stamp = (meta.as_ref().map_or(0, |m| m.len()), meta.and_then(|m| m.modified().ok()));
    match cache.activity.get(&path) {
        Some((s, a)) if *s == stamp => a.clone(),
        _ => {
            let a = read_activity(&path);
            cache.activity.insert(path, (stamp, a.clone()));
            a
        }
    }
}

/// The declared steps: the script copy's `meta.phases`, else the final record's `phases`.
fn declared_steps(sess: &Path, id: &str, fin: Option<&Value>) -> Vec<(String, String)> {
    let from_script = script_copy(sess, id)
        .and_then(|(_, path)| parse_phases(&std::fs::read_to_string(path).ok()?))
        .filter(|p| !p.is_empty());
    from_script.unwrap_or_else(|| {
        let phases = fin.and_then(|f| f.get("phases")).and_then(Value::as_array);
        let text = |p: &Value, k: &str| p.get(k).and_then(Value::as_str).unwrap_or_default().to_owned();
        phases.into_iter().flatten().map(|p| (text(p, "title"), text(p, "detail"))).collect()
    })
}

fn run_agent(
    cache: &mut Cache,
    run_dir: &Path,
    a: &Agent,
    running: bool,
    progress: Option<&Value>,
) -> RunAgent {
    let act = agent_activity(cache, run_dir, &a.id);
    let meta = read_json(&run_dir.join(format!("agent-{}.meta.json", a.id)));
    let num = |k: &str| progress.and_then(|p| p.get(k)).and_then(Value::as_u64);
    let started_at_ms = num("startedAt").or(act.start_ms);
    let ended_at_ms = match (num("startedAt"), num("durationMs")) {
        (Some(s), Some(d)) => Some(s + d),
        _ if a.done => act.end_ms,
        _ => None,
    };
    let model = progress
        .and_then(|p| p.get("model"))
        .or_else(|| meta.as_ref()?.get("model"))
        .and_then(Value::as_str)
        .map(str::to_owned);
    RunAgent {
        id: a.id.clone(),
        label: if a.label.is_empty() { a.id.clone() } else { a.label.clone() },
        step: if a.phase.is_empty() { OTHER.to_owned() } else { a.phase.clone() },
        model,
        state: match (a.done, running) {
            (true, _) => RunAgentState::Done,
            (false, true) => RunAgentState::Running,
            (false, false) => RunAgentState::Stopped,
        },
        started_at_ms,
        ended_at_ms,
        tokens: num("tokens"),
        tool_calls: num("toolCalls"),
        doing: act.doing,
        commands: act.commands,
        result: a.result.as_ref().and_then(|(_, v)| preview(v, AGENT_RESULT_CHARS)),
    }
}

fn run_steps(
    declared: Vec<(String, String)>,
    agents: Vec<RunAgent>,
    running: bool,
    failed_step: Option<&str>,
) -> Vec<RunStep> {
    let mut steps: Vec<RunStep> = Vec::new();
    let mut add = |title: &str, detail: &str, declared: bool| {
        if !steps.iter().any(|s| s.title == title) {
            steps.push(RunStep {
                title: title.to_owned(),
                detail: detail.to_owned(),
                declared,
                state: RunStepState::Pending,
                started_at_ms: None,
                ended_at_ms: None,
                agents: Vec::new(),
            });
        }
    };
    for (title, detail) in &declared {
        add(title, detail, true);
    }
    for a in &agents {
        add(&a.step, "", false);
    }
    for a in agents {
        if let Some(s) = steps.iter_mut().find(|s| s.title == a.step) {
            s.agents.push(a);
        }
    }
    for s in &mut steps {
        let open = s.agents.iter().any(|a| a.state != RunAgentState::Done);
        s.started_at_ms = s.agents.iter().filter_map(|a| a.started_at_ms).min();
        s.ended_at_ms = if open || s.agents.is_empty() {
            None
        } else {
            s.agents.iter().filter_map(|a| a.ended_at_ms).max()
        };
        s.state = match () {
            _ if s.agents.is_empty() => RunStepState::Pending,
            _ if failed_step == Some(s.title.as_str()) => RunStepState::Failed,
            _ if open && running => RunStepState::Running,
            _ if open => RunStepState::Stopped,
            _ => RunStepState::Done,
        };
    }
    steps
}

/// `workflow_run_detail` for the run `session_uuid`/`run_id` of any project dir, if it exists.
pub(crate) fn run_detail(
    home: &Path,
    projects: &[Arc<ProjectConfig>],
    workflows: &[WorkflowInfo],
    now: SystemTime,
    cache: &mut Cache,
    (session_uuid, run_id): (&str, &str),
) -> Option<WorkflowRunDetail> {
    let slug_dir = dirs(&home.join(".claude/projects"))
        .into_iter()
        .find(|d| d.join(session_uuid).join("subagents/workflows").join(run_id).is_dir())?;
    let at = RunAt { slug_dir: &slug_dir, uuid: session_uuid, id: run_id };
    let (fin_m, last) = at.activity();
    let ((workflow, run), info) = scan_one(home, projects, cache, &at, fin_m, last.unwrap_or(now));
    let sess = at.sess();
    let run_dir = at.dir();
    let fin = read_json(&sess.join("workflows").join(format!("{run_id}.json"))).filter(Value::is_object);
    let get = |k: &str| fin.as_ref().and_then(|f| f.get(k));
    let running = info.status.is_none();
    let progress = |id: &str| {
        get("workflowProgress")?.as_array()?.iter().find(|p| {
            p.get("type").and_then(Value::as_str) == Some("workflow_agent")
                && p.get("agentId").and_then(Value::as_str) == Some(id)
        })
    };
    let agents: Vec<RunAgent> =
        info.agents.iter().map(|a| run_agent(cache, &run_dir, a, running, progress(&a.id))).collect();
    let args = get("args").cloned().or_else(|| cache.launches.get(run_id)?.args.clone());
    let facts: Facts = collect(
        args.as_ref().and_then(args_value).as_ref(),
        Some(run.started_at_ms),
        &info.agents,
        |a| agents.iter().find(|x| x.id == a.id)?.ended_at_ms,
        info.ret.as_deref(),
        run.ended_at_ms,
    );
    let declared = declared_steps(&sess, run_id, fin.as_ref());
    let script = script_copy(&sess, run_id).map(|(_, path)| path);
    let steerable =
        script.as_ref().and_then(|p| std::fs::read_to_string(p).ok()).is_some_and(|src| parse_steer(&src));
    let step_of = |a: &Agent| if a.phase.is_empty() { OTHER.to_owned() } else { a.phase.clone() };
    let failed_step = (run.outcome == RunOutcome::Failed)
        .then(|| {
            let named = facts
                .returned()
                .filter_map(|f| match f {
                    Fact::Failure { step, .. } => step.clone(),
                    _ => None,
                })
                .last();
            let known = |t: &String| {
                declared.iter().any(|(d, _)| d == t) || info.agents.iter().any(|a| &step_of(a) == t)
            };
            named.filter(known).or_else(|| info.agents.iter().rev().find(|a| a.started).map(step_of))
        })
        .flatten();
    let steps = run_steps(declared, agents, running, failed_step.as_deref());
    let name = workflow.unwrap_or_default();
    let titles = phase_titles(workflows, &name);
    let num = |k: &str| get(k).and_then(Value::as_u64);
    Some(WorkflowRunDetail {
        error: run.error.clone(),
        run: recent_row(name, titles, run),
        args: args.and_then(|a| match a {
            Value::String(s) => Some(truncate(&s, ARGS_CHARS)),
            Value::Null => None,
            v => Some(truncate(&serde_json::to_string_pretty(&v).unwrap_or_default(), ARGS_CHARS)),
        }),
        steps,
        facts: facts.list,
        ignored_facts: facts.ignored,
        result: info.ret.as_deref().and_then(|r| preview(r, RESULT_CHARS)),
        logs: get("logs")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|l| l.as_str().map(str::to_owned))
            .collect(),
        total_tokens: num("totalTokens"),
        total_tool_calls: num("totalToolCalls"),
        duration_ms: num("durationMs"),
        changed: None,
        script: script.map(|p| p.to_string_lossy().into_owned()),
        steerable,
    })
}

/// The `*.js` workflows: home, then each repo; one per name, the first file found.
pub(crate) fn js_workflows(home: &Path, repos: &[PathBuf]) -> Vec<WorkflowInfo> {
    let mut out = Vec::new();
    scan(&home.join(".claude/workflows"), WorkflowSource::Home, &mut out);
    for repo in repos.iter().filter(|r| *r != home) {
        scan(&repo.join(".claude/workflows"), WorkflowSource::Repo, &mut out);
    }
    out
}

/// The board of `want` (else the workflow of the newest run, else the first listed).
pub(crate) fn build(
    workflows: Vec<WorkflowInfo>,
    want: Option<String>,
    scanned: Vec<Scanned>,
) -> WorkflowBoard {
    let listed = |n: &str| workflows.iter().any(|w| w.name == n);
    let name = want.filter(|n| listed(n)).or_else(|| {
        let newest = scanned.iter().filter(|(w, _)| w.as_deref().is_some_and(listed));
        newest.max_by_key(|(_, r)| r.last_activity_ms).and_then(|(w, _)| w.clone())
    });
    let Some(info) =
        name.as_ref().and_then(|n| workflows.iter().find(|w| &w.name == n)).or(workflows.first())
    else {
        return WorkflowBoard {
            workflows,
            workflow: None,
            description: String::new(),
            declared: false,
            phases: vec![],
            runs: vec![],
        };
    };
    let (name, description) = (info.name.clone(), info.description.clone());
    let declared = info.path.as_deref().and_then(|p| parse_phases(&std::fs::read_to_string(p).ok()?));
    // A title twice in `meta.phases` is one column (lanes are keyed by title).
    let mut phases: Vec<WorkflowBoardPhase> = Vec::new();
    for (title, detail) in declared.iter().flatten() {
        if !phases.iter().any(|p| &p.title == title) {
            phases.push(WorkflowBoardPhase { title: title.clone(), detail: detail.clone(), declared: true });
        }
    }

    let mut mine: Vec<WorkflowBoardRun> =
        scanned.into_iter().filter(|(w, _)| w.as_deref() == Some(&name)).map(|(_, r)| r).collect();
    mine.sort_by_key(|r| r.started_at_ms);
    // One card per project and ticket: the newest start (a killed run a resume replaced goes).
    let mut runs: Vec<(String, WorkflowBoardRun)> = Vec::new();
    for r in mine {
        let key = ticket_slot(&r);
        match runs.iter_mut().find(|(k, _)| !key.is_empty() && *k == key) {
            Some(slot) => slot.1 = r,
            None => runs.push((key, r)),
        }
    }
    let mut runs: Vec<WorkflowBoardRun> = runs.into_iter().map(|(_, r)| r).collect();
    for r in &mut runs {
        if r.phase.is_empty() {
            r.phase = phases.first().map_or(OTHER, |p| &p.title).to_owned();
        }
        if !phases.iter().any(|p| p.title == r.phase) {
            phases.push(WorkflowBoardPhase {
                title: r.phase.clone(),
                detail: String::new(),
                declared: false,
            });
        }
    }
    WorkflowBoard { workflows, workflow: Some(name), description, declared: declared.is_some(), phases, runs }
}

/// A run's project and ticket, empty when it names none.
fn ticket_slot(r: &WorkflowBoardRun) -> String {
    r.ticket_key
        .as_ref()
        .map(|t| {
            let project = r.project_id.as_ref().map(|p| p.to_string()).or_else(|| r.project.clone());
            format!("{}#{t}", project.unwrap_or_default().to_lowercase())
        })
        .unwrap_or_default()
}

/// `workflow_runs_recent`: every scanned run that names its workflow, with that workflow's phase titles. As `build`, a run a newer run of its workflow, project and ticket replaced is not listed.
pub(crate) fn recent_runs(workflows: &[WorkflowInfo], scanned: Vec<Scanned>) -> Vec<WorkflowRecentRun> {
    let mut titles: HashMap<String, Vec<String>> = HashMap::new();
    let mut newest: HashMap<(String, String), _> = HashMap::new();
    for (workflow, run) in &scanned {
        let (Some(w), slot) = (workflow, ticket_slot(run)) else { continue };
        if !slot.is_empty() {
            let at = newest.entry((w.clone(), slot)).or_insert(run.started_at_ms);
            *at = (*at).max(run.started_at_ms);
        }
    }
    scanned
        .into_iter()
        .filter_map(|(workflow, run)| {
            let workflow = workflow?;
            let slot = ticket_slot(&run);
            if newest.get(&(workflow.clone(), slot)).is_some_and(|at| *at > run.started_at_ms) {
                return None;
            }
            let phases =
                titles.entry(workflow.clone()).or_insert_with(|| phase_titles(workflows, &workflow)).clone();
            Some(recent_row(workflow, phases, run))
        })
        .collect()
}

fn recent_row(workflow: String, phases: Vec<String>, mut run: WorkflowBoardRun) -> WorkflowRecentRun {
    // As `build`: no agent started yet reads as the first declared phase.
    if run.phase.is_empty() {
        run.phase = phases.first().map_or(OTHER, String::as_str).to_owned();
    }
    WorkflowRecentRun { workflow, phases, run }
}

/// The `meta.phases` titles of the listed workflow `name`, each once (as `build`'s columns).
fn phase_titles(workflows: &[WorkflowInfo], name: &str) -> Vec<String> {
    let path = workflows.iter().find(|w| w.name == name).and_then(|w| w.path.as_deref());
    let declared = path.and_then(|p| parse_phases(&std::fs::read_to_string(p).ok()?)).unwrap_or_default();
    let mut out: Vec<String> = Vec::new();
    for (title, _) in declared {
        if !out.contains(&title) {
            out.push(title);
        }
    }
    out
}

impl Core {
    /// `workflow_board`: see the module doc. Blocking reads run off the async workers.
    pub async fn workflow_board(&self, workflow: Option<String>) -> Result<WorkflowBoard, KeltaError> {
        let home = self.home_dir();
        let projects = self.cfg.projects();
        let repos: Vec<PathBuf> = projects.iter().map(|p| self.project_cwd(&p.id, None)).collect();
        let cache = Arc::clone(&self.board);
        let mut board = self
            .rt
            .blocking(move || {
                let workflows = js_workflows(&home, &repos);
                let scanned = scan_runs(&home, &projects, SystemTime::now(), &mut cache.lock());
                build(workflows, workflow, scanned)
            })
            .await;
        self.link_tickets(board.runs.iter_mut()).await;
        Ok(board)
    }

    /// `workflow_runs_recent` (#598): the runs of the last 24 h of every workflow, each with its phase titles.
    pub async fn workflow_runs_recent(&self) -> Result<Vec<WorkflowRecentRun>, KeltaError> {
        let home = self.home_dir();
        let projects = self.cfg.projects();
        let repos: Vec<PathBuf> = projects.iter().map(|p| self.project_cwd(&p.id, None)).collect();
        let cache = Arc::clone(&self.board);
        let mut runs = self
            .rt
            .blocking(move || {
                let workflows = js_workflows(&home, &repos);
                recent_runs(&workflows, scan_runs(&home, &projects, SystemTime::now(), &mut cache.lock()))
            })
            .await;
        self.link_tickets(runs.iter_mut().map(|r| &mut r.run)).await;
        let mut open = Vec::with_capacity(runs.len());
        for r in runs {
            if !(r.run.outcome == RunOutcome::Failed && self.ticket_is_done(&r.run).await) {
                open.push(r);
            }
        }
        Ok(open)
    }

    /// `workflow_run_detail`: one run read on demand, whatever its session and age. Blocking reads run off the async workers.
    pub async fn workflow_run_detail(
        &self,
        session_uuid: String,
        run_id: String,
    ) -> Result<WorkflowRunDetail, KeltaError> {
        if !safe_id(&session_uuid) || !safe_id(&run_id) {
            return Err(KeltaError::invalid("invalid workflow run id"));
        }
        let home = self.home_dir();
        let projects = self.cfg.projects();
        let repos: Vec<PathBuf> = projects.iter().map(|p| self.project_cwd(&p.id, None)).collect();
        let cache = Arc::clone(&self.board);
        let (uuid, id) = (session_uuid, run_id.clone());
        let found = self
            .rt
            .blocking(move || {
                let workflows = js_workflows(&home, &repos);
                let now = SystemTime::now();
                run_detail(&home, &projects, &workflows, now, &mut cache.lock(), (&uuid, &id))
            })
            .await;
        let mut detail = found.ok_or_else(|| KeltaError::not_found(format!("workflow run {run_id}")))?;
        self.link_tickets(std::iter::once(&mut detail.run.run)).await;
        detail.changed = self.run_changes(&detail).await;
        Ok(detail)
    }

    async fn run_changes(&self, detail: &WorkflowRunDetail) -> Option<RunChanges> {
        let path = detail.facts.iter().rev().find_map(|f| match &f.fact {
            Fact::Worktree { path: Some(p), .. } => Some(PathBuf::from(p)),
            _ => None,
        })?;
        if !path.is_dir() {
            return None;
        }
        let repo = detail
            .run
            .run
            .project_id
            .as_ref()
            .and_then(|id| self.cfg.project(id))
            .and_then(|p| p.repos.iter().find(|r| r.primary).or_else(|| p.repos.first()).cloned());
        let mut bases = repo.map(|r| vec![format!("{}/{}", r.remote, r.base), r.base]).unwrap_or_default();
        bases.push("origin/HEAD".to_owned());
        for base in bases {
            if kelta_work::git::ref_exists(&path, &base).await.unwrap_or(false) {
                let (files, insertions, deletions) = kelta_work::git::diffstat(&path, &base).await.ok()?;
                return Some(RunChanges { files, insertions, deletions });
            }
        }
        None
    }

    async fn ticket_is_done(&self, r: &WorkflowBoardRun) -> bool {
        let Some(t) = &r.ticket else { return false };
        self.tracker_find(&t.key, Some(&t.account))
            .await
            .is_some_and(|i| i.ticket.status.category == StatusCategory::Done)
    }

    /// Each run's tracker ticket, cached per run id in `self.board` (a miss too).
    async fn link_tickets(&self, runs: impl Iterator<Item = &mut WorkflowBoardRun>) {
        for r in runs {
            if r.project_id.is_none() || r.ticket_key.is_none() {
                continue;
            }
            let cached = self.board.lock().tickets.get(&r.run_id).cloned();
            r.ticket = match cached {
                Some(t) => t,
                None => {
                    let t = self.board_ticket(r).await;
                    // shortcut: a miss is cached until restart (spec), a cold tracker at first view hides the Ticket link; re-try misses if it bites
                    self.board.lock().tickets.insert(r.run_id.clone(), t.clone());
                    t
                }
            };
        }
    }

    /// The tracker ticket of a run: its `subject` key.
    async fn board_ticket(&self, r: &WorkflowBoardRun) -> Option<TicketRef> {
        Some(self.tracker_find(r.ticket_key.as_ref()?, None).await?.ticket.r#ref)
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use kelta_proto::codehost::PrState;
    use kelta_proto::ids::{AccountId, ProjectId};
    use kelta_proto::model::{FactSource, RunCommand};
    use kelta_proto::settings::{CodeHostBinding, RepoConfig};
    use serde_json::json;

    use super::*;

    fn put(p: &Path, text: &str) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    fn old(p: &Path) {
        let t = SystemTime::now() - Duration::from_secs(25 * 3600);
        fs::File::options().write(true).open(p).unwrap().set_modified(t).unwrap();
    }

    const PHASES: [&str; 7] = ["Triage", "Spec", "Code", "Review", "PR", "Merge", "Deploy"];

    fn script(home: &Path) {
        let ph: Vec<String> = PHASES.iter().map(|p| format!("{{ title: '{p}', detail: 'd {p}' }}")).collect();
        put(
            &home.join(".claude/workflows/ticket-pass.js"),
            &format!(
                "export const meta = {{ name: 'ticket-pass', description: 'one ticket', phases: [{}] }};",
                ph.join(",")
            ),
        );
        put(&home.join(".claude/workflows/other.js"), "export const meta = { name: 'other' };");
    }

    fn started(id: &str, label: &str, phase: &str) -> String {
        format!("{{\"type\":\"started\",\"agentId\":\"{id}\",\"label\":\"{label}\",\"phase\":\"{phase}\"}}\n")
    }

    fn result(id: &str) -> String {
        format!("{{\"type\":\"result\",\"agentId\":\"{id}\"}}\n")
    }

    fn result_of(id: &str, value: &Value) -> String {
        format!("{{\"type\":\"result\",\"agentId\":\"{id}\",\"result\":{value}}}\n")
    }

    /// `"kelta":{...}` holding `facts`.
    fn kelta(facts: Value) -> String {
        format!("\"kelta\":{}", json!({"v": 1, "facts": facts}))
    }

    fn subject(key: &str) -> String {
        format!("{{\"kind\":\"subject\",\"key\":\"{key}\"}}")
    }

    /// A final record with a subject in its args.
    fn fin_of(workflow: &str, rest: &str, subject_key: Option<&str>) -> String {
        let args = match subject_key {
            Some(k) => format!(
                ",\"args\":{{{}}}",
                kelta(json!([serde_json::from_str::<Value>(&subject(k)).unwrap()]))
            ),
            None => String::new(),
        };
        format!("{{\"workflowName\":\"{workflow}\",{rest}{args}}}")
    }

    /// A run dir with its journal, and its final record when `fin` is given.
    fn run(sess: &Path, id: &str, journal: &str, fin: Option<&str>) {
        put(&sess.join("subagents/workflows").join(id).join("journal.jsonl"), journal);
        if let Some(f) = fin {
            put(&sess.join("workflows").join(format!("{id}.json")), f);
        }
    }

    fn scan_all(home: &Path, cache: &mut Cache) -> Vec<Scanned> {
        scan_runs(home, &[], SystemTime::now(), cache)
    }

    fn row(got: &[Scanned], id: &str) -> WorkflowBoardRun {
        got.iter().find(|(_, r)| r.run_id == id).unwrap().1.clone()
    }

    fn agents_of(dir: &Path, journal: &str) -> Vec<Agent> {
        put(&dir.join("journal.jsonl"), journal);
        read_agents(dir)
    }

    #[test]
    fn board_lists_recent_runs_of_the_workflow() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        script(home);
        let slug_dir = home.join(".claude/projects/-u-kelta");
        let sess = slug_dir.join("s1");
        let a = started("a1", "triage-x", "Triage") + &result("a1") + &started("a2", "spec-x", "Spec");
        run(&sess, "wf_a", &a, None);
        let args = format!(
            "{{{}}}",
            kelta(json!([{"kind":"subject","key":"kelta#552","title":"New UI","project":"kelta"}]))
        );
        let tu = json!({"type":"assistant","message":{"content":[{"type":"tool_use","id":"tu1","name":"Workflow",
            "input":{"name":"ticket-pass","args":args}}]}});
        let tr = json!({"timestamp":"2026-12-06T10:00:00Z","message":{"content":[{"type":"tool_result","tool_use_id":"tu1","content":"launched"}]},
            "toolUseResult":{"runId":"wf_a","workflowName":"ticket-pass"}});
        put(&slug_dir.join("s1.jsonl"), &format!("{tu}\n{tr}\n"));
        let b = started("b1", "deploy-x", "Deploy");
        let b_fin = fin_of(
            "ticket-pass",
            r#""status":"completed","startTime":2000,"durationMs":9"#,
            Some("kelta#560"),
        );
        run(&sess, "wf_b", &b, Some(&b_fin));
        let c = |s: &str| {
            fin_of(
                "ticket-pass",
                &format!(r#""status":"{s}","startTime":{}"#, if s == "killed" { 1000 } else { 3000 }),
                Some("kelta#563"),
            )
        };
        run(&sess, "wf_c1", &started("c1", "code-x", "Code"), Some(&c("killed")));
        run(&sess, "wf_c2", &started("c2", "code-x", "Code"), Some(&c("completed")));
        run(
            &sess,
            "wf_d",
            &started("d1", "x", "Code"),
            Some(&fin_of("ticket-pass", r#""status":"completed""#, None)),
        );
        old(&sess.join("subagents/workflows/wf_d/journal.jsonl"));
        old(&sess.join("workflows/wf_d.json"));
        run(
            &sess,
            "wf_e",
            &started("e1", "x", "Build"),
            Some(&fin_of("other", r#""status":"completed""#, None)),
        );

        let mut cache = Cache::default();
        let scanned = scan_all(home, &mut cache);
        let board = build(js_workflows(home, &[]), Some("ticket-pass".into()), scanned.clone());
        let mut ids: Vec<_> = board.runs.iter().map(|r| r.run_id.as_str()).collect();
        ids.sort();
        assert_eq!(ids, ["wf_a", "wf_b", "wf_c2"]);
        assert!(board.declared);
        assert_eq!(board.phases.len(), 7);
        let a = board.runs.iter().find(|r| r.run_id == "wf_a").unwrap();
        assert_eq!(
            (
                a.phase.as_str(),
                a.status.as_deref(),
                a.agent.as_deref(),
                a.ticket_key.as_deref(),
                a.title.as_deref()
            ),
            ("Spec", None, Some("spec-x"), Some("kelta#552"), Some("New UI"))
        );
        assert_eq!(
            (a.outcome, a.project.as_deref(), a.started_at_ms),
            (RunOutcome::Running, Some("kelta"), 1_796_551_200_000)
        );
        let b = board.runs.iter().find(|r| r.run_id == "wf_b").unwrap();
        assert_eq!(
            (b.phase.as_str(), b.status.as_deref(), b.outcome, b.duration_ms),
            ("Deploy", Some("completed"), RunOutcome::Done, Some(9))
        );
        let board = build(js_workflows(home, &[]), None, scanned);
        assert_eq!(board.workflow.as_deref(), Some("other"));
        assert!(!board.declared);
    }

    #[test]
    fn recent_drops_a_run_a_newer_run_of_its_subject_replaced() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        script(home);
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let fin = |key: Option<&str>, start: u32| {
            fin_of("ticket-pass", &format!(r#""status":"completed","startTime":{start}"#), key)
        };
        let code = || started("x", "code-x", "Code");
        run(&sess, "wf_old", &code(), Some(&fin(Some("A-7"), 1000)));
        run(&sess, "wf_new", &code(), Some(&fin(Some("A-7"), 2000)));
        run(&sess, "wf_other", &code(), Some(&fin(Some("A-8"), 500)));
        run(&sess, "wf_none", &code(), Some(&fin(None, 1)));
        run(&sess, "wf_none2", &code(), Some(&fin(None, 2)));

        let got = recent_runs(&js_workflows(home, &[]), scan_all(home, &mut Cache::default()));
        let mut ids: Vec<_> = got.iter().map(|r| r.run.run_id.as_str()).collect();
        ids.sort();
        assert_eq!(ids, ["wf_new", "wf_none", "wf_none2", "wf_other"]);
    }

    #[test]
    fn recent_lists_runs_of_every_workflow() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        script(home);
        put(
            &home.join(".claude/workflows/dup.js"),
            "export const meta = { name: 'dup', phases: [{ title: 'A' }, { title: 'A' }, { title: 'B' }] };",
        );
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let fin = |w: &str| format!("{{\"workflowName\":\"{w}\",\"status\":\"completed\"}}");
        run(&sess, "wf_a", &started("a1", "x", "Code"), Some(&fin("ticket-pass")));
        run(&sess, "wf_b", &started("b1", "x", "B"), Some(&fin("dup")));
        run(&sess, "wf_old", &started("o1", "x", "Code"), Some(&fin("ticket-pass")));
        old(&sess.join("subagents/workflows/wf_old/journal.jsonl"));
        old(&sess.join("workflows/wf_old.json"));
        run(&sess, "wf_n", &started("n1", "x", "Code"), None);

        let got = recent_runs(&js_workflows(home, &[]), scan_all(home, &mut Cache::default()));
        let mut ids: Vec<_> = got.iter().map(|r| (r.run.run_id.as_str(), r.workflow.as_str())).collect();
        ids.sort();
        assert_eq!(ids, [("wf_a", "ticket-pass"), ("wf_b", "dup")]);
        let of = |id: &str| got.iter().find(|r| r.run.run_id == id).unwrap();
        assert_eq!(of("wf_a").phases, PHASES.map(String::from));
        assert_eq!(of("wf_b").phases, ["A", "B"]);
    }

    #[test]
    fn current_phase_is_the_last_started_agent() {
        let tmp = tempfile::tempdir().unwrap();
        let cur = |j: &str| current(&agents_of(tmp.path(), j));
        let pr = started("p", "pr-x", "PR") + &result("p");
        assert_eq!(cur(&pr), (Some("PR".into()), Some("pr-x".into())));
        assert_eq!(
            cur(&(pr.clone() + &started("m", "merge-x", "Merge"))),
            (Some("Merge".into()), Some("merge-x".into()))
        );
        let back = started("r", "review-x", "Review") + &started("c", "code-x", "Code");
        assert_eq!(cur(&back).0, Some("Code".into()));
        assert_eq!(cur(&result("z")), (None, None));
        assert_eq!(cur(&started("o", "", "")), (Some(OTHER.into()), Some("o".into())));
    }

    #[test]
    fn undeclared_phases_trail() {
        let tmp = tempfile::tempdir().unwrap();
        script(tmp.path());
        let run = |phase: &str| WorkflowBoardRun {
            run_id: "wf_x".into(),
            session_uuid: "s".into(),
            phase: phase.into(),
            agent: None,
            started_at_ms: 1,
            last_activity_ms: 1,
            ended_at_ms: None,
            duration_ms: None,
            status: None,
            outcome: RunOutcome::Running,
            error: None,
            ticket_key: None,
            title: None,
            pr: None,
            project: None,
            project_id: None,
            ticket: None,
            review: None,
        };
        let board = |name: &str, phase: &str| {
            build(js_workflows(tmp.path(), &[]), Some(name.into()), vec![(Some(name.into()), run(phase))])
        };
        let b = board("ticket-pass", "Hotfix");
        let titles: Vec<_> = b.phases.iter().map(|p| (p.title.as_str(), p.declared)).collect();
        assert_eq!(titles[7], ("Hotfix", false));
        assert_eq!(titles.len(), 8);
        let b = board("other", "Build");
        assert_eq!((b.declared, b.phases.len(), b.phases[0].title.as_str()), (false, 1, "Build"));
        put(
            &tmp.path().join(".claude/workflows/dup.js"),
            "export const meta = { name: 'dup', phases: [{ title: 'A' }, { title: 'A' }, { title: 'B' }] };",
        );
        assert_eq!(board("dup", "A").phases.len(), 2);
        assert_eq!(board("ticket-pass", "").runs[0].phase, "Triage");
    }

    #[test]
    fn a_run_without_facts_has_no_ticket_review_or_result_reading() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let fin = r#"{"workflowName":"w","status":"completed","args":{"project":"kelta","ticket":{"number":552,"key":"K-1","title":"T"}},"result":{"status":"blocked","pr":12}}"#;
        run(&sess, "wf_a", &started("t", "triage-x#552", "Triage"), Some(fin));
        let r = row(&scan_all(home, &mut Cache::default()), "wf_a");
        assert_eq!(
            (r.ticket_key, r.title, r.pr, r.review, r.project, r.outcome, r.error),
            (None, None, None, None, None, RunOutcome::Done, None)
        );
    }

    #[test]
    fn outcome_comes_from_the_status_and_the_returned_facts() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let ret = |facts: Value| format!(r#""status":"completed","result":{{{}}}"#, kelta(facts));
        let question = json!([{"kind":"question","text":"which?"}]);
        let failure = json!([{"kind":"failure","reason":"gate red"}]);
        let both = json!([{"kind":"failure","reason":"gate red"},{"kind":"question","text":"retry?"}]);
        let cases = [
            (ret(question), RunOutcome::NeedsYou),
            (ret(failure), RunOutcome::Failed),
            (ret(both), RunOutcome::NeedsYou),
            (r#""status":"completed","result":{"status":"merge-failed"}"#.to_owned(), RunOutcome::Done),
            (r#""status":"completed""#.to_owned(), RunOutcome::Done),
            (r#""status":"killed""#.to_owned(), RunOutcome::Stopped),
            (r#""status":"error""#.to_owned(), RunOutcome::Failed),
        ];
        for (i, (rest, want)) in cases.iter().enumerate() {
            let id = format!("wf_{i}");
            run(&sess, &id, &started("t", "x", "Code"), Some(&format!("{{\"workflowName\":\"w\",{rest}}}")));
            assert_eq!(row(&scan_all(home, &mut Cache::default()), &id).outcome, *want, "{rest}");
        }
        run(&sess, "wf_live", &started("t", "x", "Code"), None);
        assert_eq!(row(&scan_all(home, &mut Cache::default()), "wf_live").outcome, RunOutcome::Running);
        let mid = result_of(
            "t",
            &json!({"kelta": {"facts": [{"kind":"question","text":"q"},{"kind":"failure","reason":"r"}]}}),
        );
        run(
            &sess,
            "wf_mid",
            &(started("t", "x", "Code") + &mid),
            Some(r#"{"workflowName":"w","status":"completed"}"#),
        );
        assert_eq!(row(&scan_all(home, &mut Cache::default()), "wf_mid").outcome, RunOutcome::Done);
    }

    #[test]
    fn failed_run_carries_its_error_line_else_the_returned_failure() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let failed = "{\"workflowName\":\"w\",\"status\":\"failed\",\"error\":\"Error: gate failed: 2 tests\\n    at x (y.js:1:2)\"}";
        run(&sess, "wf_f", &started("t", "x", "Code"), Some(failed));
        run(
            &sess,
            "wf_ok",
            &started("t", "x", "Code"),
            Some("{\"workflowName\":\"w\",\"status\":\"completed\"}"),
        );
        let returned = format!(
            "{{\"workflowName\":\"w\",\"status\":\"completed\",\"result\":{{{}}}}}",
            kelta(json!([{"kind":"failure","reason":"first"},{"kind":"failure","reason":"CI red"}]))
        );
        run(&sess, "wf_r", &started("t", "x", "Code"), Some(&returned));
        let got = scan_all(home, &mut Cache::default());
        let err = |id: &str| row(&got, id).error;
        assert_eq!(err("wf_f").as_deref(), Some("gate failed: 2 tests"));
        assert_eq!(err("wf_ok"), None);
        assert_eq!(err("wf_r").as_deref(), Some("CI red"));
    }

    #[test]
    fn transcript_is_read_from_its_last_offset() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let slug_dir = home.join(".claude/projects/-u-kelta");
        let sess = slug_dir.join("s1");
        let transcript = slug_dir.join("s1.jsonl");
        let launch = |tu: &str, run: &str, key: &str| {
            let args = format!("{{{}}}", kelta(json!([{"kind":"subject","key":key}])));
            let u = json!({"message":{"content":[{"type":"tool_use","id":tu,"name":"Workflow","input":{"name":"w","args":args}}]}});
            let r = json!({"message":{"content":[{"type":"tool_result","tool_use_id":tu,"content":"x"}]},"toolUseResult":{"runId":run}});
            format!("{u}\n{r}\n")
        };
        put(&transcript, &launch("t1", "wf_a", "K-1"));
        run(&sess, "wf_a", &started("a", "a", "Code"), None);
        let mut cache = Cache::default();
        assert_eq!(scan_all(home, &mut cache)[0].1.ticket_key.as_deref(), Some("K-1"));
        let more = launch("t2", "wf_f", "K-7");
        fs::write(&transcript, fs::read_to_string(&transcript).unwrap() + &more).unwrap();
        run(&sess, "wf_f", &started("f", "f", "Code"), None);
        let got = scan_all(home, &mut cache);
        let f = got.iter().find(|(_, r)| r.run_id == "wf_f").unwrap();
        assert_eq!((f.0.as_deref(), f.1.ticket_key.as_deref()), (Some("w"), Some("K-7")));
        assert_eq!(cache.transcripts[&transcript].offset, fs::metadata(&transcript).unwrap().len());
    }

    #[test]
    fn review_urls_parse_for_every_code_host() {
        assert_eq!(review_parts("https://github.com/acme/shop/pull/7"), Some(("acme/shop".into(), 7)));
        assert_eq!(
            review_parts("https://github.com/acme/shop/pull/7/files?x=1#a"),
            Some(("acme/shop".into(), 7))
        );
        assert_eq!(
            review_parts("https://gitlab.com/grp/sub/app/-/merge_requests/12"),
            Some(("grp/sub/app".into(), 12))
        );
        assert_eq!(review_parts("https://git.example/acme/shop/pulls/12"), Some(("acme/shop".into(), 12)));
        assert_eq!(
            review_parts("https://bitbucket.org/ws/repo/pull-requests/3"),
            Some(("ws/repo".into(), 3))
        );
        assert_eq!(review_parts("https://github.com/acme/shop/issues/7"), None);
        assert_eq!(review_parts("https://github.com/acme/shop/pull/x"), None);
        assert_eq!(review_parts("https://github.com/pull/7"), None);
    }

    #[test]
    fn project_and_review_resolve_from_the_subject_the_pr_or_the_claude_dir_slug() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let cfg = |id: &str, name: &str, path: &str, host: Option<&str>| {
            Arc::new(ProjectConfig {
                id: ProjectId::new(id),
                name: name.into(),
                repos: vec![
                    RepoConfig { id: "docs".into(), path: "~/elsewhere".into(), ..Default::default() },
                    RepoConfig {
                        id: "app".into(),
                        path: path.into(),
                        primary: true,
                        code_host: host
                            .map(|r| CodeHostBinding { account: AccountId::new("gh"), repo: r.into() }),
                        ..Default::default()
                    },
                ],
                ..Default::default()
            })
        };
        let projects =
            [cfg("shop", "Shop", "~/code/my_app.x", Some("acme/shop")), cfg("bare", "", "~/bare", None)];
        let slug_dir = home.join(".claude/projects").join(slug(&home.join("code/my_app.x")));
        let other_dir = home.join(".claude/projects/-elsewhere-else");
        let fin = |subject_project: Option<&str>, pr: Option<&str>| {
            let mut facts = vec![json!({"kind":"subject","key":"K-1","project": subject_project})];
            if let Some(u) = pr {
                facts.push(json!({"kind":"pr","url":u,"state":"open"}));
            }
            format!(r#"{{"workflowName":"w","status":"completed","args":{{{}}}}}"#, kelta(json!(facts)))
        };
        let gh = "https://github.com/Acme/Shop/pull/7";
        run(&other_dir.join("s"), "wf_a", &started("a", "x", "Code"), Some(&fin(Some("SHOP"), Some(gh))));
        run(&slug_dir.join("s"), "wf_b", &started("b", "x", "Code"), Some(&fin(None, None)));
        run(&other_dir.join("s"), "wf_c", &started("c", "x", "Code"), Some(&fin(Some("Ghost"), Some(gh))));
        run(&other_dir.join("s"), "wf_d", &started("d", "x", "Code"), Some(&fin(Some("bare"), Some(gh))));
        run(
            &other_dir.join("s"),
            "wf_e",
            &started("e", "x", "Code"),
            Some(&fin(Some("shop"), Some("https://github.com/acme/other/pull/7"))),
        );
        run(
            &other_dir.join("s"),
            "wf_f",
            &started("f", "x", "Code"),
            Some(&fin(Some("shop"), Some("https://gitlab.com/acme/shop/-/merge_requests/9"))),
        );
        let got = scan_runs(home, &projects, SystemTime::now(), &mut Cache::default());
        let shop = ProjectId::new("shop");
        let review = |n| ReviewRef { account: AccountId::new("gh"), repo: "acme/shop".into(), number: n };
        let (a, b, c, d, e, f) = (
            row(&got, "wf_a"),
            row(&got, "wf_b"),
            row(&got, "wf_c"),
            row(&got, "wf_d"),
            row(&got, "wf_e"),
            row(&got, "wf_f"),
        );
        assert_eq!(
            (a.project.as_deref(), a.project_id.as_ref(), a.review.as_ref()),
            (Some("Shop"), Some(&shop), Some(&review(7)))
        );
        assert_eq!(a.pr.as_ref().map(|p| p.state), Some(Some(PrState::Open)));
        assert_eq!(
            (b.project.as_deref(), b.project_id.as_ref(), b.review.as_ref()),
            (Some("Shop"), Some(&shop), None)
        );
        assert_eq!((c.project.as_deref(), c.project_id.as_ref()), (Some("Ghost"), None));
        assert_eq!(c.review, Some(review(7)), "a review does not depend on the run's project");
        assert_eq!(
            (d.project.as_deref(), d.project_id.as_ref().map(ProjectId::as_str)),
            (Some("bare"), Some("bare"))
        );
        assert_eq!(e.review, None);
        assert_eq!(f.review, Some(review(9)));
    }

    fn transcript(dir: &Path, agent: &str, lines: &[Value]) {
        let text: Vec<String> = lines.iter().map(Value::to_string).collect();
        put(&dir.join(format!("agent-{agent}.jsonl")), &(text.join("\n") + "\n"));
    }

    fn ts(sec: u64) -> String {
        format!("2026-12-06T10:00:{sec:02}Z")
    }

    const T0: u64 = 1_796_551_200_000;

    fn bash(sec: u64, id: &str, command: &str) -> Value {
        json!({"type":"assistant","timestamp":ts(sec),"message":{"content":[{"type":"tool_use","id":id,"name":"Bash","input":{"command":command}}]}})
    }

    fn bash_result(sec: u64, id: &str, error: bool) -> Value {
        json!({"type":"user","timestamp":ts(sec),"message":{"content":[{"type":"tool_result","tool_use_id":id,"is_error":error,"content":"x"}]}})
    }

    fn detail(home: &Path, projects: &[Arc<ProjectConfig>], run_id: &str) -> Option<WorkflowRunDetail> {
        run_detail(
            home,
            projects,
            &js_workflows(home, &[]),
            SystemTime::now(),
            &mut Cache::default(),
            ("s1", run_id),
        )
    }

    #[test]
    fn a_live_run_detail_has_declared_steps_agents_commands_and_facts() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        script(home);
        let slug_dir = home.join(".claude/projects/-u-kelta");
        let sess = slug_dir.join("s1");
        let dir = sess.join("subagents/workflows/wf_a");
        put(
            &sess.join("workflows/scripts/ticket-pass-wf_a.js"),
            "export const meta = { name: 'ticket-pass', phases: [{ title: 'Triage', detail: 'sort it' }, { title: 'Spec' }, { title: 'Code' }] };",
        );
        let note = json!({"kelta": {"facts": [{"kind":"note","text":"triaged"}]}, "ok": true});
        let journal = started("a1", "triage-x", "Triage")
            + &result_of("a1", &note)
            + &started("a2", "spec-x", "Spec")
            + &started("a3", "", "");
        run(&sess, "wf_a", &journal, None);
        let args = format!("{{{}}}", kelta(json!([{"kind":"subject","key":"K-1","title":"T"}])));
        let tu = json!({"message":{"content":[{"type":"tool_use","id":"tu1","name":"Workflow","input":{"name":"ticket-pass","args":args}}]}});
        let tr = json!({"timestamp":ts(0),"message":{"content":[{"type":"tool_result","tool_use_id":"tu1","content":"x"}]},"toolUseResult":{"runId":"wf_a"}});
        put(&slug_dir.join("s1.jsonl"), &format!("{tu}\n{tr}\n"));
        put(&dir.join("agent-a1.meta.json"), r#"{"model":"opus"}"#);
        transcript(
            &dir,
            "a1",
            &[
                json!({"type":"user","timestamp":ts(1)}),
                json!({"type":"assistant","timestamp":ts(9),"message":{"content":[{"type":"text","text":"done triaging"}]}}),
            ],
        );
        let mut lines = vec![json!({"type":"user","timestamp":ts(10)})];
        for i in 0..25 {
            lines.push(bash(11 + i, &format!("c{i}"), &format!("cargo test {i}")));
            if i != 24 {
                lines.push(bash_result(11 + i, &format!("c{i}"), i == 3));
            }
        }
        lines.push(json!({"type":"assistant","timestamp":ts(50),"message":{"content":[{"type":"text","text":"x".repeat(400)}]}}));
        transcript(&dir, "a2", &lines);

        let d = detail(home, &[], "wf_a").unwrap();
        assert_eq!((d.run.workflow.as_str(), d.run.run.outcome), ("ticket-pass", RunOutcome::Running));
        assert_eq!(d.run.run.ticket_key.as_deref(), Some("K-1"));
        let titles: Vec<_> = d.steps.iter().map(|s| (s.title.as_str(), s.declared, s.state)).collect();
        assert_eq!(
            titles,
            [
                ("Triage", true, RunStepState::Done),
                ("Spec", true, RunStepState::Running),
                ("Code", true, RunStepState::Pending),
                (OTHER, false, RunStepState::Running),
            ]
        );
        assert_eq!(d.steps[0].detail, "sort it");
        let (triage, spec) = (&d.steps[0], &d.steps[1]);
        assert_eq!((triage.started_at_ms, triage.ended_at_ms), (Some(T0 + 1000), Some(T0 + 9000)));
        assert_eq!((spec.started_at_ms, spec.ended_at_ms), (Some(T0 + 10_000), None));
        let a1 = &triage.agents[0];
        assert_eq!(
            (a1.model.as_deref(), a1.state, a1.doing.as_deref(), a1.tokens),
            (Some("opus"), RunAgentState::Done, Some("done triaging"), None)
        );
        assert_eq!(a1.result.as_deref().map(|r| r.contains("ok") && !r.contains("kelta")), Some(true));
        let a2 = &spec.agents[0];
        assert_eq!(
            (a2.state, a2.ended_at_ms, a2.doing.as_ref().map(|d| d.chars().count())),
            (RunAgentState::Running, None, Some(301))
        );
        assert_eq!(a2.commands.len(), 20);
        assert_eq!(a2.commands[0].command, "cargo test 5");
        assert_eq!(
            a2.commands[19],
            RunCommand { command: "cargo test 24".into(), ok: None, at_ms: Some(T0 + 35_000) }
        );
        assert_eq!(a2.commands[18].ok, Some(true));
        assert!(a2.result.is_none());
        let facts: Vec<_> = d.facts.iter().map(|f| (f.source.clone(), f.at_ms)).collect();
        assert_eq!(
            facts,
            [
                (FactSource::Args, Some(T0)),
                (
                    FactSource::Agent { id: "a1".into(), label: "triage-x".into(), step: "Triage".into() },
                    Some(T0 + 9000)
                ),
            ]
        );
        assert_eq!((d.logs.len(), d.result.is_none(), d.total_tokens), (0, true, None));
        assert!(d.args.unwrap().contains("\"key\": \"K-1\""));
    }

    #[test]
    fn a_finished_run_detail_takes_the_final_record() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        script(home);
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let dir = sess.join("subagents/workflows/wf_z");
        let journal = started("a1", "code-x", "Code")
            + &result("a1")
            + &started("a2", "pr-x", "PR")
            + "{\"type\":\"start";
        let ret = json!({"status":"blocked","kelta":{"facts":[
            {"kind":"failure","reason":"gate red","step":"Code"},{"kind":"bogus"}]}});
        let fin = json!({
            "workflowName":"ticket-pass","status":"completed","startTime":T0,"durationMs":5000,
            "totalTokens":12,"totalToolCalls":3,"logs":["one","two"],"result":ret,"args":"free text",
            "phases":[{"title":"Code","detail":"d"},{"title":"PR"}],
            "workflowProgress":[
                {"type":"workflow_phase","title":"Code"},
                {"type":"workflow_agent","agentId":"a1","model":"m","startedAt":T0 + 100,"durationMs":900,"tokens":7,"toolCalls":2}]
        });
        run(&sess, "wf_z", &journal, Some(&fin.to_string()));
        put(&dir.join("agent-a2.jsonl"), "garbage\n{\"type\":\"assistant\"\n");
        put(&dir.join("agent-a2.meta.json"), "not json");

        let d = detail(home, &[], "wf_z").unwrap();
        assert_eq!((d.run.run.outcome, d.run.run.error.as_deref()), (RunOutcome::Failed, Some("gate red")));
        assert_eq!(
            (d.error.as_deref(), d.logs.clone()),
            (Some("gate red"), vec!["one".to_owned(), "two".to_owned()])
        );
        assert_eq!((d.total_tokens, d.total_tool_calls, d.duration_ms), (Some(12), Some(3), Some(5000)));
        assert_eq!(d.args.as_deref(), Some("free text"));
        assert_eq!(d.ignored_facts, 1);
        let r = d.result.unwrap();
        assert!(r.contains("blocked") && !r.contains("kelta"));
        let states: Vec<_> = d.steps.iter().map(|s| (s.title.as_str(), s.state)).collect();
        assert_eq!(states, [("Code", RunStepState::Failed), ("PR", RunStepState::Stopped)]);
        let a1 = &d.steps[0].agents[0];
        assert_eq!(
            (a1.model.as_deref(), a1.started_at_ms, a1.ended_at_ms, a1.tokens, a1.tool_calls),
            (Some("m"), Some(T0 + 100), Some(T0 + 1000), Some(7), Some(2))
        );
        assert_eq!(d.steps[0].ended_at_ms, Some(T0 + 1000));
        let a2 = &d.steps[1].agents[0];
        assert_eq!(
            (a2.state, a2.started_at_ms, a2.doing.clone(), a2.commands.len()),
            (RunAgentState::Stopped, None, None, 0)
        );
        assert_eq!(d.facts.last().unwrap().source, FactSource::Result);
        assert!(d.facts.last().unwrap().at_ms.is_some());
    }

    #[test]
    fn the_failed_step_defaults_to_the_last_started_agents() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        script(home);
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let journal =
            started("a1", "code-x", "Code") + &result("a1") + &started("a2", "pr-x", "PR") + &result("a2");
        let fin = r#"{"workflowName":"ticket-pass","status":"error","error":"Error: boom"}"#;
        run(&sess, "wf_e", &journal, Some(fin));
        let d = detail(home, &[], "wf_e").unwrap();
        let states: Vec<_> = d.steps.iter().map(|s| (s.title.as_str(), s.state)).collect();
        assert_eq!(states, [("Code", RunStepState::Done), ("PR", RunStepState::Failed)]);
    }

    #[test]
    fn an_agents_mid_run_failure_does_not_pick_the_failed_step() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        script(home);
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let review = json!({"kelta":{"v":1,"facts":[{"kind":"failure","reason":"blocking","step":"Code"}]}});
        let journal = started("a1", "code-x", "Code")
            + &result("a1")
            + &started("a2", "review-x", "Review")
            + &result_of("a2", &review)
            + &started("a3", "pr-x", "PR")
            + &result("a3");
        let fin = r#"{"workflowName":"ticket-pass","status":"error","error":"Error: boom"}"#;
        run(&sess, "wf_m", &journal, Some(fin));
        let d = detail(home, &[], "wf_m").unwrap();
        let failed: Vec<_> =
            d.steps.iter().filter(|s| s.state == RunStepState::Failed).map(|s| s.title.as_str()).collect();
        assert_eq!(failed, ["PR"]);
    }

    #[test]
    fn an_unknown_run_has_no_detail() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(detail(tmp.path(), &[], "wf_none").is_none());
    }

    #[test]
    fn a_run_detail_names_its_script_copy_and_whether_it_takes_steering() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        script(home);
        let sess = home.join(".claude/projects/-u-kelta/s1");
        for (id, meta) in [
            ("wf_s", "{ name: 'ticket-pass', kelta: { v: 1, steer: true } }"),
            ("wf_n", "{ name: 'ticket-pass' }"),
        ] {
            put(
                &sess.join(format!("workflows/scripts/ticket-pass-{id}.js")),
                &format!("export const meta = {meta};"),
            );
            run(&sess, id, &started("a1", "x", "Triage"), None);
        }
        put(&sess.join("subagents/workflows/wf_x/journal.jsonl"), &started("a1", "x", "Triage"));
        let got = |id: &str| {
            let d = detail(home, &[], id).unwrap();
            (d.script.map(|s| s.ends_with(&format!("ticket-pass-{id}.js"))), d.steerable)
        };
        assert_eq!(got("wf_s"), (Some(true), true));
        assert_eq!(got("wf_n"), (Some(true), false));
        assert_eq!(got("wf_x"), (None, false));
    }
}
