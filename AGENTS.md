This repository contains both a CLI and website for converting left to right Japanese text into vertical text

# Validation

After making changes validate them using:

```
cargo fmt --check &&
cargo test --locked &&
cargo clippy --all-targets --locked -- -D warnings
```

And running the website through pnpm if needed
