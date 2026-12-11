use std::collections::BTreeMap;
use std::time::Duration;

pub mod auth;
mod ctx;
pub mod graphql;
pub mod markdown;
pub mod oauth;
pub mod provider;
pub mod util;

pub use auth::{AuthScheme, Authed};
pub use ctx::{HttpCtx, retry_after_ms, status_error};
pub use provider::ProviderFactory;

pub fn default_user_agent() -> String {
    format!("kelta/{}", env!("CARGO_PKG_VERSION"))
}

/// Start of every reqwest client: reqwest is built without a TLS provider (no aws-lc C build, #191), so
/// building a client before one is installed panics. Installs rustls' ring provider for the process.
#[allow(clippy::disallowed_methods)] // allowlisted: the one place a reqwest client starts
pub fn client_builder() -> reqwest::ClientBuilder {
    // Err = a provider is already installed (an earlier call, or the updater's ring one).
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder()
}

#[derive(Clone)]
pub struct HttpClient {
    inner: reqwest::Client,
}

impl HttpClient {
    pub fn new(user_agent: &str) -> Self {
        Self::with_timeout(user_agent, Some(Duration::from_secs(20)))
    }

    /// Like [`HttpClient::new`] with an explicit request timeout. `None` = no client-side timeout
    /// and no connection pooling, so the client arms no timer at all (tests that run under paused
    /// tokio time would otherwise see the clock auto-advance to reqwest's own timers).
    pub fn with_timeout(user_agent: &str, timeout: Option<Duration>) -> Self {
        let mut b = client_builder()
            .user_agent(user_agent)
            .pool_idle_timeout(Duration::from_secs(30))
            .redirect(redirect_policy());
        match timeout {
            Some(t) => b = b.timeout(t),
            None => b = b.pool_max_idle_per_host(0),
        }
        let inner = b.build().unwrap_or_else(|e| {
            tracing::warn!(error = %e, "http client builder failed; using defaults");
            // Never reqwest's default policy, which re-sends token headers on redirects.
            client_builder()
                .redirect(redirect_policy())
                .build()
                .unwrap_or_else(|e| panic!("cannot build an http client: {e}"))
        });
        Self { inner }
    }

    pub fn reqwest(&self) -> &reqwest::Client {
        &self.inner
    }
}

/// reqwest strips only Authorization on cross-host redirects, not PRIVATE-TOKEN etc.
fn redirect_policy() -> reqwest::redirect::Policy {
    reqwest::redirect::Policy::custom(|a| {
        // Ten hops, as reqwest's default policy: a no-timeout client must not loop forever.
        if a.previous().len() <= 10
            && a.previous().last().is_some_and(|p| redirect_keeps_secrets_safe(p, a.url()))
        {
            a.follow()
        } else {
            a.stop()
        }
    })
}

