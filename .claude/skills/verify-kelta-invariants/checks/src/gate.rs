use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use kelta_proto::error::KeltaError;
use kelta_proto::api::Tracker;
use kelta_proto::events::BusEvent;
use kelta_proto::ext::BlockingOutcome;
use kelta_proto::settings::{TrackerBinding, TrackerView};
use kelta_proto::tracker::*;
use kelta_proto_testing::FakeTracker;
use kelta_work::WorkHost;
use serde_json::Value;
use tokio::sync::Semaphore;

pub struct Gate {
    arrived: Semaphore,
    go: Semaphore,
}

impl Gate {
    pub fn new() -> Arc<Self> {
        Arc::new(Self { arrived: Semaphore::new(0), go: Semaphore::new(0) })
    }

    async fn pass(&self) {
        self.arrived.add_permits(1);
        self.go.acquire().await.unwrap().forget();
    }

    pub async fn reached(&self) {
        tokio::time::timeout(Duration::from_secs(10), self.arrived.acquire())
            .await
            .expect("the gated call never came")
            .unwrap()
            .forget();
    }

    pub fn open(&self) {
        self.go.add_permits(1000);
    }
}

pub struct SlowTracker {
    pub inner: Arc<FakeTracker>,
    pub call: &'static str,
    pub gate: Arc<Gate>,
}

impl SlowTracker {
    async fn at(&self, call: &str) {
        if call == self.call {
            self.gate.pass().await;
        }
    }
}

#[async_trait]
impl Tracker for SlowTracker {
    fn kind(&self) -> TrackerKind {
        self.inner.kind()
    }
    fn caps(&self) -> TrackerCaps {
        self.inner.caps()
    }
    async fn me(&self) -> Result<User, KeltaError> {
        self.inner.me().await
    }
    async fn list(&self, v: &TrackerView, c: Option<Cursor>) -> Result<Page<Ticket>, KeltaError> {
        self.inner.list(v, c).await
    }
    async fn get(&self, t: &TicketRef) -> Result<TicketDetail, KeltaError> {
        let r = self.inner.get(t).await;
        self.at("get").await;
        r
    }
    async fn columns(&self, b: &TrackerBinding) -> Result<Vec<Column>, KeltaError> {
        self.inner.columns(b).await
    }
    async fn transitions(&self, t: &TicketRef) -> Result<Vec<Transition>, KeltaError> {
        self.inner.transitions(t).await
    }
    async fn transition(&self, t: &TicketRef, id: &str, f: Option<Value>) -> Result<Ticket, KeltaError> {
        self.inner.transition(t, id, f).await
    }
    async fn comment(&self, t: &TicketRef, md: &str) -> Result<(), KeltaError> {
        self.inner.comment(t, md).await
    }
    async fn assign(&self, t: &TicketRef, who: Assignee) -> Result<Ticket, KeltaError> {
        let r = self.inner.assign(t, who).await;
        self.at("assign").await;
        r
    }
    fn browser_url(&self, t: &TicketRef) -> String {
        self.inner.browser_url(t)
    }
    fn branch_key(&self, t: &TicketRef) -> String {
        self.inner.branch_key(t)
    }
}

pub struct SlowTriggers(pub Arc<Gate>);

#[async_trait]
impl WorkHost for SlowTriggers {
    async fn ensure_http(&self) -> Result<u16, KeltaError> {
        Err(KeltaError::unsupported("no http in the checks"))
    }
    fn release_http(&self) {}
    fn mcp_tools(&self) -> Vec<String> {
        Vec::new()
    }
    async fn run_blocking(&self, _ev: &BusEvent) -> Result<BlockingOutcome, KeltaError> {
        self.0.pass().await;
        Ok(BlockingOutcome::Proceed { patch: None })
    }
}

pub async fn until(what: &str, mut f: impl FnMut() -> bool) -> Result<(), String> {
    for _ in 0..500 {
        if f() {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    Err(format!("never happened: {what}"))
}
