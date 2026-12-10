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
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use kelta_proto::codehost::ReviewRef;
use kelta_proto::error::KeltaError;
use kelta_proto::ids::ProjectId;
use kelta_proto::model::{
    WorkflowBoard, WorkflowBoardPhase, WorkflowBoardRun, WorkflowInfo, WorkflowRecentRun, WorkflowSource,
};
use kelta_proto::settings::ProjectConfig;
use kelta_proto::tracker::{StatusCategory, TicketRef};
use serde_json::Value;

use crate::Core;
use crate::claude_runs::{Agent, find_run_id, read_agents, read_json, safe_id, script_name};
use crate::projects::repo_path;
use crate::workflows::{parse_meta, parse_phases, scan};

const WINDOW: Duration = Duration::from_secs(24 * 3600);
/// The phase of an agent the journal gives none (as `read_run`).
const OTHER: &str = "Other";

/// (journal mtime, final record mtime): what a cached read was made from.
type Stamp = (Option<SystemTime>, Option<SystemTime>);
/// (workflow name, run) of one scanned run.
type Scanned = (Option<String>, WorkflowBoardRun);

#[derive(Default)]
pub(crate) struct Cache {
    runs: HashMap<String, (Stamp, Info)>,
    transcripts: HashMap<PathBuf, Transcript>,
    launches: HashMap<String, Launch>,
    /// Ticket link per run id; a miss is cached too.
    pub(crate) tickets: HashMap<String, Option<TicketRef>>,
}

