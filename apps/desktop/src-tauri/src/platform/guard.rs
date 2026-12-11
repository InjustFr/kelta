use std::path::{Path, PathBuf};

pub const GUARD_FILE: &str = "launch-guard";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GuardDecision {
    pub safe: bool,
    pub hint: bool,
    pub write: u32,
}

pub fn decide(prior: u32) -> GuardDecision {
    GuardDecision { safe: prior >= 1, hint: prior >= 2, write: prior.saturating_add(1) }
}

pub fn parse(content: &str) -> u32 {
    content.trim().parse::<u32>().unwrap_or(1).max(1)
}

pub fn path(data_dir: &Path) -> PathBuf {
    data_dir.join(GUARD_FILE)
}

pub fn read_prior(data_dir: &Path) -> u32 {
    std::fs::read_to_string(path(data_dir)).map(|s| parse(&s)).unwrap_or(0)
}

pub fn write(data_dir: &Path, count: u32) {
    let _ = std::fs::create_dir_all(data_dir);
    let _ = std::fs::write(path(data_dir), count.to_string());
}

pub fn clear(data_dir: &Path) {
    let _ = std::fs::remove_file(path(data_dir));
}

pub fn begin(data_dir: &Path) -> GuardDecision {
    let d = decide(read_prior(data_dir));
    write(data_dir, d.write);
    d
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn state_machine() {
        assert_eq!(decide(0), GuardDecision { safe: false, hint: false, write: 1 });
        assert_eq!(decide(1), GuardDecision { safe: true, hint: false, write: 2 });
        assert_eq!(decide(2), GuardDecision { safe: true, hint: true, write: 3 });
        assert!(decide(u32::MAX).hint);
    }

    #[test]
    fn parse_is_forgiving() {
        assert_eq!(parse("2\n"), 2);
        assert_eq!(parse(""), 1);
        assert_eq!(parse("zzz"), 1);
        assert_eq!(parse("0"), 1);
    }

    #[test]
    fn failed_launch_switches_to_safe_once_then_recovers() {
        let tmp = tempfile::tempdir().unwrap();
        let d = tmp.path();
        assert!(!begin(d).safe);
        let second = begin(d);
        assert!(second.safe && !second.hint);
        clear(d);
        assert!(!begin(d).safe);
    }

    #[test]
    fn two_failures_print_hint() {
        let tmp = tempfile::tempdir().unwrap();
        begin(tmp.path());
        begin(tmp.path());
        let third = begin(tmp.path());
        assert!(third.safe && third.hint);
    }
}
