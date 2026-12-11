use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use std::time::Duration;

use kelta_proto::error::{ErrorCode, KeltaError};
use kelta_proto::ids::AccountId;
use parking_lot::Mutex;
use serde::de::DeserializeOwned;
use tokio::sync::Semaphore;
use tokio::time::Instant;

use crate::{HttpClient, HttpPolicy, HttpRequest, HttpResponse, Method};

const INLINE_WAIT_MAX: Duration = Duration::from_secs(5);
const MAX_RETRIES: u32 = 3;
const BACKOFF_BASE: Duration = Duration::from_millis(250);
const ERROR_BODY_MAX: usize = 4096;

struct EtagEntry {
    etag: String,
    body: String,
    paging: Vec<(String, String)>,
    tick: u64,
}

const PAGING_HEADERS: [&str; 3] = ["link", "x-next-page", "x-total"];

const ETAG_BYTES_MAX: usize = 2 * 1024 * 1024;

struct EtagCache {
    map: HashMap<String, EtagEntry>,
    tick: u64,
    capacity: usize,
    bytes: usize,
}

impl EtagCache {
    fn new(capacity: usize) -> Self {
        Self { map: HashMap::new(), tick: 0, capacity: capacity.max(1), bytes: 0 }
    }

    fn get(&mut self, key: &str) -> Option<String> {
        self.tick += 1;
        let tick = self.tick;
        self.map.get_mut(key).map(|e| {
            e.tick = tick;
            e.etag.clone()
        })
    }

    fn body(&self, key: &str) -> Option<(String, Vec<(String, String)>)> {
        self.map.get(key).map(|e| (e.body.clone(), e.paging.clone()))
    }

    fn evict_oldest(&mut self) {
        if let Some(oldest) = self.map.iter().min_by_key(|(_, e)| e.tick).map(|(k, _)| k.clone())
            && let Some(e) = self.map.remove(&oldest)
        {
            self.bytes -= e.body.len();
        }
    }

    fn put(&mut self, key: String, etag: String, body: String, paging: Vec<(String, String)>) {
        self.tick += 1;
        if let Some(old) = self.map.remove(&key) {
            self.bytes -= old.body.len();
        }
        if body.len() > ETAG_BYTES_MAX {
            return;
        }
        while !self.map.is_empty()
            && (self.map.len() >= self.capacity || self.bytes + body.len() > ETAG_BYTES_MAX)
        {
            self.evict_oldest();
        }
        self.bytes += body.len();
        self.map.insert(key, EtagEntry { etag, body, paging, tick: self.tick });
    }
}

struct Shared {
    permits: Semaphore,
    blocked_until: Mutex<Option<Instant>>,
    etags: Mutex<EtagCache>,
}

#[derive(Clone)]
pub struct HttpCtx {
    client: HttpClient,
    account_id: AccountId,
    policy: HttpPolicy,
    shared: Arc<Shared>,
}

enum Attempt {
    Done(HttpResponse<String>),
    Transport(KeltaError),
    Status { status: u16, headers: BTreeMap<String, String>, body: String },
}

impl HttpCtx {
    pub fn new(client: HttpClient, account_id: AccountId, policy: HttpPolicy) -> Self {
        let shared = Arc::new(Shared {
            permits: Semaphore::new(policy.max_concurrent.max(1)),
            blocked_until: Mutex::new(None),
            etags: Mutex::new(EtagCache::new(policy.etag_capacity)),
        });
        Self { client, account_id, policy, shared }
    }

    pub fn account_id(&self) -> &AccountId {
        &self.account_id
    }

    pub fn policy(&self) -> &HttpPolicy {
        &self.policy
    }

    pub fn client(&self) -> &HttpClient {
        &self.client
    }

    pub fn blocked_for(&self) -> Option<Duration> {
        let until = (*self.shared.blocked_until.lock())?;
        let left = until.saturating_duration_since(Instant::now());
        (!left.is_zero()).then_some(left)
    }

    pub async fn send_json<T: DeserializeOwned>(
        &self,
        req: HttpRequest,
    ) -> Result<HttpResponse<T>, KeltaError> {
        let raw = self.send_text(req).await?;
        let body: T = if raw.body.trim().is_empty() {
            serde_json::from_value(serde_json::Value::Null)
        } else {
            serde_json::from_str(&raw.body)
        }
        .map_err(|e| KeltaError::upstream(format!("invalid JSON from {}: {e}", self.account_id)))?;
        Ok(HttpResponse {
            status: raw.status,
            headers: raw.headers,
            body,
            etag: raw.etag,
            not_modified: raw.not_modified,
        })
    }

