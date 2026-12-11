//! Helpers shared by the code hosts: remote URL parsing, linked ticket keys.

use std::sync::OnceLock;

use kelta_proto::error::{ErrorCode, KeltaError};
use kelta_proto::settings::ReviewsSettings;
use kelta_proto::tracker::User;
use parking_lot::RwLock;
use regex::Regex;
use serde_json::Value;

static TICKET_RE: RwLock<Option<Regex>> = RwLock::new(None);

fn default_ticket_regex() -> Option<&'static Regex> {
    static DEFAULT: OnceLock<Option<Regex>> = OnceLock::new();
    DEFAULT.get_or_init(|| Regex::new(&ReviewsSettings::default().ticket_key_regex).ok()).as_ref()
}

/// Process-wide `reviews.ticket_key_regex` (the `ProviderFactory` signature carries no settings;
/// core calls this at startup and on settings reload). Invalid patterns are rejected and the
/// previous one stays in effect.
pub fn set_ticket_key_regex(pattern: &str) -> Result<(), KeltaError> {
    let re =
        Regex::new(pattern).map_err(|e| KeltaError::invalid(format!("reviews.ticket_key_regex: {e}")))?;
    *TICKET_RE.write() = Some(re);
    Ok(())
}

/// Ticket keys found in `parts` (branch, title, ...), in order of appearance, without duplicates.
pub fn linked_tickets(parts: &[&str]) -> Vec<String> {
    let guard = TICKET_RE.read();
    let re: &Regex = match guard.as_ref() {
        Some(r) => r,
        None => match default_ticket_regex() {
            Some(r) => r,
            None => return Vec::new(),
        },
    };
    let mut out: Vec<String> = Vec::new();
    for p in parts {
        for m in re.find_iter(p) {
            let k = m.as_str().to_owned();
            if !out.contains(&k) {
                out.push(k);
            }
        }
    }
    out
}

/// Number of log lines kept per failed check (FLOW §4.2).
pub const LOG_TAIL_LINES: usize = 80;
/// Failed checks whose logs are fetched (each is one request).
pub const MAX_LOGS: usize = 5;

/// A job-log line without ANSI CSI / OSC sequences and `\r` progress overwrites.
pub fn clean_log_line(line: &str) -> String {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)").ok());
    let l = re.as_ref().map_or(line.into(), |re| re.replace_all(line, ""));
    l.trim_end_matches('\r').rsplit('\r').next().unwrap_or("").to_owned()
}

/// The last `LOG_TAIL_LINES` of `lines`, joined.
pub fn log_tail(lines: &[String]) -> String {
    lines[lines.len().saturating_sub(LOG_TAIL_LINES)..].join("\n")
}

/// FLOW §6 wording for a feedback read the host refused or could not serve.
pub fn feedback_error(host: &str, what: &str, scope: &str) -> impl Fn(KeltaError) -> KeltaError {
    move |e| match e.code {
        ErrorCode::PermissionDenied => KeltaError::new(
            ErrorCode::PermissionDenied,
            format!("{host} refused the {what} (403: token lacks `{scope}`)."),
        ),
        ErrorCode::Network | ErrorCode::Timeout => {
            KeltaError::new(e.code, format!("Could not reach {host} for the {what} (offline)."))
        }
        _ => e,
    }
}

/// `owner/name` as an encoded URL path (`owner/name`): exactly two plain segments, never `.`/`..`.
/// Repo strings come from the UI and are put into URLs.
pub fn repo_path(repo: &str) -> Result<String, KeltaError> {
    match repo.split_once('/') {
        Some((a, b))
            if ![a, b]
                .iter()
                .any(|p| p.is_empty() || *p == "." || *p == ".." || p.contains(['/', '?', '#'])) =>
        {
            Ok(format!("{}/{}", kelta_http::util::percent_encode(a), kelta_http::util::percent_encode(b)))
        }
        _ => Err(KeltaError::invalid(format!("bad repo: {repo}"))),
    }
}

pub fn s<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

pub fn user(login: &str, name: Option<&str>, avatar: Option<&str>) -> User {
    User {
        id: login.to_owned(),
        name: name.filter(|n| !n.is_empty()).unwrap_or(login).to_owned(),
        login: Some(login.to_owned()),
        avatar_url: avatar.map(str::to_owned),
        email: None,
    }
}

/// `title` without its draft prefixes (`Draft:`, `[WIP]`, … in any case), with `prefix` when `draft`
/// (GitLab and Gitea mark a draft by its title).
pub fn draft_title(title: &str, draft: bool, prefix: &str) -> String {
    const KNOWN: [&str; 5] = ["draft:", "[draft]", "(draft)", "wip:", "[wip]"];
    let mut t = title.trim_start();
    while let Some(p) = KNOWN.iter().find(|p| t.get(..p.len()).is_some_and(|h| h.eq_ignore_ascii_case(p))) {
        t = t[p.len()..].trim_start();
    }
    if draft { format!("{prefix} {t}") } else { t.to_owned() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draft_titles_swap_any_known_prefix() {
        assert_eq!(draft_title("Draft: [WIP] Fix", false, "Draft:"), "Fix");
        assert_eq!(draft_title("wip: Fix", true, "Draft:"), "Draft: Fix");
        assert_eq!(draft_title("Fix", true, "WIP:"), "WIP: Fix");
        assert_eq!(draft_title("Drafty", false, "Draft:"), "Drafty");
    }

    #[test]
    fn tail_keeps_the_last_lines() {
        let lines: Vec<String> = (1..=100).map(|i| format!("l{i}")).collect();
        let t = log_tail(&lines);
        assert!(t.starts_with("l21\n") && t.ends_with("l100"));
        assert_eq!(t.lines().count(), LOG_TAIL_LINES);
        assert_eq!(log_tail(&["a".into(), "b".into()]), "a\nb");
    }

    #[test]
    fn log_lines_lose_ansi_and_progress_overwrites() {
        assert_eq!(clean_log_line("\x1b[32;1mRunning\x1b[0;m"), "Running");
        assert_eq!(clean_log_line("\x1b]8;;https://x.test\x07link\x1b]8;;\x07"), "link");
        assert_eq!(clean_log_line("10%\r50%\r100%\r"), "100%");
    }

    #[test]
    fn feedback_errors_use_the_flow_wording() {
        let map = feedback_error("GitHub", "review threads", "pull_requests:read");
        let e = map(KeltaError::new(ErrorCode::Network, "connection refused"));
        assert_eq!(e.message, "Could not reach GitHub for the review threads (offline).");
        assert_eq!(map(KeltaError::invalid("x")).message, "x");
    }

    #[test]
    fn linked_ticket_keys() {
        assert_eq!(
            linked_tickets(&["feature/SHOP-142-rate-limit", "SHOP-142: Add limiter (fixes #12)"]),
            vec!["SHOP-142", "#12"]
        );
        assert!(linked_tickets(&["main", "bump deps"]).is_empty());
    }
}
