//! The report channel of a workflow run (docs/workflow-contract.md): a run opts in by putting
//! `{"kelta": {"v": 1, "facts": [...]}}` in its args, in an agent's structured result or in the script's
//! return value. Kelta validates the facts and never reads any other shape of the workflow.

use kelta_proto::codehost::PrState;
use kelta_proto::model::{Fact, FactCheckStatus, FactSource, FindingSeverity, RunFact, RunOutcome, RunPr};
use serde_json::Value;

use crate::claude_runs::{Agent, truncate};
use crate::workflow_board::OTHER;

const MAX_FACTS: usize = 500;
const SHORT: usize = 200;
const PROSE: usize = 2000;
const URL: usize = 2048;
const PATH: usize = 1024;
const OUTPUT: usize = 4000;
const OPTIONS: usize = 10;

#[derive(Debug, Default, Clone, PartialEq)]
pub(crate) struct Facts {
    pub list: Vec<RunFact>,
    pub ignored: u32,
}

fn strip(s: &str) -> String {
    s.chars().filter(|c| !c.is_control() || matches!(c, '\n' | '\t')).collect()
}

fn clean(s: &str, max: usize) -> Option<String> {
    Some(truncate(&strip(s), max)).filter(|t| !t.is_empty())
}

fn text(v: &Value, key: &str, max: usize) -> Option<String> {
    clean(v.get(key)?.as_str()?, max)
}

fn tail(v: &Value, key: &str, max: usize) -> Option<String> {
    let s = strip(v.get(key)?.as_str()?);
    let s = s.trim();
    let skip = s.chars().count().saturating_sub(max);
    let shown =
        if skip == 0 { s.to_owned() } else { format!("…{}", s.chars().skip(skip).collect::<String>()) };
    Some(shown).filter(|t| !t.is_empty())
}

fn url(v: &Value, key: &str) -> Option<String> {
    text(v, key, URL).filter(|u| u.starts_with("http://") || u.starts_with("https://"))
}

fn parse_fact(v: &Value) -> Option<Fact> {
    let kind = v.get("kind")?.as_str()?;
    let word = |key: &str| v.get(key).and_then(Value::as_str);
    Some(match kind {
        "subject" => Fact::Subject {
            key: text(v, "key", SHORT)?,
            url: url(v, "url"),
            title: text(v, "title", SHORT),
            project: text(v, "project", SHORT),
        },
        "pr" => Fact::Pr {
            url: url(v, "url")?,
            title: text(v, "title", SHORT),
            state: match word("state") {
                Some("open") => Some(PrState::Open),
                Some("merged") => Some(PrState::Merged),
                Some("closed") => Some(PrState::Closed),
                _ => None,
            },
        },
        "worktree" => {
            let (path, branch) = (text(v, "path", PATH), text(v, "branch", SHORT));
            if path.is_none() && branch.is_none() {
                return None;
            }
            Fact::Worktree { path, branch }
        }
        "check" => Fact::Check {
            name: text(v, "name", SHORT)?,
            status: match word("status")? {
                "passed" => FactCheckStatus::Passed,
                "failed" => FactCheckStatus::Failed,
                "running" => FactCheckStatus::Running,
                "skipped" => FactCheckStatus::Skipped,
                _ => return None,
            },
            command: text(v, "command", SHORT),
            output: tail(v, "output", OUTPUT),
        },
        "decision" => Fact::Decision { what: text(v, "what", PROSE)?, why: text(v, "why", PROSE) },
        "finding" => Fact::Finding {
            text: text(v, "text", PROSE)?,
            severity: match word("severity") {
                Some("high") => Some(FindingSeverity::High),
                Some("medium") => Some(FindingSeverity::Medium),
                Some("low") => Some(FindingSeverity::Low),
                _ => None,
            },
            resolved: v.get("resolved").and_then(Value::as_bool).unwrap_or(false),
        },
        "question" => Fact::Question {
            text: text(v, "text", PROSE)?,
            options: v
                .get("options")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|o| clean(o.as_str()?, SHORT))
                .take(OPTIONS)
                .collect(),
        },
        "failure" => Fact::Failure {
            reason: text(v, "reason", PROSE)?,
            step: text(v, "step", SHORT),
            details: text(v, "details", PROSE),
        },
        "note" => Fact::Note { text: text(v, "text", PROSE)? },
        _ => return None,
    })
}

impl Facts {
    fn read(&mut self, holder: Option<&Value>, source: FactSource, at_ms: Option<u64>) {
        let Some(envelope) = holder.and_then(|h| h.get("kelta")) else { return };
        let Some(facts) = envelope.get("facts").and_then(Value::as_array) else {
            self.ignored += 1;
            return;
        };
        for f in facts {
            match parse_fact(f) {
                Some(fact) => self.list.push(RunFact { source: source.clone(), at_ms, fact }),
                None => self.ignored += 1,
            }
        }
    }