    pub async fn send_text(&self, req: HttpRequest) -> Result<HttpResponse<String>, KeltaError> {
        let cache_key = (req.etag && req.method == Method::Get).then(|| cache_key(&req));
        let mut attempt = 0u32;
        loop {
            self.wait_unblocked().await?;
            match self.attempt(&req, cache_key.as_deref()).await {
                Attempt::Done(resp) => return Ok(resp),
                Attempt::Transport(err) => {
                    if err.code == ErrorCode::Timeout && req.idempotent && attempt < MAX_RETRIES {
                        let wait = self.backoff(attempt);
                        if wait <= INLINE_WAIT_MAX {
                            attempt += 1;
                            sleep_one_shot(wait).await;
                            continue;
                        }
                    }
                    return Err(err);
                }
                Attempt::Status { status, headers, body } => {
                    if let Some(wait) = self.classify_wait(req.idempotent, status, &headers, &body, attempt) {
                        if wait.rate_limit && !own_quota(&headers) {
                            self.block_for(wait.dur);
                        }
                        if attempt < MAX_RETRIES && wait.dur <= INLINE_WAIT_MAX {
                            attempt += 1;
                            sleep_one_shot(wait.dur).await;
                            continue;
                        }
                    }
                    return Err(status_error(status, &headers, &body));
                }
            }
        }
    }

    async fn wait_unblocked(&self) -> Result<(), KeltaError> {
        let Some(left) = self.blocked_for() else { return Ok(()) };
        if left <= INLINE_WAIT_MAX {
            sleep_one_shot(left).await;
            return Ok(());
        }
        Err(KeltaError::rate_limited(
            format!("{} is rate limited; retry in {} s", self.account_id, left.as_secs()),
            Some(left.as_millis() as u64),
        ))
    }

    fn block_for(&self, dur: Duration) {
        if dur.is_zero() {
            return;
        }
        let until = Instant::now() + dur;
        let mut g = self.shared.blocked_until.lock();
        if g.is_none_or(|cur| until > cur) {
            *g = Some(until);
        }
    }

    fn backoff(&self, attempt: u32) -> Duration {
        let factor = 1u32 << attempt.min(16);
        let raw = BACKOFF_BASE.saturating_mul(factor).min(self.policy.max_backoff);
        raw.mul_f64(0.75 + 0.5 * jitter_unit())
    }

    fn classify_wait(
        &self,
        idempotent: bool,
        status: u16,
        headers: &BTreeMap<String, String>,
        body: &str,
        attempt: u32,
    ) -> Option<Wait> {
        let max = self.policy.max_backoff;
        let hinted = wait_hint(headers).or_else(|| linear_reset(status, headers, body)).map(|d| d.min(max));
        if status == 429 || is_rate_limited(status, headers, body) {
            let dur = match hinted {
                Some(d) => d,
                None if is_secondary(body) || status == 403 => self.policy.secondary_backoff.min(max),
                None => self.backoff(attempt),
            };
            return Some(Wait { dur, rate_limit: true });
        }
        if status == 503
            && let Some(d) = hinted
        {
            return Some(Wait { dur: d, rate_limit: false });
        }
        if matches!(status, 502..=504) && idempotent {
            return Some(Wait { dur: self.backoff(attempt), rate_limit: false });
        }
        None
    }

    async fn attempt(&self, req: &HttpRequest, cache_key: Option<&str>) -> Attempt {
        let Ok(_permit) = self.shared.permits.acquire().await else {
            return Attempt::Transport(KeltaError::cancelled("http context closed"));
        };
        let mut rb = self.client.reqwest().request(req.method.to_reqwest(), &req.url);
        for (k, v) in &req.headers {
            rb = rb.header(k, v);
        }
        if !req.query.is_empty() {
            rb = rb.query(&req.query);
        }
        if let Some(j) = &req.json {
            rb = rb.json(j);
        }
        let cached = cache_key.and_then(|k| self.shared.etags.lock().get(k));
        if let Some(etag) = &cached
            && !req.headers.iter().any(|(k, _)| k.eq_ignore_ascii_case("if-none-match"))
        {
            rb = rb.header("If-None-Match", etag);
        }
        let resp = match rb.send().await {
            Ok(r) => r,
            Err(e) => return Attempt::Transport(map_reqwest_error(e)),
        };
        let status = resp.status().as_u16();
        let mut headers: BTreeMap<String, String> = resp
            .headers()
            .iter()
            .filter_map(|(k, v)| v.to_str().ok().map(|v| (k.as_str().to_ascii_lowercase(), v.to_owned())))
            .collect();
        let body = match resp.text().await {
            Ok(b) => b,
            Err(e) => return Attempt::Transport(map_reqwest_error(e)),
        };
        if status == 304
            && let Some(etag) = cached
            && let Some((cached_body, paging)) = cache_key.and_then(|k| self.shared.etags.lock().body(k))
        {
            for (k, v) in paging {
                headers.entry(k).or_insert(v);
            }
            return Attempt::Done(HttpResponse {
                status,
                headers,
                body: cached_body,
                etag: Some(etag),
                not_modified: true,
            });
        }
        if status == 304 {
            let etag = headers.get("etag").cloned();
            return Attempt::Done(HttpResponse {
                status,
                headers,
                body: String::new(),
                etag,
                not_modified: true,
            });
        }
        if !(200..300).contains(&status) {
            return Attempt::Status { status, headers, body };
        }
        self.note_rate_limit(&headers);
        let etag = headers.get("etag").cloned();
        if let (Some(key), Some(tag)) = (cache_key, &etag) {
            let paging = PAGING_HEADERS
                .iter()
                .filter_map(|&h| headers.get(h).map(|v| (h.to_owned(), v.clone())))
                .collect();
            self.shared.etags.lock().put(key.to_owned(), tag.clone(), body.clone(), paging);
        }
        Attempt::Done(HttpResponse { status, headers, body, etag, not_modified: false })
    }

