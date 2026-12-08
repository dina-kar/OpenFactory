# OpenFactory architecture

Status: draft, 2026-12-08. License: Apache-2.0.

## 1. What OpenFactory is

OpenFactory is an open-source software factory: a place where people and AI agents work together
to build software. Work is filed as issues, discussed in chat, passed between people and agents by
workflows, and done by coding agents (Claude Code, Codex and others) that run on the users' own
subscriptions. Everything the factory and the software it builds do is observable: model calls,
agent runs, traces, errors and product analytics.

It is built only on open-source parts and open formats: Postgres, ClickHouse, Apache Iceberg,
S3-compatible object storage (RustFS), OpenTelemetry.

### Goals

1. **Tracker with agents as teammates.** Jira-style issues, projects, cycles, boards; agents can be
   assigned, mentioned and scheduled like people.
2. **Coding agents on subscriptions.** Drive the coding CLIs people already pay for, with git
   worktrees, checkpoints and pull requests, without OpenFactory holding their logins.
3. **AI gateway.** One place for API-key model calls, with budgets, fallbacks and tracing.
4. **Observability.** OpenTelemetry traces, logs and metrics for agents and for the software being
   built, with LLM-aware views (prompts, tool calls, cost).
5. **Workflows.** Durable, multi-step flows that hand work from agent to agent and person to person.
6. **Later product areas:** Slack-style chat, Sentry-compatible error tracking, product analytics,
   a plugin ecosystem and a desktop app.

### Non-goals

- Reselling model tokens or proxying consumer subscriptions through OpenFactory servers.
- A hosted SaaS in the first phases. Self-hosting with Docker Compose and Helm comes first.
- Supporting every database. Postgres and ClickHouse only.

### Anti-goals (a failure even if it works)

- Any part of the shipped product under a non-OSI license, or an "open core" with closed features.
- Users' subscription credentials stored on, or flowing through, a shared OpenFactory server.
- Copying code whose license is incompatible with Apache-2.0 (see section 9).
- An ingest path that falls over or loses data when ClickHouse is slow.

## 2. Language split (decided)

The owner chose the split (2026-12-08). Each language is used where it fits:

| Plane                                                                                                                               | Language                      | Why                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Data plane**: intake of traces, logs, metrics, errors and analytics events; ClickHouse writes; Iceberg tiering; telemetry queries | **Rust**                      | High volume, low memory, predictable latency. Laminar's ingest (Apache-2.0, Rust) is a starting point.                                                       |
| **Product plane**: API, issues, chat, workflows, agent orchestration, plugins, MCP                                                  | **TypeScript** (Node, Effect) | T3 Code's agent drivers (Claude Agent SDK, Codex app-server, ACP) are TypeScript; Cordis plugins are TypeScript; feature velocity; shared types with the UI. |
| **Frontend and desktop**                                                                                                            | **TypeScript** (React)        | One codebase for web and desktop.                                                                                                                            |
| **AI gateway**                                                                                                                      | **Go** (Bifrost, run as-is)   | Apache-2.0, maintained upstream; we configure it, we don't fork it.                                                                                          |

Approaches considered and rejected:

- **All-Rust backend.** It would mean rebuilding every agent driver in Rust and keeping up with
  upstream SDK changes, and plugins would have to be WebAssembly instead of Cordis. Feature work on
  chat and tracker would be slower.
- **All-TypeScript.** Fastest to start, but analytics and error-tracking ingest at scale would
  struggle, and rewriting the intake later is painful.

## 3. System overview

