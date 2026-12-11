#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

docker build -f docker/ubuntu-build.Dockerfile -t kelta-ci .
docker build -f docker/sandbox-check.Dockerfile -t kelta-sandbox .
docker run --rm -v "$PWD":/src:ro -v kelta-cargo:/root/.cargo/registry -v kelta-pnpm:/root/.local/share/pnpm/store \
  -v kelta-sandbox-target:/work/target \
  kelta-sandbox bash -lc '
    set -euo pipefail
    rsync -a --delete --exclude target --exclude node_modules --exclude .git /src/ /work/ && cd /work
    pnpm install --frozen-lockfile
    pnpm --filter @kelta/ui run build
    # custom-protocol: serve ui/dist like a release build instead of the devUrl.
    cargo build -p kelta-desktop --features tauri/custom-protocol --locked
    dbus-run-session -- xvfb-run -a node fixtures/sandbox/run.mjs /work/target/debug/kelta
  '
