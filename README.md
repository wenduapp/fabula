<div align="center">

# Fabulabot

**Shared working memory and deterministic state for multi-agent workflows.**

Fabulabot gives multiple AI agents one place to share project state, append evidence-backed events, persist durable memory, and retrieve context. It is an open-source reference implementation, not another chat interface.

[中文](#中文) · [Architecture](docs/architecture.md) · [MCP](integrations/mcp-stdio/README.md) · [Examples](examples/README.md) · [Contributing](CONTRIBUTING.md)

</div>

## Why Fabulabot?

When several agents work on the same project, chat history is not enough:

- a new agent cannot reliably recover the current project state;
- agents repeat work or overwrite each other's conclusions;
- long-running tasks lose decisions between sessions;
- generated memories have no traceable source;
- teams cannot see who changed what, when, or why.

Fabulabot separates four concerns:

| Concept | Purpose |
|---|---|
| **Workflow** | A shared unit of work with a deterministic State and version |
| **Event** | An append-only record of something that happened |
| **State operation** | An explicit `set` or `unset` change carried by an event |
| **Memory + Evidence** | A durable fact linked to the event that proves it |

State is never edited directly. It is rebuilt by applying event `state_ops` in order. Every Memory must point to an Event and an evidence excerpt.

## Features

- Workspaces with `owner`, `admin`, and `member` roles
- Agent registry with platform, read/write permission, and status
- Hashed API keys with `events:write`, `context:read`, and `memories:write` scopes
- Shared workflows, append-only events, and versioned State
- Evidence-backed Memory and context search
- Automatic audit and usage records
- Built-in anonymous demo sessions and optional Supabase email authentication
- Row Level Security and validated database write functions
- JSON-RPC MCP endpoint plus a dependency-free stdio bridge
- Chinese single-page interface and an example research workflow

## Architecture

![Fabulabot architecture](docs/architecture.svg)

See [docs/architecture.md](docs/architecture.md) for the request flow, object model, and security boundaries.

## Quick start

### Requirements

- Node.js **22 or newer**
- A Supabase project (PostgreSQL + Auth)
- No npm package dependencies are required

### 1. Install and test locally

```bash
git clone https://github.com/wenduapp/fabula.git
cd fabula
npm install
npm run check
npm test
```

The test suite uses a mocked Supabase transport and does not require cloud credentials. It covers authentication, Workspace creation, Agent and API Key management, event writes, context retrieval, MCP discovery, and cross-Workspace denial.

### 2. Configure Supabase

1. Create a Supabase project.
2. Open its SQL Editor.
3. Execute every file in `migrations/` in filename order, from `001_init.sql` to `010_query_audit.sql`.
4. Copy `.env.example` to `.env.local`.
5. Fill in `SUPABASE_URL` and `SUPABASE_ANON_KEY` from the project's API settings.

```bash
cp .env.example .env.local
set -a
. ./.env.local
set +a
npm run dev
```

Open <http://127.0.0.1:8081>.

> **Credentials:** only use the public anon/publishable credential in the Node server. Never put a Supabase service-role key or database password in browser code, a committed `.env` file, or an MCP configuration. The migrations require the elevated SQL Editor context because they create policies, triggers, and `SECURITY DEFINER` functions.

Anonymous demo sessions do not require enabling Supabase's anonymous Auth provider. Email authentication requires configuring your Supabase Auth email settings.

### 3. Create your first shared workflow

1. Enter a display name and choose **匿名进入**.
2. Create a Workspace. Fabulabot seeds an example workflow with two events and two Memories.
3. Open **共享工作流** and select the example or create a workflow.
4. Append an event with a summary, explicit `state_ops`, and optional Memory.
5. Search the workflow to retrieve State, Memory, Events, and a `query_log_id`.

Example event:

```json
{
  "event_type": "research.finding_added",
  "actor_name": "Research Agent",
  "platform": "QwenWork",
  "summary": "已完成 Evidence 校验：行业报告确认市场规模为 42 亿元。",
  "state_ops": [
    { "op": "set", "path": ["phase"], "value": "analysis" }
  ],
  "memory": {
    "attribute_key": "market_size",
    "value_text": "行业报告确认市场规模为 42 亿元",
    "evidence_excerpt": "行业报告确认市场规模为 42 亿元"
  }
}
```

The evidence excerpt must appear verbatim in the event summary. This intentionally prevents unsupported Memory writes.

## MCP in 60 seconds

Start Fabulabot, create an API Key in the UI, then configure the included stdio bridge:

```bash
export FABULA_MCP_URL="http://127.0.0.1:8081/api/mcp"
export FABULA_API_KEY="nl_your_key"
node integrations/mcp-stdio/fabula-mcp-stdio.mjs
```

The bridge exposes three tools:

- `nebula_get_state` — read current State and version
- `nebula_search_context` — retrieve State, Memory, Events, and `query_log_id`
- `nebula_append_event` — append an event, update State, and optionally write Memory

The `nebula_` prefix is retained for compatibility with the original Nebula Lite prototype. It does not change Fabulabot's product identity.

See [integrations/mcp-stdio/README.md](integrations/mcp-stdio/README.md) for desktop-client and QwenWork configuration examples.

## Project layout

```text
fabula/
├── server.js                  # HTTP UI/API and MCP JSON-RPC server
├── lib/domain.js              # State operations and domain validation
├── migrations/                # Ordered, idempotent PostgreSQL migrations
├── public/                    # Chinese single-page application
├── tests/                     # Node built-in test runner
├── integrations/mcp-stdio/    # Dependency-free MCP stdio bridge
├── examples/industry-research/# Research workflow template
├── docs/                      # Architecture and security documentation
├── scripts/live-smoke.mjs     # Acceptance test against a running instance
└── .github/                   # CI and issue templates
```

## Core API

All endpoints use JSON. Browser management endpoints use an HttpOnly session cookie; `/api/v1/*` and `/api/mcp` use `X-API-Key`.

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/auth/anonymous` | Create a demo session |
| `POST` | `/api/auth/signup` | Register with email |
| `POST` | `/api/auth/login` | Log in with email |
| `POST` | `/api/workspaces` | Create a Workspace |
| `GET` | `/api/workspaces/:id/overview` | Read counts, usage, and recent audit |
| `POST` | `/api/workspaces/:id/agents` | Register an Agent |
| `POST` | `/api/workspaces/:id/keys` | Create a Key; plaintext returned once |
| `POST` | `/api/workspaces/:id/workflows` | Create a Workflow |
| `POST` | `/api/v1/workspaces/:id/workflows/:wid/events` | Append an event |
| `POST` | `/api/v1/workspaces/:id/workflows/:wid/search` | Search shared context |
| `POST` | `/api/mcp` | MCP JSON-RPC endpoint |

### State operations

```json
[
  { "op": "set", "path": ["phase"], "value": "review" },
  { "op": "set", "path": ["review_round"], "value": 1 },
  { "op": "unset", "path": ["temporary_note"] }
]
```

Paths are arrays, which avoids ambiguous dotted keys and prototype-pollution paths.

## Security model

- All business tables have RLS enabled.
- Workspace membership is checked in database policies and authorization functions.
- Direct writes are revoked; domain changes go through validated functions.
- API Keys are stored only as SHA-256 hashes.
- Audit and usage records are generated by database triggers.
- Evidence must reference an Event in the same Workflow.
- The browser never receives database credentials or full stored API Keys.

Read [docs/security.md](docs/security.md) before exposing Fabulabot to untrusted users. This repository is a reference implementation and has not undergone an independent security audit.

## Deployment

Fabulabot can run on any Node.js 22 host that can reach Supabase over HTTPS. Set the environment variables, run `npm start`, and terminate TLS at a trusted reverse proxy. For production, add rate limiting, centralized logs, backups, monitoring, a durable session secret strategy, and a reviewed authentication policy.

QwenWork Pages can host the dynamic Node.js application, but Fabulabot is not tied to that platform. The included SQL migrations target Supabase PostgreSQL.

## Roadmap

- [ ] Team invitation UI and ownership transfer
- [ ] Background embedding and semantic retrieval
- [ ] Memory lifecycle: dispute, deprecate, and expire
- [ ] Exportable audit logs and data retention controls
- [ ] Container image and one-command local Supabase stack
- [ ] Public benchmark for multi-agent handoff quality
- [ ] Additional MCP clients and SDK examples

## 中文

Fabulabot 是一个面向多 Agent 协作的共享工作记忆与状态平台。它把项目状态、事件、长期记忆和证据关联起来，让不同 Agent 在不同会话中继续同一个任务，而不是每次从零开始。

适合场景包括行业研究、客户 POC、项目交付、内容生产、研发协作和运营执行。完整上手步骤见 [docs/getting-started.zh-CN.md](docs/getting-started.zh-CN.md)。

State 只能通过事件中的 `state_ops` 更新；Memory 必须关联 Event 和 Evidence。所有业务表启用 RLS，API Key 只保存哈希。

## License

Fabulabot is released under the [Apache License 2.0](LICENSE). You may use, modify, and distribute it, including commercially, subject to the license terms. It is provided without warranty.
