#![allow(clippy::unwrap_used, clippy::expect_used, clippy::disallowed_methods)] // test helpers outside #[test] fns

mod ack_timeout;
mod claude_mcp;
mod common;
mod daemon;
mod feeds;
mod layout;
mod oauth;
mod outcomes;
mod park;
mod projects;
mod providers;
mod real_claude;
mod restore;
mod scheduler;
mod sources;
mod spawn;
mod status;
mod store;
mod tags;
mod workflows;
