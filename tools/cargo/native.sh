#!/bin/sh
# Nx calls this from the workspace root. Cargo remains directly usable.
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
[ "$#" -eq 3 ] || exit 2
action=$1
crate=$2
profile=$3
case "$crate" in
  modeling-core|modeling-metamodel) crate_root="$root/packages/$crate/rust" ;;
  *) exit 2 ;;
esac
# Nx targets use the stable capability name. Cargo selects the package owned
# by that directory, including when replaying the original release.
package=$(sed -n '/^\[package\]$/,/^\[/s/^name = "\([^"]*\)"$/\1/p' "$crate_root/Cargo.toml")
case "$package" in
  "$crate"|"anarchitects-$crate") ;;
  *) echo "Unexpected Cargo package in $crate_root" >&2; exit 1 ;;
esac
case "$action/$profile" in build/dev|build/release|test/test) ;; *) exit 2 ;; esac
# A cache miss for a changed SDK or toolchain must not reuse Cargo fingerprints
# or linked objects from the old environment.
work="$root/tmp/cargo/$crate/$host/$profile/$action/${NX_TASK_HASH:-direct}"
set -- "$action" --frozen --manifest-path "$root/Cargo.toml" --package "$package" \
  --profile "$profile" --target "$host" --target-dir "$work"
if [ "$action" = build ] && [ "$crate" = modeling-metamodel ]; then
  set -- "$@" --lib --example binding_probe
fi
native cargo --config "$root/.cargo/config.toml" "$@"
if [ "$action" = build ]; then
  directory=debug
  if [ "$profile" = release ]; then directory=release; fi
  compiled="$work/$host/$directory"
  output="$crate_root/dist/native/$profile"
  mkdir -p "$output"
  library=lib$(printf '%s' "$package" | tr '-' '_').rlib
  cp "$compiled/$library" "$output/$library"
  # A build over an older checkout must not cache both package identities.
  stem=$(printf '%s' "$crate" | tr '-' '_')
  for previous in "lib$stem.rlib" "libanarchitects_$stem.rlib"; do
    if [ "$previous" != "$library" ]; then rm -f "$output/$previous"; fi
  done
  if [ "$crate" = modeling-metamodel ]; then
    cp "$compiled/examples/binding_probe" "$output/binding_probe"
  fi
fi