/// A session transcript read up to `offset`; `uses` holds the `Workflow` inputs not yet answered.
#[derive(Default)]
struct Transcript {
    offset: u64,
    uses: HashMap<String, Value>,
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
    label_number: Option<u64>,
    status: Option<String>,
    result_status: Option<String>,
    error: Option<String>,
    pr: Option<u64>,
    start_ms: Option<u64>,
    duration_ms: Option<u64>,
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

/// The first `#<digits>` of the agent labels, in order (`triage-kelta#552` gives 552).
fn label_number<'a>(labels: impl IntoIterator<Item = &'a str>) -> Option<u64> {
    labels.into_iter().find_map(|l| {
        let digits: String = l[l.find('#')? + 1..].chars().take_while(char::is_ascii_digit).collect();
        digits.parse().ok()
    })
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
        label_number: label_number(agents.iter().map(|a| a.label.as_str())),
        status: fin.as_ref().map(|_| text(get("status")).unwrap_or_else(|| "finished".into())),
        result_status: text(get("result").and_then(|r| r.get("status"))),
        error: crate::claude_runs::error_line(get("error")),
        pr: get("result").and_then(|r| r.get("pr")).and_then(Value::as_u64),
        start_ms: get("startTime").and_then(Value::as_u64),
        duration_ms: get("durationMs").and_then(Value::as_u64),
    }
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
        let started_ms = v
            .get("timestamp")
            .and_then(Value::as_str)
            .and_then(|s| time::OffsetDateTime::parse(s, &time::format_description::well_known::Rfc3339).ok())
            .and_then(|d| u64::try_from(d.unix_timestamp_nanos() / 1_000_000).ok());
        let args = input.as_ref().and_then(|i| i.get("args")).and_then(args_value);
        cache.launches.insert(run_id, Launch { workflow, args, started_ms });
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
    let dirs = |p: &Path| -> Vec<PathBuf> {
        let mut v: Vec<_> = std::fs::read_dir(p)
            .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect())
            .unwrap_or_default();
        v.sort();
        v
    };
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
                let id = id.to_owned();
                let fin_m = mtime(&sess.join("workflows").join(format!("{id}.json")));
                // shortcut: a finished run's last activity is its final record (written last); an agent file touched after it is ignored
                let last = fin_m.or_else(|| {
                    std::fs::read_dir(&run_dir).ok()?.flatten().filter_map(|e| mtime(&e.path())).max()
                });
                let Some(last) = last.filter(|l| now.duration_since(*l).unwrap_or_default() <= WINDOW) else {
                    continue;
                };
                let stamp = (mtime(&run_dir.join("journal.jsonl")), fin_m);
                let info = match cache.runs.get(&id) {
                    Some((s, i)) if *s == stamp => i.clone(),
                    _ => {
                        let i = read_one(&sess, &id);
                        cache.runs.insert(id.clone(), (stamp, i.clone()));
                        i
                    }
                };
                if info.status.is_none() && !cache.launches.contains_key(&id) {
                    read_launches(&slug_dir.join(format!("{uuid}.jsonl")), cache);
                }
                let launch = cache.launches.get(&id);
                let workflow = info.workflow.clone().or_else(|| launch?.workflow.clone());
                let args = info.args.clone().or_else(|| launch?.args.clone());
                let a = |p: &str| args.as_ref().and_then(|a| a.pointer(p));
                let ticket_number = a("/ticket/number")
                    .and_then(|n| n.as_u64().or_else(|| n.as_str()?.parse().ok()))
                    .or(info.label_number);
                let project_text =
                    a("/project").and_then(Value::as_str).or_else(|| a("/project/name")?.as_str());
                let project = project_text
                    .and_then(|t| {
                        projects
                            .iter()
                            .find(|p| p.id.as_str().eq_ignore_ascii_case(t) || p.name.eq_ignore_ascii_case(t))
                    })
                    .or_else(|| {
                        let name = slug_dir.file_name()?.to_str()?;
                        projects
                            .iter()
                            .find(|p| p.repos.iter().any(|r| slug(&repo_path(&r.path, home)) == name))
                    });
                let review = info.pr.and_then(|number| {
                    let repos = &project?.repos;
                    let ch = repos.iter().find(|r| r.primary).or(repos.first())?.code_host.as_ref()?;
                    Some(ReviewRef { account: ch.account.clone(), repo: ch.repo.clone(), number })
                });
                let run = WorkflowBoardRun {
                    run_id: id.clone(),
                    session_uuid: uuid.clone(),
                    phase: info.phase.clone().unwrap_or_default(),
                    agent: info.agent.clone(),
                    started_at_ms: info.start_ms.or(launch.and_then(|l| l.started_ms)).unwrap_or(ms(last)),
                    last_activity_ms: ms(last),
                    ended_at_ms: fin_m.map(ms),
                    duration_ms: info.duration_ms,
                    status: info.status.clone(),
                    result_status: info.result_status.clone(),
                    error: info.error.clone(),
                    ticket_key: a("/ticket/key").and_then(Value::as_str).map(str::to_owned),
                    ticket_number,
                    title: a("/ticket/title").and_then(Value::as_str).map(str::to_owned),
                    project: project
                        .map(|p| if p.name.is_empty() { p.id.to_string() } else { p.name.clone() })
                        .or_else(|| project_text.map(str::to_owned)),
                    project_id: project.map(|p| p.id.clone()),
                    ticket: None,
                    review,
                };
                out.push((workflow, run));
            }
        }
    }
    out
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
    r.ticket_number
        .map(|n| n.to_string())
        .or_else(|| r.ticket_key.clone())
        .map(|t| {
            let project = r.project_id.as_ref().map(|p| p.to_string()).or_else(|| r.project.clone());
            format!("{}#{t}", project.unwrap_or_default().to_lowercase())
        })
        .unwrap_or_default()
}

