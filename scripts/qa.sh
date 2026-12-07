#!/usr/bin/env bash
# BUILD_PLAN §7: the QA commands, in order. Run from anywhere; operates on the repo root.
# Usage: qa.sh [all|ui|rust] [package...]   (default all; CI runs the halves in separate jobs)
# Packages limit the Rust steps to those workspace packages (default: the whole workspace); scripts/ci-local.sh
# passes the affected ones. Rust tests use cargo-nextest (--retries 1, retried passes print as FLAKY) when it
# is installed, else cargo test.
# QA_KEEP_GOING=1 (set by ci-local.sh --keep-going): a failing step does not stop the run; every step runs and
# the run fails at the end, so one run lists every failure.
# QA_CLIPPY=0: no clippy (CI runs it in its own job); QA_CLIPPY=only: the rust part runs clippy alone, in the foreground.
# QA_UI_BUILD=0: the rust part writes a placeholder ui/dist instead of building the UI (CI's Rust jobs).
# With `all`, the UI checks run in the background during the Rust steps; their log prints when they end.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

part="${1:-all}"
case "$part" in all | ui | rust) ;; *) echo "usage: qa.sh [all|ui|rust] [package...]" >&2; exit 2 ;; esac
pkgs=("${@:2}")
want() { [[ "$part" == all || "$part" == "$1" ]]; }
section() { printf '\n==> %s\n' "$*"; }
qa_failed=0
# Runs one QA command. On failure it exits, or with QA_KEEP_GOING=1 notes the failure and carries on.
step() {
  "$@" && return 0
  fail $? "$*"
}
fail() { # fail <exit code> <command>
  [ "${QA_KEEP_GOING:-0}" = 1 ] || exit "$1"
  printf '\n==> FAILED (exit %s): %s\n' "$1" "$2"
  qa_failed=1
}

# tauri::generate_context! needs ui/dist. QA_UI_BUILD=0 (CI's Rust jobs; the `ui` job builds and checks the UI): with
# the rust part, a placeholder page instead of pnpm install + the UI build (#596).
if [[ "$part" == rust && "${QA_UI_BUILD:-1}" == 0 ]]; then
  [ -e ui/dist/index.html ] || { mkdir -p ui/dist && echo '<!doctype html><title>Kelta</title>' >ui/dist/index.html; }
else
  section "pnpm install --frozen-lockfile"
  step pnpm install --frozen-lockfile

  section "pnpm --filter @kelta/ui run build"
  step pnpm --filter @kelta/ui run build
fi

# check, lint and test are independent: run them at once, wait for all three, then print each log in order.
ui_checks() {
  local d i cmds=(check lint test) pids=() rcs=()
  d="$(mktemp -d "${TMPDIR:-/tmp}/kelta-qa-ui-checks.XXXXXX")"
  trap "rm -rf '$d'" EXIT  # ui_checks runs in a subshell (all) or in a shell with no EXIT trap (ui)
  for i in 0 1 2; do
    pnpm -r --if-present run "${cmds[$i]}" >"$d/$i.log" 2>&1 &
    pids[$i]=$!
  done
  for i in 0 1 2; do
    rcs[$i]=0
    wait "${pids[$i]}" || rcs[$i]=$?
  done
  for i in 0 1 2; do
    section "pnpm -r --if-present run ${cmds[$i]}"
    cat "$d/$i.log"
    [ "${rcs[$i]}" = 0 ] || fail "${rcs[$i]}" "pnpm -r --if-present run ${cmds[$i]}"
  done
}
ui_pid=
# Prints the log of the UI checks running alongside the Rust steps once they end; fails when they failed.
ui_wait() {
  [ -n "$ui_pid" ] || return 0
  local rc=0
  wait "$ui_pid" || rc=$?
  ui_pid=
  section "UI checks (ran alongside the Rust steps): $([ "$rc" = 0 ] && echo passed || echo "FAILED (exit $rc)")"
  cat "$ui_log"
  rm -f "$ui_log"
  return "$rc"
}
clippy_pid=
# Prints the log of clippy, which runs alongside the Rust tests, once it ends; fails when it failed.
clippy_wait() {
  [ -n "$clippy_pid" ] || return 0
  local rc=0
  wait "$clippy_pid" || rc=$?
  clippy_pid=
  section "cargo clippy (ran alongside the tests): $([ "$rc" = 0 ] && echo passed || echo "FAILED (exit $rc)")"
  cat "$clippy_log"
  rm -f "$clippy_log"
  return "$rc"
}
if [[ "$part" == all ]]; then
  ui_log="$(mktemp "${TMPDIR:-/tmp}/kelta-qa-ui.XXXXXX")"
  (qa_failed=0 && ui_checks && exit "$qa_failed") >"$ui_log" 2>&1 &
  ui_pid=$!
  # A failing Rust step exits early: still wait for the UI checks and show their log.
  trap 'rc=$?; ui_wait || rc=1; exit "$rc"' EXIT
