#!/bin/bash
set -u
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fail=0
bad() { echo "  BROKEN: $1"; fail=1; }

for v in $(env | sed -n 's/^\(KELTA_[A-Za-z0-9_]*\)=.*/\1/p'); do unset "$v"; done

jar="$HOME/.cache/tla/tla2tools-1.7.4.jar"
sum=936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88
if [ ! -f "$jar" ]; then
  mkdir -p "$(dirname "$jar")"
  curl -fsSL -o "$tmp/tla.jar" https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar &&
    mv "$tmp/tla.jar" "$jar"
fi
[ "$(shasum -a 256 "$jar" | cut -d' ' -f1)" = "$sum" ] || { echo "$jar does not match its checksum"; exit 2; }

tlc() {
  (cd "$here/tla" && java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -metadir "$tmp/states" -config "$1.cfg" "$2.tla") > "$tmp/out" 2>&1
}
holds() {
  echo "model $1: $3"
  tlc "$1" "$2" || { bad "$1"; sed -n '/^Error/,$p' "$tmp/out"; }
}
breaks() {
  echo "model $1: $4"
  tlc "$1" "$2"
  if [ $? -eq 0 ]; then bad "$1 holds now: $3 no longer breaks, see 'Known findings' in SKILL.md"
  elif ! grep -q "Invariant $3 is violated" "$tmp/out"; then bad "$1 did not run"; sed -n '/rror/,$p' "$tmp/out"; fi
}
holds  Claims-code                Claims      "a ticket has one holder"
breaks Claims-broken              Claims      OneHolder "(must break: a claim that looks, then writes)"
breaks Claims-finding             Claims      OnlyTheOwnerEndsAClaim "(known finding 1)"
holds  Claims-repaired            Claims      "the repair of finding 1 is enough"
breaks HeldMessage-finding-lost   HeldMessage NeverLostInSilence "(known finding 2)"
breaks HeldMessage-finding-busy   HeldMessage HeldIsDelivered "(known finding 3)"
breaks HeldMessage-finding-twice  HeldMessage NeverSentTwice "(known finding 3)"
holds  HeldMessage-repaired       HeldMessage "the repairs of findings 2 and 3 are enough"

cp "$repo/Cargo.lock" "$here/checks/Cargo.lock"
export CARGO_TARGET_DIR="$repo/target/verify-kelta"
cargo_test() { cargo test --offline --quiet --manifest-path "$here/checks/Cargo.toml" -- "$@"; }

echo "real code: promises"
cargo_test --skip finding_ --nocapture > "$tmp/out" 2>&1 || bad "a promise, see below"
grep -v '^$' "$tmp/out"

echo "real code: known findings (each must still fail)"
cargo_test finding_ --format pretty > "$tmp/out" 2>&1
[ "$(grep -c '^test .*finding_.* FAILED$' "$tmp/out")" -gt 0 ] || { bad "the findings did not run"; cat "$tmp/out"; }
grep '^test .*finding_' "$tmp/out"
for t in $(sed -n 's/^test \(.*finding_.*\) \.\.\. ok$/\1/p' "$tmp/out"); do
  bad "$t passes: the finding is repaired. Drop finding_ from its name and update SKILL.md"
done

[ $fail -eq 0 ] && echo "ALL CHECKS HOLD (known findings unchanged)" || echo "SOME CHECKS ARE BROKEN"
exit $fail