/// The Failed state of the UI's `stateOfRun`: a crashed run or a pass that ended blocked, merge-failed or failed.
fn ended_failed(r: &WorkflowBoardRun) -> bool {
    match r.status.as_deref() {
        None | Some("killed") => false,
        Some("completed") => {
            matches!(r.result_status.as_deref(), Some("blocked" | "merge-failed" | "failed"))
        }
        Some(_) => true,
    }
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
        .filter_map(|(workflow, mut run)| {
            let workflow = workflow?;
            let slot = ticket_slot(&run);
            if newest.get(&(workflow.clone(), slot)).is_some_and(|at| *at > run.started_at_ms) {
                return None;
            }
            let phases =
                titles.entry(workflow.clone()).or_insert_with(|| phase_titles(workflows, &workflow)).clone();
            // As `build`: no agent started yet reads as the first declared phase.
            if run.phase.is_empty() {
                run.phase = phases.first().map_or(OTHER, String::as_str).to_owned();
            }
            Some(WorkflowRecentRun { workflow, phases, run })
        })
        .collect()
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
            if !(ended_failed(&r.run) && self.ticket_is_done(&r.run).await) {
                open.push(r);
            }
        }
        Ok(open)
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
            let Some(pid) = r.project_id.clone() else { continue };
            let cached = self.board.lock().tickets.get(&r.run_id).cloned();
            r.ticket = match cached {
                Some(t) => t,
                None => {
                    let t = self.board_ticket(&pid, r).await;
                    // shortcut: a miss is cached until restart (spec), a cold tracker at first view hides the Ticket link; re-try misses if it bites
                    self.board.lock().tickets.insert(r.run_id.clone(), t.clone());
                    t
                }
            };
        }
    }

    /// The tracker ticket of a run: by its `ticket.key`, else `<repo>#<number>` for each repo of its project.
    async fn board_ticket(&self, project: &ProjectId, r: &WorkflowBoardRun) -> Option<TicketRef> {
        if let Some(key) = &r.ticket_key
            && let Some(i) = self.tracker_find(key, None).await
        {
            return Some(i.ticket.r#ref);
        }
        let n = r.ticket_number?;
        for ch in self.cfg.project(project)?.repos.iter().filter_map(|r| r.code_host.as_ref()) {
            if let Some(i) = self.tracker_find(&format!("{}#{n}", ch.repo), None).await {
                return Some(i.ticket.r#ref);
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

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
        let a = started("a1", "triage-kelta#552", "Triage")
            + &result("a1")
            + &started("a2", "spec-kelta#552", "Spec");
        run(&sess, "wf_a", &a, None);
        let args = r#"{"project":"kelta","ticket":{"number":552,"title":"New UI"}}"#;
        let tu = serde_json::json!({"type":"assistant","message":{"content":[{"type":"tool_use","id":"tu1","name":"Workflow",
            "input":{"name":"ticket-pass","args":args}}]}});
        let tr = serde_json::json!({"timestamp":"2026-12-06T10:00:00Z","message":{"content":[{"type":"tool_result","tool_use_id":"tu1","content":"launched"}]},
            "toolUseResult":{"runId":"wf_a","workflowName":"ticket-pass"}});
        let transcript = slug_dir.join("s1.jsonl");
        put(&transcript, &format!("{tu}\n{tr}\n"));
        let fin = |rest: &str| format!("{{\"workflowName\":\"ticket-pass\",{rest}}}");
        let b = started("b1", "deploy-kelta#560", "Deploy");
        let b_fin = fin(
            r#""status":"completed","args":{"ticket":{"number":560}},"result":{"status":"merged","pr":562},"startTime":2000,"durationMs":9"#,
        );
        run(&sess, "wf_b", &b, Some(&b_fin));
        let c = |s: &str| {
            fin(&format!(
                r#""status":"{s}","args":{{"ticket":{{"number":563}}}},"startTime":{}"#,
                if s == "killed" { 1000 } else { 3000 }
            ))
        };
        run(&sess, "wf_c1", &started("c1", "code-kelta#563", "Code"), Some(&c("killed")));
        run(&sess, "wf_c2", &started("c2", "code-kelta#563", "Code"), Some(&c("completed")));
        run(&sess, "wf_d", &started("d1", "x", "Code"), Some(&fin(r#""status":"completed""#)));
        old(&sess.join("subagents/workflows/wf_d/journal.jsonl"));
        old(&sess.join("workflows/wf_d.json"));
        run(
            &sess,
            "wf_e",
            &started("e1", "x", "Build"),
            Some(r#"{"workflowName":"other","status":"completed"}"#),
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
            (a.phase.as_str(), a.status.as_deref(), a.agent.as_deref(), a.ticket_number, a.title.as_deref()),
            ("Spec", None, Some("spec-kelta#552"), Some(552), Some("New UI"))
        );
        assert_eq!((a.project.as_deref(), a.started_at_ms), (Some("kelta"), 1_796_551_200_000));
        let b = board.runs.iter().find(|r| r.run_id == "wf_b").unwrap();
        assert_eq!(
            (b.phase.as_str(), b.status.as_deref(), b.result_status.as_deref(), b.duration_ms),
            ("Deploy", Some("completed"), Some("merged"), Some(9))
        );
        // No pick: the workflow of the newest run (wf_e is `other`, written last).
        let board = build(js_workflows(home, &[]), None, scanned);
        assert_eq!(board.workflow.as_deref(), Some("other"));
        assert!(!board.declared);
    }

    #[test]
    fn recent_drops_a_run_a_newer_run_of_its_ticket_replaced() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        script(home);
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let fin = |ticket: u32, start: u32, result: &str| {
            format!(
                r#"{{"workflowName":"ticket-pass","status":"completed","args":{{"project":"kelta","ticket":{{"number":{ticket}}}}},"result":{{"status":"{result}"}},"startTime":{start}}}"#
            )
        };
        let code = |n: u32| started("x", &format!("code-kelta#{n}"), "Code");
        run(&sess, "wf_old", &code(7), Some(&fin(7, 1000, "merge-failed")));
        run(&sess, "wf_new", &code(7), Some(&fin(7, 2000, "merged")));
        run(&sess, "wf_other", &code(8), Some(&fin(8, 500, "merge-failed")));
        run(
            &sess,
            "wf_none",
            &started("y", "x", "Code"),
            Some(r#"{"workflowName":"ticket-pass","status":"completed","startTime":1}"#),
        );
        run(
            &sess,
            "wf_none2",
            &started("z", "x", "Code"),
            Some(r#"{"workflowName":"ticket-pass","status":"completed","startTime":2}"#),
        );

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
        // No final record and no transcript: its workflow is unknown.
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
            result_status: None,
            error: None,
            ticket_key: None,
            ticket_number: None,
            title: None,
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
        // No agent started yet: the first declared column.
        assert_eq!(board("ticket-pass", "").runs[0].phase, "Triage");
    }

    #[test]
    fn ticket_from_labels_and_raw_outcome() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let cases = [
            (r#""status":"completed","result":{"status":"merged"}"#, ("completed", Some("merged"))),
            (r#""status":"completed","result":{"status":"not-doable"}"#, ("completed", Some("not-doable"))),
            (
                r#""status":"completed","result":{"status":"needs-decision"}"#,
                ("completed", Some("needs-decision")),
            ),
            (
                r#""status":"completed","result":{"status":"merge-failed"}"#,
                ("completed", Some("merge-failed")),
            ),
            (r#""status":"killed""#, ("killed", None)),
            (r#""status":"completed""#, ("completed", None)),
        ];
        for (i, (fin, want)) in cases.iter().enumerate() {
            let id = format!("wf_{i}");
            run(
                &sess,
                &id,
                &started("t", "triage-kelta#552", "Triage"),
                Some(&format!("{{\"workflowName\":\"w\",{fin}}}")),
            );
            let got = scan_all(home, &mut Cache::default());
            let r = &got.iter().find(|(_, r)| r.run_id == id).unwrap().1;
            assert_eq!((r.status.as_deref(), r.result_status.as_deref()), (Some(want.0), want.1));
            assert_eq!((r.ticket_number, r.project.as_deref()), (Some(552), None));
        }
    }

    #[test]
    fn only_a_crashed_or_failed_pass_ends_failed() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let cases = [
            (r#""status":"completed","result":{"status":"merged"}"#, false),
            (r#""status":"completed","result":{"status":"needs-decision"}"#, false),
            (r#""status":"completed","result":{"status":"merge-failed"}"#, true),
            (r#""status":"completed","result":{"status":"blocked"}"#, true),
            (r#""status":"killed""#, false),
            (r#""status":"error""#, true),
        ];
        for (i, (fin, want)) in cases.iter().enumerate() {
            let id = format!("wf_{i}");
            run(
                &sess,
                &id,
                &started("t", "triage-kelta#1", "Triage"),
                Some(&format!("{{\"workflowName\":\"w\",{fin}}}")),
            );
            let got = scan_all(home, &mut Cache::default());
            let r = &got.iter().find(|(_, r)| r.run_id == id).unwrap().1;
            assert_eq!(ended_failed(r), *want, "{fin}");
        }
        let running = started("t", "triage-kelta#1", "Triage");
        run(&sess, "wf_live", &running, None);
        let got = scan_all(home, &mut Cache::default());
        assert!(!ended_failed(&got.iter().find(|(_, r)| r.run_id == "wf_live").unwrap().1));
    }

    #[test]
    fn failed_run_carries_its_error_line() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let sess = home.join(".claude/projects/-u-kelta/s1");
        let failed = "{\"workflowName\":\"w\",\"status\":\"failed\",\"error\":\"Error: gate failed: 2 tests\\n    at x (y.js:1:2)\"}";
        run(&sess, "wf_f", &started("t", "code-kelta#9", "Code"), Some(failed));
        run(
            &sess,
            "wf_ok",
            &started("t", "code-kelta#9", "Code"),
            Some("{\"workflowName\":\"w\",\"status\":\"completed\"}"),
        );
        let got = scan_all(home, &mut Cache::default());
        let err = |id: &str| got.iter().find(|(_, r)| r.run_id == id).unwrap().1.error.clone();
        assert_eq!(err("wf_f").as_deref(), Some("gate failed: 2 tests"));
        assert_eq!(err("wf_ok"), None);
    }

    #[test]
    fn transcript_is_read_from_its_last_offset() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let slug_dir = home.join(".claude/projects/-u-kelta");
        let sess = slug_dir.join("s1");
        let transcript = slug_dir.join("s1.jsonl");
        let launch = |tu: &str, run: &str, n: u64| {
            let args = format!(r#"{{"ticket":{{"number":{n}}}}}"#);
            let u = serde_json::json!({"message":{"content":[{"type":"tool_use","id":tu,"name":"Workflow","input":{"name":"w","args":args}}]}});
            let r = serde_json::json!({"message":{"content":[{"type":"tool_result","tool_use_id":tu,"content":"x"}]},"toolUseResult":{"runId":run}});
            format!("{u}\n{r}\n")
        };
        put(&transcript, &launch("t1", "wf_a", 1));
        run(&sess, "wf_a", &started("a", "a", "Code"), None);
        let mut cache = Cache::default();
        assert_eq!(scan_all(home, &mut cache)[0].1.ticket_number, Some(1));
        let more = launch("t2", "wf_f", 7);
        fs::write(&transcript, fs::read_to_string(&transcript).unwrap() + &more).unwrap();
        run(&sess, "wf_f", &started("f", "f", "Code"), None);
        let got = scan_all(home, &mut cache);
        let f = got.iter().find(|(_, r)| r.run_id == "wf_f").unwrap();
        assert_eq!((f.0.as_deref(), f.1.ticket_number), (Some("w"), Some(7)));
        assert_eq!(cache.transcripts[&transcript].offset, fs::metadata(&transcript).unwrap().len());
    }
    #[test]
    fn project_and_review_resolve_from_args_or_the_claude_dir_slug() {
        use kelta_proto::ids::AccountId;
        use kelta_proto::settings::{CodeHostBinding, RepoConfig};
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
        // `_` and `.` in the path both become `-` in the dir name.
        let projects =
            [cfg("shop", "Shop", "~/code/my_app.x", Some("acme/shop")), cfg("bare", "", "~/bare", None)];
        let slug_dir = home.join(".claude/projects").join(slug(&home.join("code/my_app.x")));
        let other_dir = home.join(".claude/projects/-elsewhere-else");
        let fin = |args: &str, pr: &str| {
            format!(r#"{{"workflowName":"w","status":"completed","args":{args}{pr}}}"#)
        };
        let pr = r#","result":{"status":"merged","pr":7}"#;
        run(
            &other_dir.join("s"),
            "wf_a",
            &started("a", "x", "Code"),
            Some(&fin(r#"{"project":"SHOP"}"#, pr)),
        );
        run(&slug_dir.join("s"), "wf_b", &started("b", "x", "Code"), Some(&fin("{}", "")));
        run(
            &other_dir.join("s"),
            "wf_c",
            &started("c", "x", "Code"),
            Some(&fin(r#"{"project":"Ghost"}"#, pr)),
        );
        run(
            &other_dir.join("s"),
            "wf_d",
            &started("d", "x", "Code"),
            Some(&fin(r#"{"project":"bare"}"#, pr)),
        );
        let got = scan_runs(home, &projects, SystemTime::now(), &mut Cache::default());
        let of = |id: &str| &got.iter().find(|(_, r)| r.run_id == id).unwrap().1;
        let shop = ProjectId::new("shop");
        let review = ReviewRef { account: AccountId::new("gh"), repo: "acme/shop".into(), number: 7 };
        let (a, b, c, d) = (of("wf_a"), of("wf_b"), of("wf_c"), of("wf_d"));
        assert_eq!(
            (a.project.as_deref(), a.project_id.as_ref(), a.review.as_ref()),
            (Some("Shop"), Some(&shop), Some(&review))
        );
        assert_eq!(
            (b.project.as_deref(), b.project_id.as_ref(), b.review.as_ref()),
            (Some("Shop"), Some(&shop), None)
        );
        assert_eq!(
            (c.project.as_deref(), c.project_id.as_ref(), c.review.as_ref()),
            (Some("Ghost"), None, None)
        );
        // An empty name shows the id; no code host, no review.
        assert_eq!((d.project.as_deref(), d.review.as_ref()), (Some("bare"), None));
    }
}