elif want ui; then
  ui_checks
fi

# Scans both TypeScript and Rust sources; cheap, so it runs in every part.
section "bash scripts/check-no-timers.sh"
step bash scripts/check-no-timers.sh
step bash scripts/check-no-timers.test.sh
step bash scripts/update-manifest.test.sh
step python3 scripts/affected_test.py
step python3 scripts/set-version_test.py

if want rust; then
  if [ ${#pkgs[@]} -eq 0 ]; then
    scope=(--workspace) fmt_scope=(--all)
  else
    scope=() fmt_scope=()
    for p in "${pkgs[@]}"; do scope+=(-p "$p"); done
    fmt_scope=("${scope[@]}")
  fi
  # cargo test --doc fails on a package without a library target, and builds one that has `doctest = false`
  # (kelta-desktop: the whole of Tauri, for no doc test, #561): name only the doc-tested libraries.
  # An assignment, not `for p in $(...)`: a failing affected.py must stop the run, not silently skip the doc tests.
  libs=$(python3 scripts/affected.py libs ${pkgs[@]+"${pkgs[@]}"})
  doc_scope=()
  for p in $libs; do doc_scope+=(-p "$p"); done

  if [ "${QA_CLIPPY:-1}" != only ]; then
    section "cargo fmt ${fmt_scope[*]} -- --check"
    step cargo fmt "${fmt_scope[@]}" -- --check

    # A stale workspace-hack makes every distinct cargo invocation rebuild the workspace crates (#465).
    if command -v cargo-hakari >/dev/null 2>&1; then
      section "cargo hakari generate --diff, manage-deps --dry-run"
      step cargo hakari generate --diff
      step cargo hakari manage-deps --dry-run
    fi
  fi

  # clippy and the test build each wait on one crate at a time (kelta-proto, kelta-core) more than on the cores (#561):
  # clippy runs alongside the tui-sim, test and doc builds, in its own target dir so neither waits on the other's lock.
  # With QA_KEEP_GOING=1, a crate that fails does not stop clippy on the crates that do not depend on it.
  keep_going=
  [ "${QA_KEEP_GOING:-0}" != 1 ] || keep_going=--keep-going
  if [ "${QA_CLIPPY:-1}" = only ]; then
    section "cargo clippy ${scope[*]} --all-targets --locked -- -D warnings"
    step cargo clippy "${scope[@]}" --all-targets --locked --target-dir target/clippy $keep_going -- -D warnings
  elif [ "${QA_CLIPPY:-1}" != 0 ]; then
    section "cargo clippy ${scope[*]} --all-targets --locked -- -D warnings (in the background: its log follows the tests)"
    clippy_log="$(mktemp "${TMPDIR:-/tmp}/kelta-qa-clippy.XXXXXX")"
    cargo clippy "${scope[@]}" --all-targets --locked --target-dir target/clippy $keep_going -- -D warnings >"$clippy_log" 2>&1 &
    clippy_pid=$!
    # A failing step exits early: still wait for clippy and the UI checks, and show their logs.
    trap 'rc=$?; clippy_wait || rc=1; ui_wait || rc=1; exit "$rc"' EXIT
  fi

  if [ "${QA_CLIPPY:-1}" != only ]; then
    # Tests that exec a sibling binary (tui-sim for kelta-term, kelta-ctl for kelta-server, RUNTIME_DEPS in affected.py): build it
    # here, not inside a test's own nextest clock (#517). The tests find target/debug/<bin> and build nothing, or a cold
    # build of kelta-ctl runs under the 90 s test timeout when the scope is a package list that does not name it.
    runtime=$(python3 scripts/affected.py runtime ${pkgs[@]+"${pkgs[@]}"})
    for p in $runtime; do
      section "cargo build -p $p --locked"
      step cargo build -p "$p" --locked
    done

    # --no-fail-fast: one run lists every failing test, not just the first failing binary.
    if command -v cargo-nextest >/dev/null 2>&1; then
      section "cargo nextest run ${scope[*]} --locked --no-fail-fast --retries 1"
      step cargo nextest run "${scope[@]}" --locked --no-fail-fast --retries 1 --no-tests=warn
      if [ ${#doc_scope[@]} -gt 0 ]; then
        section "cargo test --doc ${doc_scope[*]} --locked"
        step cargo test --doc "${doc_scope[@]}" --locked --no-fail-fast
      fi
    else
      section "cargo test ${scope[*]} --locked --no-fail-fast (cargo-nextest not installed)"
      step cargo test "${scope[@]}" --locked --no-fail-fast
    fi
  fi
  step clippy_wait
fi

step ui_wait
if [ "$qa_failed" = 1 ]; then
  section "QA FAILED ($part): every step ran, the failures are marked FAILED above"
  exit 1
fi
section "QA passed ($part)"
