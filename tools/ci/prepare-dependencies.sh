#!/usr/bin/env bash
set -eu

# These installs share no outputs. Join both before frozen Nx discovery,
# even if Yarn fails, and propagate either failure to the workflow.
(
  rustup toolchain install 1.100.1 --profile minimal "$@"
  cargo fetch --locked
) &
rust_pid=$!

yarn_status=0
yarn install --immutable || yarn_status=$?
wait "$rust_pid"
exit "$yarn_status"