fn redirect_keeps_secrets_safe(from: &reqwest::Url, to: &reqwest::Url) -> bool {
    let (fp, tp) = (from.port_or_known_default(), to.port_or_known_default());
    let upgrade = from.scheme() == "http" && to.scheme() == "https" && fp == Some(80) && tp == Some(443);
    from.host_str() == to.host_str()
        && (fp == tp || upgrade)
        && !(from.scheme() == "https" && to.scheme() != "https")
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpPolicy {
    pub max_concurrent: usize,
    pub max_backoff: Duration,
    pub secondary_backoff: Duration,
    pub etag_capacity: usize,
}

impl Default for HttpPolicy {
    fn default() -> Self {
        Self {
            max_concurrent: 4,
            max_backoff: Duration::from_secs(600),
            secondary_backoff: Duration::from_secs(60),
            etag_capacity: 256,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    Get,
    Post,
    Put,
    Patch,
    Delete,
    Head,
}

impl Method {
    fn to_reqwest(self) -> reqwest::Method {
        match self {
            Self::Get => reqwest::Method::GET,
            Self::Post => reqwest::Method::POST,
            Self::Put => reqwest::Method::PUT,
            Self::Patch => reqwest::Method::PATCH,
            Self::Delete => reqwest::Method::DELETE,
            Self::Head => reqwest::Method::HEAD,
        }
    }

    pub fn is_idempotent(self) -> bool {
        matches!(self, Self::Get | Self::Head | Self::Put | Self::Delete)
    }
}

#[derive(Clone, PartialEq)]
pub struct HttpRequest {
    pub method: Method,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub query: Vec<(String, String)>,
    pub json: Option<serde_json::Value>,
    pub etag: bool,
    pub idempotent: bool,
}

fn is_secret_header(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n == "authorization" || n == "private-token" || n == "x-redmine-api-key" || n.contains("token")
}

impl std::fmt::Debug for HttpRequest {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let headers: Vec<(&str, &str)> = self
            .headers
            .iter()
            .map(|(k, v)| (k.as_str(), if is_secret_header(k) { "[redacted]" } else { v.as_str() }))
            .collect();
        f.debug_struct("HttpRequest")
            .field("method", &self.method)
            .field("url", &kelta_proto::redact::redact_url(&self.url))
            .field("headers", &headers)
            .field("query", &self.query.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>())
            .field("json", &self.json.is_some())
            .field("etag", &self.etag)
            .finish()
    }
}

impl HttpRequest {
    pub fn new(method: Method, url: impl Into<String>) -> Self {
        Self {
            method,
            url: url.into(),
            headers: Vec::new(),
            query: Vec::new(),
            json: None,
            etag: false,
            idempotent: method.is_idempotent(),
        }
    }
    pub fn get(url: impl Into<String>) -> Self {
        Self::new(Method::Get, url)
    }
    pub fn post(url: impl Into<String>) -> Self {
        Self::new(Method::Post, url)
    }
    pub fn put(url: impl Into<String>) -> Self {
        Self::new(Method::Put, url)
    }
    pub fn patch(url: impl Into<String>) -> Self {
        Self::new(Method::Patch, url)
    }
    pub fn delete(url: impl Into<String>) -> Self {
        Self::new(Method::Delete, url)
    }
    pub fn header(mut self, k: impl Into<String>, v: impl Into<String>) -> Self {
        self.headers.push((k.into(), v.into()));
        self
    }
    pub fn bearer(self, token: &str) -> Self {
        self.header("Authorization", format!("Bearer {token}"))
    }
    pub fn basic(self, user: &str, password: &str) -> Self {
        use base64::Engine as _;
        let enc = base64::engine::general_purpose::STANDARD.encode(format!("{user}:{password}"));
        self.header("Authorization", format!("Basic {enc}"))
    }
    pub fn query(mut self, k: impl Into<String>, v: impl Into<String>) -> Self {
        self.query.push((k.into(), v.into()));
        self
    }
    pub fn json(mut self, body: serde_json::Value) -> Self {
        self.json = Some(body);
        self
    }
    pub fn with_etag(mut self) -> Self {
        self.etag = true;
        self
    }
    pub fn idempotent(mut self) -> Self {
        self.idempotent = true;
        self
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct HttpResponse<T> {
    pub status: u16,
    pub headers: BTreeMap<String, String>,
    pub body: T,
    pub etag: Option<String>,
    pub not_modified: bool,
}

#[cfg(test)]
mod tests {
    use super::redirect_keeps_secrets_safe as ok;

    #[test]
    fn redirects_stay_on_the_host_and_never_downgrade_to_http() {
        let u = |s: &str| reqwest::Url::parse(s).unwrap();
        assert!(ok(&u("https://git.acme.com/a"), &u("https://git.acme.com/b")));
        assert!(ok(&u("http://127.0.0.1:8080/a"), &u("http://127.0.0.1:8080/b")));
        assert!(ok(&u("http://git.acme.com/a"), &u("https://git.acme.com/b")), "upgrade is fine");
        assert!(!ok(&u("https://git.acme.com/a"), &u("http://git.acme.com/b")));
        assert!(!ok(&u("https://git.acme.com/a"), &u("https://evil.test/b")));
        assert!(ok(&u("https://git.acme.com/a"), &u("https://git.acme.com:443/b")));
        assert!(!ok(&u("https://git.acme.com/a"), &u("https://git.acme.com:8443/b")), "other port");
        assert!(!ok(&u("http://127.0.0.1:8080/a"), &u("http://127.0.0.1:9090/b")));
        assert!(!ok(&u("http://git.acme.com:8080/a"), &u("https://git.acme.com/b")));
    }
}
