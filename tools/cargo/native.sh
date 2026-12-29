#!/bin/sh
# Only the explicit cached tests use this environment and fingerprint.
set -eu
root=$(pwd -P)
pin=$(sed -n 's/^channel = "\([^"]*\)"$/\1/p' rust-toolchain.toml)
rust_bin=$(dirname "$(command -v rustc)")
cargo_bin=$(dirname "$(command -v cargo)")
# Start outside the checkout so ancestor and user Cargo configs cannot override
# the tracked config. Share only the registry needed for frozen workspace resolution.
cargo_home=$(mktemp -d)
trap 'rm -rf "$cargo_home"' EXIT
registry_index=${CARGO_HOME:-$HOME/.cargo}/registry/index
if [ -d "$registry_index" ]; then
  mkdir "$cargo_home/registry"
  ln -s "$(cd "$registry_index" && pwd -P)" "$cargo_home/registry/index"
fi
cd /
native() {
  env -i HOME="$HOME" PATH="$rust_bin:$cargo_bin:/usr/bin:/bin" \
    RUSTUP_HOME="${RUSTUP_HOME:-$HOME/.rustup}" RUSTUP_TOOLCHAIN="$pin" \
    CARGO_HOME="$cargo_home" "$@"
}
compiler=$(native rustc -vV)
cargo_version=$(native cargo -vV)
if ! printf '%s\n' "$compiler" | grep -Fxq "release: $pin" ||
   ! printf '%s\n' "$cargo_version" | grep -Fxq "release: $pin"; then
  echo "Expected rustc and cargo $pin" >&2
  exit 1
fi
host=$(printf '%s\n' "$compiler" | sed -n 's/^host: //p')
if [ "$1" = fingerprint ]; then
  # Native debug artifacts can embed the checkout and toolchain paths.
  printf '%s\n' "$root" "$rust_bin" "$cargo_bin" "$compiler" "$cargo_version"
  native rustc --print sysroot
  native cc --version
  if [ "$(uname -s)" = Darwin ]; then
    # Query the selected SDK itself. With both Xcode and Command Line Tools,
    # a second xcrun lookup can ask the other installation for its version.
    sdk=$(native xcrun --show-sdk-path)
    printf '%s\n' "$sdk"
    native plutil -extract Version raw "$sdk/SDKSettings.plist"
    native ld -version_details
  else
    native ld --version
  fi
  exit 0
fi
[ "$#" -eq 2 ] && [ "$1" = test ] || exit 2
case "$2" in modeling-core|modeling-metamodel) ;; *) exit 2 ;; esac
# A changed SDK or toolchain must not reuse Cargo fingerprints or linked objects.
native cargo --config "$root/.cargo/config.toml" test --frozen \
  --manifest-path "$root/packages/$2/rust/Cargo.toml" --target "$host" \
  --target-dir "$root/tmp/cargo/$2/$host/test/${NX_TASK_HASH:-direct}"