    fn note_rate_limit(&self, headers: &BTreeMap<String, String>) {
        let remaining = header_u64(headers, &["x-ratelimit-remaining", "ratelimit-remaining"]);
        if remaining == Some(0)
            && !own_quota(headers)
            && let Some(reset) = reset_wait(headers)
        {
            self.block_for(reset.min(self.policy.max_backoff));
        }
    }
}

/// GitHub's search API has its own 30/min quota: draining it must not block the account's other calls.
fn own_quota(headers: &BTreeMap<String, String>) -> bool {
    headers.get("x-ratelimit-resource").is_some_and(|r| r == "search")
}

struct Wait {
    dur: Duration,
    rate_limit: bool,
}

fn cache_key(req: &HttpRequest) -> String {
    let mut k = req.url.clone();
    for (i, (a, b)) in req.query.iter().enumerate() {
        k.push(if i == 0 { '?' } else { '&' });
        k.push_str(a);
        k.push('=');
        k.push_str(b);
    }
    k
}

async fn sleep_one_shot(d: Duration) {
    if d.is_zero() {
        return;
    }
    tokio::time::sleep(d).await;
}

fn jitter_unit() -> f64 {
    use std::hash::{BuildHasher, RandomState};
    (RandomState::new().hash_one(0u8) >> 11) as f64 / (1u64 << 53) as f64
}

pub(crate) fn map_reqwest_error(e: reqwest::Error) -> KeltaError {
    if e.is_timeout() {
        KeltaError::timeout(format!("request timed out: {}", short(&e)))
    } else if e.is_connect() || e.is_request() {
        KeltaError::network(format!("network error: {}", short(&e)))
    } else if e.is_decode() || e.is_body() {
        KeltaError::upstream(format!("bad response body: {}", short(&e)))
    } else {
        KeltaError::network(short(&e))
    }
}

fn short(e: &reqwest::Error) -> String {
    let mut s = e.to_string();
    if let Some(u) = e.url() {
        s = s.replace(u.as_str(), &kelta_proto::redact::redact_url(u.as_str()));
    }
    s
}

fn header_u64(headers: &BTreeMap<String, String>, names: &[&str]) -> Option<u64> {
    names.iter().find_map(|n| headers.get(*n)).and_then(|v| v.trim().parse::<u64>().ok())
}

fn reset_wait(headers: &BTreeMap<String, String>) -> Option<Duration> {
    let v = header_u64(headers, &["x-ratelimit-reset", "ratelimit-reset"])?;
    if v > 1_000_000_000 {
        let now = time::OffsetDateTime::now_utc().unix_timestamp().max(0) as u64;
        Some(Duration::from_secs(v.saturating_sub(now)))
    } else {
        Some(Duration::from_secs(v))
    }
}

fn retry_after(headers: &BTreeMap<String, String>) -> Option<Duration> {
    let v = headers.get("retry-after")?.trim();
    if let Ok(secs) = v.parse::<u64>() {
        return Some(Duration::from_secs(secs));
    }
    let at = time::OffsetDateTime::parse(v, &time::format_description::well_known::Rfc2822).ok()?;
    let delta = (at - time::OffsetDateTime::now_utc()).whole_seconds();
    Some(Duration::from_secs(delta.max(0) as u64))
}

fn wait_hint(headers: &BTreeMap<String, String>) -> Option<Duration> {
    retry_after(headers).or_else(|| {
        let drained = header_u64(headers, &["x-ratelimit-remaining", "ratelimit-remaining"]) == Some(0);
        drained.then(|| reset_wait(headers)).flatten()
    })
}

