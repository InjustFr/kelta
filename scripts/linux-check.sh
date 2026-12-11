#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

image=ghcr.io/injustfr/kelta-ci:latest
docker pull -q "$image" || docker build -f docker/ubuntu-build.Dockerfile -t "$image" .
docker run --rm -v "$PWD":/src:ro -v kelta-cargo:/root/.cargo/registry -v kelta-pnpm:/root/.local/share/pnpm/store \
  -v kelta-linux-target:/work/target \
  "$image" bash -lc 'rsync -a --delete --exclude target --exclude node_modules --exclude .git /src/ /work/ && cd /work && bash scripts/qa.sh "$@"' qa "$@"
