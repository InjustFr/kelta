use std::sync::OnceLock;
use std::time::Instant;

static START: OnceLock<Instant> = OnceLock::new();

fn marks_path() -> Option<std::path::PathBuf> {
    std::env::var_os("KELTA_BENCH_MARKS").map(Into::into)
}

pub fn enabled() -> bool {
    marks_path().is_some()
}

pub fn started() {
    let _ = START.set(Instant::now());
}

pub fn mark(key: &str, value: f64) {
    let Some(path) = marks_path() else { return };
    let mut marks: serde_json::Map<String, serde_json::Value> =
        std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    marks.insert(key.into(), value.into());
    let _ = std::fs::write(path, serde_json::Value::Object(marks).to_string());
}

pub fn app_ready() {
    if let Some(t) = START.get() {
        mark("app_ready_ms", t.elapsed().as_secs_f64() * 1000.0);
    }
}
