# syntax=docker/dockerfile:1
# Build context: repository root.
FROM rust:1.97 AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY crates ./crates
RUN --mount=type=cache,target=/usr/local/cargo/registry cargo fetch --locked
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked -p of-server && cp target/release/of-server /of-server

FROM debian:stable-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /of-server /usr/local/bin/of-server
COPY migrations/clickhouse /migrations/clickhouse
ENTRYPOINT ["of-server"]