```
                       ┌──────────────────────────────────────────────────────────┐
  Browser / Desktop ──▶│ web (React SPA)  ──WebSocket RPC / REST──▶  core (TS)    │
  (Electron)           └──────────────────────────────────────────────┬───────────┘
                                                                      │
        ┌─────────────────────────────┬───────────────────────────────┼─────────────────────┐
        ▼                             ▼                               ▼                     ▼
   Postgres 17                  NATS JetStream                   gateway (Bifrost)     RustFS (S3)
   app data, jobs,              events, realtime fan-out,        API-key model calls   attachments,
   workflows (DBOS)             ingest buffer                    budgets, fallbacks    artifacts, Iceberg

  agent-host (TS, fork of T3 Code) ──outbound WebSocket──▶ core
    runs on user machine or user-owned sandbox; drives Claude Code / Codex / ACP agents
    on the user's own subscription; git worktrees, checkpoints, PRs

  SDKs / OTel collectors / Sentry SDKs / analytics SDKs
        │  OTLP gRPC+HTTP, Sentry envelope, event API
        ▼
   ingest (Rust) ──▶ NATS JetStream ──▶ writer (Rust) ──▶ ClickHouse ──(TTL export)──▶ Iceberg on RustFS
                                                              ▲                         (Lakekeeper catalog)
   query (Rust) ─ guarded SQL + query builder ────────────────┘   reads hot (ClickHouse) and cold (Iceberg)
```

### Services

Deployment target: one machine with Docker Compose (section 12).

| Service      | Language                                              | Role                                                                                                                      |
| ------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `web`        | TS: React, Vite, TanStack Router, Tailwind, shadcn/ui | The single-page app. Talks only to `core` (and to `query` through `core`).                                                |
| `desktop`    | TS: Electron                                          | Wraps `web`, hosts local plugins and a bundled `agent-host`. Later phase.                                                 |
| `core`       | TS: Node, Effect                                      | Product API: workspaces, users, issues, chat, docs, workflows, agent runs, plugin host, MCP server, auth.                 |
| `agent-host` | TS: fork of T3 Code server                            | Runs coding agents on the user's subscriptions. Connects out to `core`, takes runs, streams events back.                  |
| `gateway`    | Go: Bifrost                                           | OpenAI-compatible gateway for API-key model calls by internal agents and features. Emits OTel to `ingest`.                |
| `ingest`     | Rust: axum, tonic                                     | Receives OTLP, Sentry envelopes, analytics events. Authenticates by project key, validates, publishes to NATS. Stateless. |
| `writer`     | Rust                                                  | Consumes NATS, enriches (GenAI span parsing, error fingerprinting, PII redaction), batch-inserts into ClickHouse.         |
| `query`      | Rust: axum                                            | Read API over ClickHouse and Iceberg: query builder JSON, guarded SQL, trace/error/analytics endpoints.                   |
| `lake`       | Rust                                                  | Iceberg tiering and compaction jobs. Later phase.                                                                         |

`ingest`, `writer`, `query` and `lake` are binaries in one Cargo workspace and can ship as one image
with a subcommand per role.

## 4. Data and storage

