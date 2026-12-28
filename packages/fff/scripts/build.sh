#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
rev=3a8d621eaaa938c72724d9b9c280cf9bbb749c0b
toolchain=1.100.0
toolchain_commit=0ef1bc386059596dada8fb65b50425aab2ea637a
# The archive is ignored by Git and can outlive a checkout or a pin change.
fingerprint() {
  shasum -a 256 scripts/build.sh cpp/fff.h FFF-LICENSE lib/libfff_c.a
}
if [[ ${1:-} == --if-needed && -f lib/libfff_c.a && -f lib/build.sha256 ]] &&
   fingerprint | cmp -s - lib/build.sha256; then
  exit 0
fi
work=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$work"' EXIT
git -C "$work" init -q
git -C "$work" fetch --depth=1 https://github.com/dmtrKovalenko/fff.git "$rev"
git -C "$work" checkout -q --detach "$rev"
cmp cpp/fff.h "$work/crates/fff-c/include/fff.h"
cmp FFF-LICENSE "$work/LICENSE"
rustup toolchain install "$toolchain" --profile minimal --component llvm-tools-preview --target aarch64-apple-darwin,x86_64-apple-darwin
[[ $(rustc +"$toolchain" -vV) == *"commit-hash: $toolchain_commit"* ]] || { echo "Rust $toolchain is not the pinned compiler." >&2; exit 1; }
cd "$work"
# Compiled code names its source files. Published libraries must not tell who built them.
cargo_home=$(cd "${CARGO_HOME:-$HOME/.cargo}" && pwd -P)
separator=$'\x1f'
export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$HOME=/home${separator}--remap-path-prefix=$cargo_home=/cargo${separator}--remap-path-prefix=$work=/fff"
export CFLAGS="-ffile-prefix-map=$HOME=/home -ffile-prefix-map=$cargo_home=/cargo -ffile-prefix-map=$work=/fff"
export CXXFLAGS="$CFLAGS"
export MACOSX_DEPLOYMENT_TARGET=14.0
export CARGO_TARGET_DIR="$work/target"
# Keep upstream fat LTO while optimizing the static library for app size.
CARGO_PROFILE_RELEASE_OPT_LEVEL=z cargo +"$toolchain" build --locked --release -j 6 -p fff-c \
  --target aarch64-apple-darwin --target x86_64-apple-darwin
mkdir -p "$root/lib"
# Share the unwind personality with other Rust libraries linked into the app.
host=$(rustc +"$toolchain" -vV | sed -n 's/^host: //p')
objcopy="$(rustc +"$toolchain" --print sysroot)/lib/rustlib/$host/bin/llvm-objcopy"
for arch in aarch64 x86_64; do
  "$objcopy" --weaken-symbol=_rust_eh_personality \
    "target/$arch-apple-darwin/release/libfff_c.a" "$work/$arch.a"
done
lipo -create "$work/aarch64.a" "$work/x86_64.a" -output "$work/libfff_c.a"
strip -S "$work/libfff_c.a"
lipo "$work/libfff_c.a" -verify_arch arm64
lipo "$work/libfff_c.a" -verify_arch x86_64
for folder in "$HOME" "$cargo_home" "$work"; do
  if grep -qaF "$folder/" "$work/libfff_c.a"; then echo "libfff_c.a names $folder." >&2; exit 1; fi
done
mv "$work/libfff_c.a" "$root/lib/"
cd "$root"
fingerprint > lib/build.sha256
