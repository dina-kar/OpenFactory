# OpenFactory

OpenFactory is an open-source (Apache-2.0) software factory: a workspace-scoped platform for running and observing AI-driven software delivery, built as a pnpm and Cargo monorepo. See [docs/architecture.md](docs/architecture.md) for the design.

## Quick start

Requirements: Node 26, pnpm 11, Rust 1.97, and Docker or Podman with Compose.

```sh
cp .env.example .env
docker compose --env-file .env -f deploy/compose/docker-compose.dev.yml up -d --wait
pnpm install
pnpm lint && pnpm typecheck && pnpm test
```

Dev services: Postgres `5432`, ClickHouse HTTP `8123`, NATS `4222`, RustFS `9000`. If a port is taken, override it with `OF_PG_PORT`, `OF_CH_PORT`, `OF_NATS_PORT` or `OF_S3_PORT` (see `.env.example`). Pass `--env-file .env` to compose, as above, because compose otherwise reads `.env` from `deploy/compose/`. When you override `OF_PG_PORT`, update the port in `DATABASE_URL` to match.
