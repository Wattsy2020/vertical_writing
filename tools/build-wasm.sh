#!/bin/sh
set -eu

# Workers Builds supplies uv. Bootstrap Rust only on that ephemeral builder.
if [ -n "${WORKERS_CI:-}" ]; then
  export PATH="$HOME/.cargo/bin:$PATH"
  export RUSTUP_TOOLCHAIN=1.100.1
  if ! command -v rustup >/dev/null 2>&1; then
    mkdir -p target
    curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs -o target/rustup-init.sh
    sh target/rustup-init.sh -y --no-modify-path --default-toolchain none
  fi
  rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target wasm32-unknown-unknown
fi

uv run --locked python build_wasm.py