    fn last(&self, pick: impl Fn(&Fact) -> bool) -> Option<&Fact> {
        self.list.iter().rev().map(|f| &f.fact).find(|f| pick(f))
    }

    pub fn subject(&self) -> Option<&Fact> {
        self.last(|f| matches!(f, Fact::Subject { .. }))
    }

    pub fn pr(&self) -> Option<RunPr> {
        match self.last(|f| matches!(f, Fact::Pr { .. }))? {
            Fact::Pr { url, state, .. } => Some(RunPr { url: url.clone(), state: *state }),
            _ => None,
        }
    }

    pub(crate) fn returned(&self) -> impl Iterator<Item = &Fact> {
        self.list.iter().filter(|f| f.source == FactSource::Result).map(|f| &f.fact)
    }

    pub fn returned_failure(&self) -> Option<&str> {
        self.returned()
            .filter_map(|f| if let Fact::Failure { reason, .. } = f { Some(reason.as_str()) } else { None })
            .last()
    }

    pub fn outcome(&self, status: Option<&str>) -> RunOutcome {
        match status {
            None => RunOutcome::Running,
            Some("killed") => RunOutcome::Stopped,
            Some("completed") if self.returned().any(|f| matches!(f, Fact::Question { .. })) => {
                RunOutcome::NeedsYou
            }
            Some("completed") if self.returned_failure().is_some() => RunOutcome::Failed,
            Some("completed") => RunOutcome::Done,
            Some(_) => RunOutcome::Failed,
        }
    }
}

/// The facts of a run, in order: its args, the agent results as they ended, then the return value.
/// `agent_end` gives the time an agent ended; at most [`MAX_FACTS`] are kept (the last ones).
pub(crate) fn collect(
    args: Option<&Value>,
    start_ms: Option<u64>,
    agents: &[Agent],
    agent_end: impl Fn(&Agent) -> Option<u64>,
    ret: Option<&Value>,
    end_ms: Option<u64>,
) -> Facts {
    let mut facts = Facts::default();
    facts.read(args, FactSource::Args, start_ms);
    let mut ended: Vec<&Agent> = agents.iter().filter(|a| a.result.is_some()).collect();
    ended.sort_by_key(|a| a.result.as_ref().map(|r| r.0));
    for a in ended {
        let source = FactSource::Agent {
            id: a.id.clone(),
            label: if a.label.is_empty() { a.id.clone() } else { a.label.clone() },
            step: if a.phase.is_empty() { OTHER.to_owned() } else { a.phase.clone() },
        };
        facts.read(a.result.as_ref().map(|r| &r.1), source, agent_end(a));
    }
    facts.read(ret, FactSource::Result, end_ms);
    let over = facts.list.len().saturating_sub(MAX_FACTS);
    facts.list.drain(..over);
    facts.ignored += over as u32;
    facts
}

