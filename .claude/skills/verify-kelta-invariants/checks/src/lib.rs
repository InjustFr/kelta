#![cfg(test)]
#![allow(dead_code, clippy::unwrap_used)]

#[path = "../../../../../crates/kelta-work/tests/it/common/mod.rs"]
mod work_fixture;

#[path = "../../../../../crates/kelta-core/tests/it/common/mod.rs"]
mod core_fixture;

mod claims;
mod finish;
mod gate;
mod held;
mod restart;
mod rng;
