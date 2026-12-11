use std::time::{Duration, Instant};

use kelta_proto::term::{ACK_TIMEOUT_MS, HIGH_WATERMARK, LOW_WATERMARK};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DataAction {
    Send,
    Drop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AckAction {
    Ignored,
    Accepted,
    CatchUp,
}

#[derive(Debug, Clone)]
pub struct Flow {
    generation: u32,
    attached: bool,
    inflight: u32,
    paused: bool,
    deadline: Option<Instant>,
    high: u32,
    low: u32,
    timeout: Duration,
}

impl Default for Flow {
    fn default() -> Self {
        Self::with_limits(HIGH_WATERMARK, LOW_WATERMARK, Duration::from_millis(ACK_TIMEOUT_MS))
    }
}

impl Flow {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_limits(high: u32, low: u32, timeout: Duration) -> Self {
        Self {
            generation: 0,
            attached: false,
            inflight: 0,
            paused: false,
            deadline: None,
            high,
            low,
            timeout,
        }
    }

    pub fn attach(&mut self) -> u32 {
        self.generation = self.generation.wrapping_add(1).max(1);
        self.attached = true;
        self.inflight = 0;
        self.paused = false;
        self.deadline = None;
        self.generation
    }

    pub fn detach(&mut self, generation: u32) -> bool {
        if !self.attached || (generation != self.generation && generation != kelta_proto::api::ANY_VIEW) {
            return false;
        }
        self.drop_view();
        true
    }

    pub fn drop_view(&mut self) {
        self.attached = false;
        self.inflight = 0;
        self.paused = false;
        self.deadline = None;
    }

    pub fn attached(&self) -> bool {
        self.attached
    }

    pub fn inflight(&self) -> u32 {
        self.inflight
    }

    pub fn paused(&self) -> bool {
        self.paused
    }

    pub fn deadline(&self) -> Option<Instant> {
        self.deadline
    }

    pub fn on_data(&mut self, n: usize, now: Instant) -> DataAction {
        if !self.attached || self.paused {
            return DataAction::Drop;
        }
        let n = u32::try_from(n).unwrap_or(u32::MAX);
        if self.inflight.saturating_add(n) <= self.high {
            self.inflight += n;
            self.arm(now);
            DataAction::Send
        } else {
            self.paused = true;
            DataAction::Drop
        }
    }

    pub fn snapshot_sent(&mut self, len: usize, now: Instant) {
        if !self.attached {
            return;
        }
        self.inflight = self.inflight.saturating_add(u32::try_from(len).unwrap_or(u32::MAX));
        self.paused = false;
        self.arm(now);
    }

    pub fn on_ack(&mut self, generation: u32, bytes: u32, now: Instant) -> AckAction {
        if !self.attached || generation != self.generation {
            return AckAction::Ignored;
        }
        self.inflight = self.inflight.saturating_sub(bytes);
        if self.inflight == 0 {
            self.deadline = None;
        } else if bytes > 0 {
            self.deadline = Some(now + self.timeout);
        }
        if self.paused && self.inflight < self.low { AckAction::CatchUp } else { AckAction::Accepted }
    }

    pub fn on_exit(&mut self) -> bool {
        if !self.attached {
            return false;
        }
        self.paused = true;
        self.inflight < self.low
    }

    pub fn check_deadline(&mut self, now: Instant) -> Option<u32> {
        match self.deadline {
            Some(d) if now >= d && self.attached && self.inflight > 0 => {
                self.deadline = None;
                Some(self.generation)
            }
            Some(d) if now >= d => {
                self.deadline = None;
                None
            }
            _ => None,
        }
    }

    fn arm(&mut self, now: Instant) {
        if self.inflight > 0 && self.deadline.is_none() {
            self.deadline = Some(now + self.timeout);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_view_drops_everything() {
        let mut f = Flow::new();
        assert_eq!(f.on_data(10, Instant::now()), DataAction::Drop);
        assert_eq!(f.on_ack(1, 10, Instant::now()), AckAction::Ignored);
        assert_eq!(f.inflight(), 0);
    }

    #[test]
    fn high_watermark_pauses_and_low_resumes_with_snapshot() {
        let now = Instant::now();
        let mut f = Flow::new();
        let g = f.attach();
        let mut sent = 0u32;
        while f.on_data(64 * 1024, now) == DataAction::Send {
            sent += 64 * 1024;
            assert!(f.inflight() <= HIGH_WATERMARK);
        }
        assert_eq!(sent, HIGH_WATERMARK);
        assert!(f.paused());
        assert_eq!(f.on_data(1, now), DataAction::Drop);
        assert_eq!(f.inflight(), HIGH_WATERMARK);
        assert_eq!(f.on_ack(g, 128 * 1024, now), AckAction::Accepted);
        assert!(f.paused());
        assert_eq!(f.on_ack(g, 100 * 1024, now), AckAction::CatchUp);
        f.snapshot_sent(5000, now);
        assert!(!f.paused());
        assert_eq!(f.inflight(), 28 * 1024 + 5000);
        assert_eq!(f.on_data(10, now), DataAction::Send);
    }

    #[test]
    fn stale_generation_acks_are_ignored() {
        let now = Instant::now();
        let mut f = Flow::new();
        let g1 = f.attach();
        assert_eq!(f.on_data(100, now), DataAction::Send);
        let g2 = f.attach();
        assert_ne!(g1, g2);
        assert_eq!(f.inflight(), 0);
        assert_eq!(f.on_ack(g1, 100, now), AckAction::Ignored);
        assert!(!f.detach(g1));
        assert!(f.attached());
        assert!(f.detach(g2));
        assert!(!f.attached());
    }

    #[test]
    fn watchdog_armed_only_while_in_flight() {
        let t0 = Instant::now();
        let mut f = Flow::with_limits(1000, 100, Duration::from_secs(5));
        let g = f.attach();
        assert_eq!(f.deadline(), None);
        f.on_data(10, t0);
        assert_eq!(f.deadline(), Some(t0 + Duration::from_secs(5)));
        f.on_data(10, t0 + Duration::from_secs(1));
        assert_eq!(f.deadline(), Some(t0 + Duration::from_secs(5)));
        f.on_ack(g, 5, t0 + Duration::from_secs(2));
        assert_eq!(f.deadline(), Some(t0 + Duration::from_secs(7)));
        assert_eq!(f.check_deadline(t0 + Duration::from_secs(6)), None);
        assert_eq!(f.check_deadline(t0 + Duration::from_secs(7)), Some(g));
        assert_eq!(f.deadline(), None);
        assert_eq!(f.check_deadline(t0 + Duration::from_secs(60)), None);
        f.on_data(1, t0);
        f.on_ack(g, 1000, t0);
        assert_eq!(f.inflight(), 0);
        assert_eq!(f.deadline(), None);
    }

    #[test]
    fn exit_pauses_until_caught_up() {
        let now = Instant::now();
        let mut f = Flow::new();
        assert!(!f.on_exit(), "no view");
        let g = f.attach();
        assert!(f.on_exit(), "nothing in flight: snapshot now");
        f.snapshot_sent(10, now);
        f.on_data(200 * 1024, now);
        assert!(!f.on_exit(), "above LOW: deferred");
        assert!(f.paused());
        assert_eq!(f.on_ack(g, 200 * 1024, now), AckAction::CatchUp);
    }

    #[test]
    fn detach_resets_state() {
        let now = Instant::now();
        let mut f = Flow::new();
        let g = f.attach();
        f.on_data(HIGH_WATERMARK as usize + 1, now);
        assert!(f.paused());
        assert!(f.detach(g));
        assert!(!f.paused());
        assert_eq!(f.inflight(), 0);
        assert_eq!(f.deadline(), None);
        let g = f.attach();
        assert!(!f.detach(g.wrapping_sub(1)));
        assert!(f.detach(kelta_proto::api::ANY_VIEW));
        assert!(!f.attached());
    }
}