/// A result or return value for display: no `kelta` key, pretty, at most `max` chars; `None` for null.
pub(crate) fn preview(v: &Value, max: usize) -> Option<String> {
    let shown = match v {
        Value::Null => return None,
        Value::String(s) => s.clone(),
        Value::Object(o) => {
            let rest: serde_json::Map<_, _> =
                o.iter().filter(|(k, _)| *k != "kelta").map(|(k, v)| (k.clone(), v.clone())).collect();
            serde_json::to_string_pretty(&rest).unwrap_or_default()
        }
        v => serde_json::to_string_pretty(v).unwrap_or_default(),
    };
    Some(truncate(&shown, max))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn read(facts: Value) -> Facts {
        let mut f = Facts::default();
        f.read(Some(&json!({ "kelta": { "v": 1, "facts": facts } })), FactSource::Args, Some(1));
        f
    }

    fn one(fact: Value) -> Option<Fact> {
        read(json!([fact])).list.pop().map(|f| f.fact)
    }

    #[test]
    fn each_kind_keeps_its_fields_and_requires_the_marked_ones() {
        assert_eq!(
            one(json!({"kind":"subject","key":"A-1","url":"https://x/1","title":"T","project":"p"})),
            Some(Fact::Subject {
                key: "A-1".into(),
                url: Some("https://x/1".into()),
                title: Some("T".into()),
                project: Some("p".into())
            })
        );
        assert_eq!(
            one(json!({"kind":"pr","url":"http://h/p/1","state":"merged","title":"t"})),
            Some(Fact::Pr {
                url: "http://h/p/1".into(),
                title: Some("t".into()),
                state: Some(PrState::Merged)
            })
        );
        assert_eq!(
            one(json!({"kind":"pr","url":"https://h/p/1","state":"weird"})),
            Some(Fact::Pr { url: "https://h/p/1".into(), title: None, state: None })
        );
        assert_eq!(
            one(json!({"kind":"worktree","branch":"feat/x"})),
            Some(Fact::Worktree { path: None, branch: Some("feat/x".into()) })
        );
        assert_eq!(
            one(json!({"kind":"check","name":"gate","status":"failed","command":"make qa","output":"boom"})),
            Some(Fact::Check {
                name: "gate".into(),
                status: FactCheckStatus::Failed,
                command: Some("make qa".into()),
                output: Some("boom".into())
            })
        );
        assert_eq!(
            one(json!({"kind":"decision","what":"w"})),
            Some(Fact::Decision { what: "w".into(), why: None })
        );
        assert_eq!(
            one(json!({"kind":"finding","text":"t","severity":"high","resolved":true})),
            Some(Fact::Finding { text: "t".into(), severity: Some(FindingSeverity::High), resolved: true })
        );
        assert_eq!(
            one(json!({"kind":"finding","text":"t","severity":"urgent"})),
            Some(Fact::Finding { text: "t".into(), severity: None, resolved: false })
        );
        assert_eq!(
            one(json!({"kind":"failure","reason":"r","step":"Code","details":"d"})),
            Some(Fact::Failure { reason: "r".into(), step: Some("Code".into()), details: Some("d".into()) })
        );
        assert_eq!(one(json!({"kind":"note","text":"n"})), Some(Fact::Note { text: "n".into() }));
        let options: Vec<String> = (0..12).map(|i| format!("o{i}")).collect();
        let Some(Fact::Question { options: got, .. }) =
            one(json!({"kind":"question","text":"q","options": options}))
        else {
            panic!("question")
        };
        assert_eq!(got.len(), 10);
        assert_eq!(got[9], "o9");
    }

    #[test]
    fn invalid_facts_are_dropped_and_counted() {
        let f = read(json!([
            {"kind":"subject"},
            {"kind":"subject","key":"  "},
            {"kind":"pr","url":"ftp://x"},
            {"kind":"pr"},
            {"kind":"worktree"},
            {"kind":"check","name":"n","status":"flaky"},
            {"kind":"check","name":"n"},
            {"kind":"decision"},
            {"kind":"finding"},
            {"kind":"question"},
            {"kind":"failure"},
            {"kind":"note"},
            {"kind":"mystery","text":"x"},
            "text",
            42,
            {"key":"A-1"},
            {"kind":"note","text":"kept"}
        ]));
        assert_eq!((f.list.len(), f.ignored), (1, 16));
    }

    #[test]
    fn a_subject_with_a_bad_url_keeps_the_fact_without_it() {
        assert_eq!(
            one(json!({"kind":"subject","key":"A-1","url":"javascript:alert(1)"})),
            Some(Fact::Subject { key: "A-1".into(), url: None, title: None, project: None })
        );
    }

    #[test]
    fn strings_are_cleaned_and_truncated() {
        let long = |n: usize| "é".repeat(n);
        let Some(Fact::Subject { key, title, .. }) =
            one(json!({"kind":"subject","key":"  a\u{7}b\u{0}c \n","title":long(300)}))
        else {
            panic!("subject")
        };
        assert_eq!(key, "abc");
        assert_eq!(title.as_deref(), Some(format!("{}…", long(200)).as_str()));
        let Some(Fact::Note { text }) = one(json!({"kind":"note","text":format!("a\tb\nc{}", long(3000))}))
        else {
            panic!("note")
        };
        assert!(text.starts_with("a\tb\nc") && text.chars().count() == 2001);
        let Some(Fact::Pr { url, .. }) =
            one(json!({"kind":"pr","url":format!("https://h/{}", "x".repeat(3000))}))
        else {
            panic!("pr")
        };
        assert_eq!(url.chars().count(), 2049);
        let Some(Fact::Worktree { path, .. }) = one(json!({"kind":"worktree","path":"p".repeat(2000)}))
        else {
            panic!("worktree")
        };
        assert_eq!(path.unwrap().chars().count(), 1025);
        let out = format!("{}END", "x".repeat(5000));
        let Some(Fact::Check { output, .. }) =
            one(json!({"kind":"check","name":"n","status":"passed","output":out}))
        else {
            panic!("check")
        };
        let output = output.unwrap();
        assert!(output.starts_with('…') && output.ends_with("END") && output.chars().count() == 4001);
    }

    #[test]
    fn a_bad_envelope_is_ignored_and_v2_is_read_like_v1() {
        for holder in [json!({"kelta": 3}), json!({"kelta": {"v": 1}}), json!({"kelta": {"facts": "x"}})] {
            let mut f = Facts::default();
            f.read(Some(&holder), FactSource::Result, None);
            assert_eq!((f.list.len(), f.ignored), (0, 1), "{holder}");
        }
        let mut f = Facts::default();
        f.read(Some(&json!({"other": 1})), FactSource::Result, None);
        f.read(Some(&json!("text")), FactSource::Result, None);
        f.read(None, FactSource::Result, None);
        assert_eq!((f.list.len(), f.ignored), (0, 0));
        let v2 =
            json!({"kelta": {"v": 2, "facts": [{"kind":"note","text":"n","extra":1},{"kind":"hologram"}]}});
        f.read(Some(&v2), FactSource::Args, None);
        assert_eq!((f.list.len(), f.ignored), (1, 1));
    }

    fn agent(id: &str, line: usize, result: Value) -> Agent {
        Agent {
            id: id.into(),
            label: String::new(),
            phase: "Code".into(),
            done: true,
            started: true,
            result: Some((line, result)),
        }
    }

    fn note(t: &str) -> Value {
        json!({"kelta": {"facts": [{"kind":"note","text":t}]}})
    }

    #[test]
    fn facts_come_in_order_with_their_source_and_time() {
        let agents =
            [agent("late", 9, note("b")), agent("early", 2, note("a")), agent("plain", 5, json!({"x": 1}))];
        let f = collect(
            Some(&note("args")),
            Some(10),
            &agents,
            |a| Some(if a.id == "early" { 20 } else { 30 }),
            Some(&note("ret")),
            Some(40),
        );
        let seen: Vec<_> = f
            .list
            .iter()
            .map(|r| match (&r.source, &r.fact) {
                (FactSource::Args, Fact::Note { text }) => (text.clone(), "args".to_owned(), r.at_ms),
                (FactSource::Agent { id, label, step }, Fact::Note { text }) => {
                    (text.clone(), format!("{id}/{label}/{step}"), r.at_ms)
                }
                (FactSource::Result, Fact::Note { text }) => (text.clone(), "result".to_owned(), r.at_ms),
                _ => panic!("unexpected"),
            })
            .collect();
        assert_eq!(
            seen,
            [
                ("args".into(), "args".into(), Some(10)),
                ("a".into(), "early/early/Code".into(), Some(20)),
                ("b".into(), "late/late/Code".into(), Some(30)),
                ("ret".into(), "result".into(), Some(40)),
            ]
        );
    }

    #[test]
    fn only_the_last_500_facts_are_kept() {
        let many: Vec<Value> = (0..505).map(|i| json!({"kind":"note","text":format!("n{i}")})).collect();
        let ret = json!({"kelta": {"facts": many}});
        let f = collect(None, None, &[], |_| None, Some(&ret), None);
        assert_eq!((f.list.len(), f.ignored), (500, 5));
        assert_eq!(f.list[0].fact, Fact::Note { text: "n5".into() });
    }

    #[test]
    fn outcome_follows_the_status_and_the_return_value_only() {
        let question = json!({"kelta": {"facts": [{"kind":"question","text":"q"}]}});
        let failure = json!({"kelta": {"facts": [{"kind":"failure","reason":"r"}]}});
        let both =
            json!({"kelta": {"facts": [{"kind":"failure","reason":"r"},{"kind":"question","text":"q"}]}});
        let of = |status: Option<&str>, ret: Option<&Value>| {
            collect(None, None, &[], |_| None, ret, None).outcome(status)
        };
        assert_eq!(of(None, Some(&question)), RunOutcome::Running);
        assert_eq!(of(Some("killed"), Some(&question)), RunOutcome::Stopped);
        assert_eq!(of(Some("error"), None), RunOutcome::Failed);
        assert_eq!(of(Some("completed"), Some(&question)), RunOutcome::NeedsYou);
        assert_eq!(of(Some("completed"), Some(&both)), RunOutcome::NeedsYou);
        assert_eq!(of(Some("completed"), Some(&failure)), RunOutcome::Failed);
        assert_eq!(of(Some("completed"), None), RunOutcome::Done);
        let mid = [agent(
            "a",
            1,
            json!({"kelta": {"facts": [{"kind":"question","text":"q"},{"kind":"failure","reason":"r"}]}}),
        )];
        let f = collect(None, None, &mid, |_| None, Some(&json!({"status":"merged"})), None);
        assert_eq!((f.outcome(Some("completed")), f.returned_failure()), (RunOutcome::Done, None));
        let f = collect(None, None, &[], |_| None, Some(&failure), None);
        assert_eq!(f.returned_failure(), Some("r"));
    }

    #[test]
    fn preview_drops_the_kelta_key() {
        assert_eq!(preview(&Value::Null, 10), None);
        assert_eq!(preview(&json!("plain"), 10).as_deref(), Some("plain"));
        let shown = preview(&json!({"a": 1, "kelta": {"facts": []}}), 100).unwrap();
        assert!(shown.contains("\"a\": 1") && !shown.contains("kelta"));
        assert_eq!(preview(&json!({"a": "x".repeat(50)}), 10).unwrap().chars().count(), 11);
    }
}