| Store                                    | Holds                                                                                                                                                                                                  | Notes                                                                                                                                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Postgres 17**                          | All product data: workspaces, members, issues, comments, chat, docs, agents, runs, workflow state, plugin registry, API keys, encrypted secrets. Job queue (lease-based polling, as It's a Plan does). | Single source of truth for the product. Schema and migrations with Drizzle.                                                                                                                         |
| **ClickHouse**                           | Telemetry and high-volume events: spans, logs, metrics, errors, analytics events, agent run events, gateway request logs.                                                                              | Schema follows the OpenTelemetry Collector ClickHouse exporter tables (Apache-2.0), extended with Laminar's GenAI columns, so standard collectors (OTel contrib, Rotel) can also write straight in. |
| **RustFS** (S3 API)                      | Attachments, agent artifacts and logs, source maps, debug files, exports, Iceberg data files.                                                                                                          | Any S3-compatible store works; RustFS is the default in Compose.                                                                                                                                    |
| **Apache Iceberg** (catalog: Lakekeeper) | Cold telemetry and analytics, older than the ClickHouse TTL. Open format, queryable by ClickHouse, DuckDB, Spark, Trino.                                                                               | Phase 6. ClickHouse can write Iceberg format v2; if that proves unreliable, `lake` writes with `iceberg-rust`.                                                                                      |
| **NATS JetStream**                       | Ingest buffer between `ingest` and `writer`; realtime fan-out (chat, issue updates, run events) between `core` replicas.                                                                               | One small binary, Apache-2.0.                                                                                                                                                                       |

### 4.1 Analytical engine: ClickHouse vs the alternatives

The analytical store has to handle high-rate inserts from many writers, wide span and log rows,
ad-hoc filters on attributes, time-bucketed aggregations, a TTL-based hot tier, and many people
querying at once. It also has to have mature OpenTelemetry tooling.

| Engine                                    | License                                                    | Language                          | Strengths for us                                                                                                                                                                                                                                       | Weaknesses for us                                                                                                                                                                 | Verdict                                                                                                                                   |
| ----------------------------------------- | ---------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **ClickHouse**                            | Apache-2.0                                                 | C++                               | Most-used engine for logs, traces and product analytics (SigNoz, Laminar, PostHog and OpenPanel all use it). OTel contrib and Rotel exporters write straight into it. Handles high-rate inserts and many concurrent queries. Reads and writes Iceberg. | Ops cost when clustered (Keeper, shards). Updates and deletes are awkward, which matters little for telemetry.                                                                    | **Hot store. Chosen.**                                                                                                                    |
| **DuckDB** (+ DuckLake)                   | MIT                                                        | C++                               | Embedded, zero-ops, very fast for one user. Reads Iceberg, Delta and Parquet on S3. DuckLake 1.x keeps lake metadata in Postgres.                                                                                                                      | One process owns writes; server mode (Quack) is still maturing in 2026. Small frequent writes create many small files. Not built for many concurrent writers and readers at once. | **Secondary engine:** queries over the Iceberg cold tier, exports, notebooks, and a possible single-user desktop mode. Not the hot store. |
| **GreptimeDB**                            | Apache-2.0                                                 | Rust (DataFusion, Arrow, Parquet) | OTel-native for metrics, logs and traces; data lives on object storage; PromQL and SQL. Fits a Rust-first, open-format stance.                                                                                                                         | Smaller ecosystem; weaker for product analytics (funnels, retention) and wide GenAI spans; fewer tools write to it.                                                               | **Watch.** Revisit for metrics if ClickHouse metrics prove costly.                                                                        |
| **Apache Doris**                          | Apache-2.0                                                 | C++/Java                          | Inverted indexes for log search; markets itself for observability; MySQL protocol.                                                                                                                                                                     | Java front-ends add ops weight; smaller OTel ecosystem than ClickHouse.                                                                                                           | Rejected: no clear gain over ClickHouse.                                                                                                  |
| **StarRocks**                             | Apache-2.0                                                 | C++/Java                          | Strong joins and lakehouse queries over Iceberg.                                                                                                                                                                                                       | Built for warehousing more than high-rate telemetry inserts.                                                                                                                      | Rejected for the hot store. Possible later for heavy Iceberg BI.                                                                          |
| **Databend**                              | Apache-2.0 (verify edition)                                | Rust                              | Object-storage native.                                                                                                                                                                                                                                 | Small ecosystem for observability.                                                                                                                                                | Rejected.                                                                                                                                 |
| **Postgres + TimescaleDB**                | Apache-2.0 core; some features under the Timescale License | C                                 | One database for everything.                                                                                                                                                                                                                           | Column store and compression features aren't all OSI-licensed; falls behind at telemetry scale.                                                                                   | Rejected (anti-goal: non-OSI parts).                                                                                                      |
| **Custom engine on DataFusion + Iceberg** | Apache-2.0                                                 | Rust                              | Full control; all data in open format.                                                                                                                                                                                                                 | Building a database is a product of its own.                                                                                                                                      | Rejected for now.                                                                                                                         |

The decision: **ClickHouse is the hot store, Iceberg on RustFS is the cold, open-format tier, and
DuckDB is the embedded engine for lake queries and local use.** Because the schema follows the
OTel exporter tables and cold data sits in Iceberg, moving the hot store to another engine later
means changing `writer` and `query`, not the SDKs or the stored data.

Rules:

- Postgres is never on the telemetry hot path; ClickHouse never holds product state that users edit.
- Cross-store links use IDs only: a span carries `of.run_id`, `of.issue_id`, `of.workspace_id`
  attributes; Postgres rows store `trace_id`.
- ClickHouse migrations are numbered, checksummed and never edited once applied (Laminar's rule).

## 5. Product plane (`core`)

- **Framework:** Effect for services, errors and RPC; Effect Schema for contracts shared with
  `web`, `agent-host` and plugins (pattern and code from T3 Code `packages/contracts`).
- **API surfaces:**
  - WebSocket Effect RPC for the app (live updates).
  - REST with OpenAPI for integrations and scripts.
  - MCP server (`/mcp`, OAuth) so outside agents can read and change issues, chat and runs.
  - Outgoing signed webhooks.
- **Auth:** better-auth (MIT): password, passkeys, OAuth, OIDC SSO, SCIM, API keys, MCP OAuth.
  `core` publishes a JWKS; Rust services validate JWTs with it (Laminar's pattern). Ingest uses
  per-project keys, with ingest-only keys allowed.
- **Authorization:** workspace → team → project roles, in our own code. Agents are bot members of a
  team with a role per project (It's a Plan's model, rebuilt; see section 9).
- **Workflows:** DBOS Transact (MIT), a TypeScript library that keeps durable workflow state in our
  Postgres, with no extra server. A workflow step can start an agent run, wait for a person's
  approval, wait for a PR check, or call a plugin. Hatchet (MIT, Postgres) is the fallback if we
  outgrow a library.
- **Modules, in build order:** identity and workspaces → issues (projects, statuses, fields, cycles,
  boards, links, activity) → agents and runs → workflows → docs → chat (channels, threads, DMs,
  mentions, reactions, search) → errors UI → analytics UI → plugins.
- **Search:** Postgres full-text search first. Revisit a dedicated engine when chat volume needs it.
- **Tenancy (builder's call, 2026-12-08):** one install hosts many workspaces, isolated from phase 0.
  `workspace_id` goes in every Postgres row-level policy or query scope, in the leading column of
  every ClickHouse ordering key, in NATS subjects, in S3 key prefixes and in gateway virtual keys.
  It costs little now and avoids a data migration if a hosted offering ever comes.
- **Importers:** Linear and Jira importers ship at the end of phase 1, because teams switch with
  their existing issues. GitHub Issues, Trello and Plane importers come later as plugins.

## 6. Agents

### Two kinds of agent run

| Kind                                                                          | Who pays                    | Runs where                                                                                   | How                                                                                     |
| ----------------------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Subscription agents** (Claude Code, Codex, Cursor, OpenCode, any ACP agent) | The user's own subscription | `agent-host` on the user's machine, or in a sandbox the user owns and logged into themselves | Forked T3 Code adapters drive the CLI or SDK.                                           |
| **API agents** (triage, summaries, reviewers, workflow steps)                 | Workspace API keys          | Inside `core`                                                                                | Model calls go through `gateway` (Bifrost) with per-workspace virtual keys and budgets. |

### `agent-host`

- A fork of T3 Code's server (MIT). It keeps the provider adapters (`packages/provider-*`,
  `effect-acp`, `effect-codex-app-server`), the event-sourced orchestration, worktrees, checkpoints
  and the git/PR services. We strip the T3 branding, the T3 Connect relay and the mobile clients.
- **Fork policy (builder's call):** a soft fork that tracks upstream. Our changes live in clearly
  separated modules (the `core` connector, OpenFactory auth, telemetry tags), and the shared code
  stays as close to upstream as possible. We merge upstream monthly so new agent adapters and SDK
  fixes keep arriving. `apps/agent-host` is this fork; the `vendor/` rule does not apply to it.
- **Git hosts (builder's call):** GitHub first, through T3 Code's `source-control-github`; GitLab
  and Forgejo next, from the same packages. `agent-host` pushes branches and opens PRs with the
  user's own git credentials. Merging, as a workflow step, is done by `core` through a
  workspace-installed GitHub App (an organisation credential, not a personal subscription), so it
  works even when the author's machine is offline.
- It connects **out** to `core` over an authenticated WebSocket and registers its agents and repos.
  `core` assigns runs and `agent-host` streams thread events back. The pull model means
  subscription logins never leave the machine. It's a Plan's runner works the same way.
- Every turn emits OTel spans (GenAI conventions) to `ingest`, tagged with run, issue and workspace
  IDs, so each run has a full trace.
- `core` exposes its MCP server to each agent session, so agents can read the issue, post comments,
  update status and hand work to another agent.

### Run routing

- A run records `runner_user_id`: the assigner, the person who mentioned the agent, or the person
  who started the workflow (section 12).
- Only that person's `agent-host` instances may claim it. Each host advertises the agents it has,
  the repos it has checked out, and how many runs it can take at once.
- Limits: a per-host concurrency limit (set on the host) and a per-person limit (set in the
  workspace), so one person's many runs don't trip their subscription's rate limits. The queue is
  fair across people.
- If no eligible host is online, the run waits in `queued` with a visible reason; it is never handed
  to someone else's subscription.

### Run lifecycle

`queued → claimed (lease) → running → awaiting_review → done | failed | cancelled`. Run state lives
in Postgres; the event stream goes to ClickHouse; artifacts and logs go to RustFS.

## 7. Data plane (Rust)

- **Stack:** tokio, axum (HTTP), tonic (gRPC), `clickhouse` crate, `async-nats`, `opentelemetry-proto`,
  `sqlparser` for guarded SQL, `iceberg` (iceberg-rust) later.
- **Endpoints on `ingest`:**
  - OTLP gRPC `:4317` and HTTP `:4318` `/v1/{traces,logs,metrics}`. Code from Laminar's receivers.
  - Sentry envelope and store API: `/api/{project}/envelope/` and `/api/{project}/store/`. Existing
    Sentry SDKs work by changing the DSN. Written fresh, using GlitchTip (MIT) as the reference for
    the protocol, grouping and fingerprinting. Not Sentry Relay, which is FSL.
  - Analytics events: `/v1/events` (track, identify, page/screen, group), batch and single, with our
    own browser and server SDKs. We match OpenPanel's feature set, but write our own code because
    OpenPanel is AGPL.
- **Writer:** parses GenAI spans (input, output, tokens, cost, model, tool calls; Laminar code),
  dedups large payloads, groups errors into issues, optionally redacts PII (Laminar's
  `pii-redactor`, Apache-2.0), then batch-inserts.
- **Direct writes (builder's call):** the supported path for all data is `ingest` → `writer`. The
  schema stays compatible with the OTel ClickHouse exporter so we keep that option open, but rows
  written straight into ClickHouse by outside collectors get no GenAI parsing, grouping or redaction,
  and the no-loss guarantee doesn't cover them. Users should point their collectors at `ingest`'s
  OTLP endpoint instead.
- **Back-pressure:** `ingest` acknowledges after the NATS publish. If ClickHouse is slow, NATS holds
  the backlog, which is how we meet the no-loss anti-goal.
- **Query:** one JSON query model (signal, filters, group-by, aggregations, time range) compiled to
  ClickHouse SQL, modelled on SigNoz's v5 query builder (MIT parts only, ideas and grammar, ported
  to Rust). Raw SQL is allowed only through a parser that enforces read-only access and a
  workspace/project filter.

## 8. Plugins and desktop

- **Framework:** Cordis (MIT), the plugin system DeepSeek Harness uses.
- **Where Cordis sits (builder's call):** at the extension boundary only. First-party `core` modules
  are plain Effect layers. `core` runs one Cordis context that exposes a typed service API (issues,
  chat, runs, workflows, gateway) backed by those layers, and plugins live in it. That way there is
  one lifecycle system inside `core`, and plugins still get the Cordis model.
- **Extension points:** agent tools, workflow steps, issue fields and automations, chat commands and
  bots, integrations (GitHub, GitLab, Slack import and others), gateway providers, UI panels.
- **Trust tiers:**
  - **Built-in and admin-approved plugins** run in-process in `core`.
  - **Third-party plugins** run in a separate worker process with a capability manifest (which APIs,
    which hosts it may reach) and talk to `core` over RPC.
  - **UI plugins** render in sandboxed iframes with a `postMessage` API.
  - WebAssembly isolation can come later if needed.
- **Plugin SDK:** `packages/plugin-sdk` gives typed contracts (Effect Schema) and a test harness.
  Plugins are distributed as npm packages; a registry page in the app lists them.
- **Desktop app:** Electron, as T3 Code and DeepSeek Harness desktop wrappers do. It bundles `web`
  and a local `agent-host`, so a user's laptop is both their client and their agent runner. It
  ships in phase 7.

## 9. Code reuse and licensing

OpenFactory is Apache-2.0. We may copy (vendor) code only from projects under permissive licenses.
Code from copyleft or source-available projects is used as a reference only, and nothing is copied.

| Source                   | License                                 | Use                      | What we take                                                                                                                                                                                      |
| ------------------------ | --------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T3 Code                  | MIT (trademark excluded)                | **Vendor / fork**        | Server as `agent-host`; `contracts`, `provider-*`, `effect-acp`, `effect-codex-app-server`, `source-control-*`, git/worktree/checkpoint services, web client patterns. Remove T3 names and logos. |
| Laminar (lmnr)           | Apache-2.0                              | **Vendor**               | OTLP receivers, span processing and GenAI parsing, ClickHouse span schema ideas, guarded-SQL query engine, `pii-redactor`, MCP-over-traces. Keep NOTICE and attribution.                          |
| SigNoz                   | MIT outside `ee/` and `cmd/enterprise/` | **Port ideas**           | Query builder model, filter grammar (ANTLR), dashboard concepts. **Never** anything under `ee/`.                                                                                                  |
| It's a Plan              | AGPL-3.0 (runner Apache-2.0)            | **Reference only**       | Product ideas and data-model shape. The runner (`packages/runner`, Apache-2.0) may be vendored.                                                                                                   |
| Bifrost                  | Apache-2.0 core                         | **Run as-is**            | AI gateway container. Use only open-source features.                                                                                                                                              |
| GlitchTip                | MIT                                     | **Port** (Python → Rust) | Sentry protocol handling, event grouping, issue model.                                                                                                                                            |
| OpenPanel                | AGPL-3.0                                | **Reference only**       | Feature checklist for analytics.                                                                                                                                                                  |
| PostHog capture (Rust)   | MIT outside `ee/` (verify before use)   | **Reference**            | Capture service design.                                                                                                                                                                           |
| Sentry Relay             | FSL (source-available)                  | **Do not use**           | —                                                                                                                                                                                                 |
| Rotel                    | Apache-2.0                              | **Optional dependency**  | Rust OTel collector or agent for users; ClickHouse exporter reference.                                                                                                                            |
| Cordis                   | MIT                                     | **Dependency**           | Plugin framework.                                                                                                                                                                                 |
| DBOS Transact            | MIT                                     | **Dependency**           | Durable workflows on Postgres.                                                                                                                                                                    |
| better-auth              | MIT                                     | **Dependency**           | Authentication.                                                                                                                                                                                   |
| Lakekeeper               | Apache-2.0                              | **Run as-is**            | Iceberg REST catalog.                                                                                                                                                                             |
| iceberg-rust             | Apache-2.0                              | **Dependency**           | Iceberg writes from `lake` if needed.                                                                                                                                                             |
| RustFS                   | Apache-2.0                              | **Run as-is**            | Object storage.                                                                                                                                                                                   |
| NATS                     | Apache-2.0                              | **Run as-is**            | Bus.                                                                                                                                                                                              |
| Zulip / Rocket.Chat      | Apache-2.0 / MIT outside `ee/`          | **Reference**            | Chat data model and features.                                                                                                                                                                     |
| Plane, Huly, OpenProject | AGPL / EPL-2.0 / GPL                    | **Reference only**       | Tracker features.                                                                                                                                                                                 |

Rules:

- Every vendored file keeps its original copyright header.
- `THIRD_PARTY_NOTICES.md` lists each source, license and commit.
- Vendored code lives under `vendor/<source>/` until it is rewritten, so its origin stays visible.

## 10. Repository layout

One monorepo: pnpm workspaces for TypeScript, a Cargo workspace for Rust.

```
apps/
  web/            React SPA
  desktop/        Electron (phase 7)
  core/           product API (Effect)
  agent-host/     fork of T3 Code server
crates/
  of-common/      config, auth (JWKS), telemetry, NATS helpers
  of-ingest/      OTLP, Sentry, events receivers
  of-writer/      enrichment + ClickHouse inserts
  of-query/       query builder, guarded SQL
  of-lake/        Iceberg tiering (phase 6)
  of-server/      single binary with subcommands
packages/
  contracts/      Effect Schema wire contracts (shared)
  db/             Drizzle schema + Postgres migrations
  plugin-sdk/     Cordis plugin SDK
  sdk-js/         browser/server SDK for analytics + errors
  ui/             shared React components
migrations/clickhouse/   numbered, checksummed
deploy/
  compose/        docker-compose (postgres, clickhouse, nats, rustfs, bifrost, lakekeeper, services)
  helm/
vendor/           untouched upstream code awaiting rewrite
docs/
```

Tooling: pnpm, Node 24 LTS or newer, Vite, Vitest, oxlint, Prettier; Rust stable, clippy,
`cargo nextest`; lefthook pre-commit; GitHub Actions; release-please. OpenFactory's own services
send OTel to its own `ingest`, so the factory observes itself.

## 11. Phases

| Phase                                | Delivers                                                                                                               | Done when                                                                                                      |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **0. Foundations**                   | Monorepo, Compose stack, CI, `core` skeleton with auth and workspaces, `web` shell, ClickHouse migration runner.       | `docker compose up` gives a login page; CI is green.                                                           |
| **1. Tracker**                       | Projects, issues, statuses, fields, boards, comments, activity, REST/RPC/MCP.                                          | A team can run a project in OpenFactory instead of Jira or Linear.                                             |
| **2. Agents**                        | `agent-host` fork connected to `core`; assign an issue to Claude Code or Codex; worktree → PR; Bifrost for API agents. | An assigned issue ends with a PR linked to it, using the assignee's own subscription.                          |
| **3. Observability**                 | `ingest`/`writer`/`query` for OTLP; run traces in the issue view; gateway cost and latency views.                      | Every agent run and model call has a browsable trace with tokens and cost.                                     |
| **4. Workflows**                     | DBOS flows: agent → reviewer agent → human approval → merge; schedules and triggers.                                   | A flow passes one issue through three steps without a person driving it.                                       |
| **5. Chat**                          | Channels, threads, DMs, mentions of people and agents, issue unfurls, realtime over NATS.                              | A team uses it daily instead of Slack for project talk.                                                        |
| **6. Errors + lake**                 | Sentry-compatible ingest, grouping, error issues linked to tracker issues ("fix with agent"); Iceberg cold tier.       | A Sentry SDK pointed at OpenFactory shows grouped errors; data older than the TTL can be queried from Iceberg. |
| **7. Analytics + plugins + desktop** | Event ingest and SDK, funnels, retention, dashboards; plugin SDK and isolation; Electron app.                          | A third-party plugin installs without touching `core` code.                                                    |

## 12. Owner decisions (2026-12-08)

1. **A subscription agent runs on the assigner's subscription.** Whoever assigns or mentions the
   agent is the person whose `agent-host` takes the run. If none of their hosts is online, the run
   stays `queued` and shows "waiting for <name>'s agent host"; it starts when a host connects. A
   workflow step that needs a subscription agent runs on the subscription of the person who
   started the workflow, unless the step names someone else.
2. **Scale: small teams, many agent runs, single node.** The target is one machine running Docker
   Compose: single-node Postgres, ClickHouse (no Keeper) and NATS. Helm and clustering come later.
   The load to design for is agent runs, not users: many runs at once per person, each streaming
   events and traces. That means per-host concurrency limits, per-person limits to respect
   subscription rate limits, and a run queue that stays fair across people.

## 13. Decisions left to the builder

- Exact crate versions, Effect version, and React component library details.
- ClickHouse table engines, ordering keys and TTLs, within the OTel-exporter-compatible schema.
- NATS subject naming and stream retention.
- Whether `writer` uses ClickHouse async inserts or client-side batching (or both).
- UI design system and visual style.
- Test strategy per package, within: unit tests for logic, integration tests against real
  Postgres/ClickHouse/NATS in Compose, end-to-end tests for the tracker → agent → PR path.