fn is_secondary(body: &str) -> bool {
    let b = body.to_ascii_lowercase();
    b.contains("secondary rate limit") || b.contains("abuse detection")
}

fn is_rate_limited(status: u16, headers: &BTreeMap<String, String>, body: &str) -> bool {
    is_linear_rate_limited(status, body)
        || status == 403
            && (header_u64(headers, &["x-ratelimit-remaining", "ratelimit-remaining"]) == Some(0)
                || is_secondary(body))
}

fn is_linear_rate_limited(status: u16, body: &str) -> bool {
    status == 400 && body.contains("RATELIMITED")
}

fn linear_reset(status: u16, headers: &BTreeMap<String, String>, body: &str) -> Option<Duration> {
    let reset = header_u64(headers, &["x-ratelimit-requests-reset"])?;
    if !is_linear_rate_limited(status, body) {
        return None;
    }
    let now = time::OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000;
    Some(Duration::from_millis((i128::from(reset) - now).max(0) as u64))
}

pub fn retry_after_ms(headers: &BTreeMap<String, String>) -> Option<u64> {
    retry_after(headers).map(|d| d.as_millis() as u64)
}

pub fn status_error(status: u16, headers: &BTreeMap<String, String>, body: &str) -> KeltaError {
    let snippet: String = body.chars().take(300).collect();
    let code = match status {
        401 => ErrorCode::NeedsAuth,
        400 if body.contains("AUTHENTICATION_ERROR") => ErrorCode::NeedsAuth,
        403 if is_rate_limited(status, headers, body) => ErrorCode::RateLimited,
        403 => ErrorCode::PermissionDenied,
        404 => ErrorCode::NotFound,
        409 | 412 => ErrorCode::Conflict,
        400 if is_linear_rate_limited(status, body) => ErrorCode::RateLimited,
        400 | 422 => ErrorCode::InvalidArgument,
        429 => ErrorCode::RateLimited,
        408 | 504 => ErrorCode::Timeout,
        _ => ErrorCode::Upstream,
    };
    let mut cut = body.len().min(ERROR_BODY_MAX);
    while !body.is_char_boundary(cut) {
        cut -= 1;
    }
    let mut e = KeltaError::new(code, format!("HTTP {status}: {snippet}")).with_detail(
        serde_json::json!({ "status": status, "body": &body[..cut], "location": headers.get("location") }),
    );
    if code == ErrorCode::RateLimited {
        e.retry_after_ms =
            wait_hint(headers).or_else(|| linear_reset(status, headers, body)).map(|d| d.as_millis() as u64);
    }
    e
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn etag_cache_evicts_least_recently_used() {
        let mut c = EtagCache::new(2);
        c.put("a".into(), "1".into(), "A".into(), vec![]);
        c.put("b".into(), "2".into(), "B".into(), vec![]);
        assert!(c.get("a").is_some());
        c.put("c".into(), "3".into(), "C".into(), vec![]);
        assert!(c.get("b").is_none());
        assert!(c.get("a").is_some());
        assert!(c.get("c").is_some());
    }

    #[test]
    fn jitter_is_a_unit_fraction() {
        for _ in 0..100 {
            let j = jitter_unit();
            assert!((0.0..1.0).contains(&j));
        }
    }

    #[test]
    fn retry_after_forms() {
        let mut h = BTreeMap::new();
        h.insert("retry-after".to_owned(), "7".to_owned());
        assert_eq!(retry_after_ms(&h), Some(7000));
        h.insert("retry-after".to_owned(), "Wed, 21 Oct 2015 07:28:00 GMT".to_owned());
        assert_eq!(retry_after_ms(&h), Some(0));
    }

    #[test]
    fn reset_header_is_epoch_or_delta() {
        let mut h = BTreeMap::new();
        h.insert("x-ratelimit-remaining".to_owned(), "0".to_owned());
        h.insert("x-ratelimit-reset".to_owned(), "30".to_owned());
        assert_eq!(wait_hint(&h), Some(Duration::from_secs(30)));
        let in_20s = time::OffsetDateTime::now_utc().unix_timestamp() + 20;
        h.insert("x-ratelimit-reset".to_owned(), in_20s.to_string());
        let w = wait_hint(&h).unwrap();
        assert!(w >= Duration::from_secs(18) && w <= Duration::from_secs(20));
        h.insert("x-ratelimit-remaining".to_owned(), "12".to_owned());
        assert_eq!(wait_hint(&h), None);
    }

    #[test]
    fn debug_never_prints_tokens() {
        let r = HttpRequest::get("https://h/x?token=zzz").bearer("s3cret").header("PRIVATE-TOKEN", "glpat-1");
        let s = format!("{r:?}");
        assert!(!s.contains("s3cret") && !s.contains("glpat") && !s.contains("zzz"), "{s}");
    }
}
