# Multi-stage Dockerfile untuk GO PoS License Control Plane (Rust Axum + PostgreSQL)
# Jalankan build dari root repositori:
#   docker build -f services/license-server/Dockerfile -t gopos-license-server:exp .

FROM rust:slim-bookworm AS builder
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev ca-certificates && rm -rf /var/lib/apt/lists/*

COPY Cargo.toml Cargo.lock ./
COPY config ./config
COPY crates/pos-core ./crates/pos-core
COPY services/license-server ./services/license-server

# Buat minimal workspace Cargo.toml agar build Docker hanya mengompilasi pos-core + license-server
RUN printf '[workspace]\nresolver = "2"\nmembers = ["crates/pos-core", "services/license-server"]\n\n' > /tmp/ws.toml && \
    sed -n '/^\[workspace\.package\]/,$p' Cargo.toml >> /tmp/ws.toml && \
    mv /tmp/ws.toml Cargo.toml

RUN cargo build --release -p license-server

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /srv/license-server
COPY --from=builder /app/target/release/license-server /usr/local/bin/license-server

ENV PORT=8090
EXPOSE 8090

HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD curl -fsS http://127.0.0.1:8090/v1/health || exit 1
CMD ["/usr/local/bin/license-server"]
