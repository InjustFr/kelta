#![allow(clippy::unwrap_used, clippy::expect_used, clippy::disallowed_methods)] // test helpers outside #[test] fns

mod attempts;
mod claim;
mod claude_files;
mod common;
mod fix_loop;
mod git_ops;
mod notes;
mod nvim_rpc;
mod queue;
mod saga;
mod ship;
mod signals;
