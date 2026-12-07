#!/usr/bin/env bash
# RUSTC_WRAPPER of CI's test builds (#596). sccache hashes every CARGO_* variable, and cargo sets CARGO_PRIMARY_PACKAGE
# only on the packages named on the command line: a workspace crate built as a dependency in a PR would never hit the entry
# cache.yml wrote while building it as a primary one. rustc ignores the variable. bash, not sh: dash drops the variables
# whose names have a hyphen (CARGO_BIN_EXE_kelta-ctl).
exec env -u CARGO_PRIMARY_PACKAGE sccache "$@"
