FROM python:3.11-slim-trixie@sha256:7032841967d07aa3353905945dc186901c89b6b319c61425f4439f677a4a8a34 AS dictionary
WORKDIR /build
COPY build_native.py compact_dictionary.py uv.lock ./
RUN python - > dict.txt <<'PY'
import tomllib
with open("uv.lock", "rb") as lock:
    for pkg in tomllib.load(lock)["package"]:
        if pkg["name"] in {"sudachidict-core", "sudachipy"}:
            print(pkg["name"] + "==" + pkg["version"], *("--hash=" + w["hash"] for w in pkg["wheels"]))
PY
RUN pip install --no-cache-dir --no-deps --only-binary=:all: --require-hashes -r dict.txt \
    && python -c 'from build_native import prepare_dictionary; prepare_dictionary()' \
    && cp -R /usr/local/lib/python*/site-packages/sudachidict_core-*.dist-info/licenses /licenses

FROM rust:1.100-slim-trixie@sha256:391b75c3f92c9be38199a8c5b93a4e05394f1b33e288aac99f327706f918a578 AS builder
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src/ src/
COPY web/limits.json web/
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/build/target \
    cargo build --locked --release --bin server && cp target/release/server /server
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/build/target \
    --mount=type=bind,from=dictionary,source=/build/target/release/vertical-writing.dict,target=/build/target/release/vertical-writing.dict \
    --mount=type=bind,from=dictionary,source=/build/target/release/vertical-writing.unk,target=/build/target/release/vertical-writing.unk \
    cargo test --locked --release --lib

FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
WORKDIR /app
COPY --from=builder /server ./server
COPY --from=dictionary --chmod=0444 /build/target/release/vertical-writing.dict /build/target/release/vertical-writing.unk ./
COPY --from=dictionary /licenses ./licenses/sudachidict_core/
COPY LICENSE ./
USER 65532:65532
ENV BIND_ADDRESS=0.0.0.0:8080
EXPOSE 8080
ENTRYPOINT ["/app/server"]
