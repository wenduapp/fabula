# Architecture

## Design goals

Fabulabot is a small, inspectable reference implementation for a specific problem: several agents collaborating on one long-running unit of work need a shared, deterministic state and traceable memory.

It deliberately does **not** provide model inference, a vector database, a general-purpose workflow scheduler, or automatic chat synchronization.

## Components

| Component | Responsibility |
|---|---|
| `public/` | Chinese web client for Workspace, Agent, Key, Workflow, retrieval, audit, and usage management |
| `server.js` | HTTP routes, session handling, authorization, MCP JSON-RPC, and static serving |
| `lib/domain.js` | Domain validation and deterministic State operations |
| `migrations/` | PostgreSQL schema, constraints, RLS policies, functions, and triggers |
| `integrations/mcp-stdio/` | Optional bridge for MCP clients that launch local stdio processes |
| `tests/` | Tests with a mocked Supabase transport; no cloud credentials required |

![Architecture](architecture.svg)

## Request flow

### Browser management request

1. The browser signs in and receives an HttpOnly session cookie.
2. The Node server resolves the authenticated user through a database function.
3. The server checks Workspace membership and the required role.
4. The server calls a validated database function or a membership-filtered read.
5. PostgreSQL RLS provides a second isolation boundary.
6. Mutations generate audit and usage records.

### Agent request

1. An owner or admin creates an API Key with explicit scopes.
2. The Agent sends `X-API-Key` to `/api/v1/*` or `/api/mcp`.
3. The database hashes the supplied credential and resolves an unrevoked Key.
4. The server verifies that the Key belongs to the requested Workspace and has the required scope.
5. The operation runs through the same domain invariants as browser writes.

### MCP request

The stdio bridge forwards newline-delimited JSON-RPC messages over HTTP. The Fabulabot endpoint supports:

- `initialize`
- `notifications/initialized`
- `tools/list`
- `tools/call`

Tool names retain the `nebula_` prefix for prototype compatibility:

- `nebula_get_state`
- `nebula_search_context`
- `nebula_append_event`

## Core object model

```mermaid
erDiagram
    PROFILES ||--o{ WORKSPACE_MEMBERS : joins
    WORKSPACES ||--o{ WORKSPACE_MEMBERS : contains
    WORKSPACES ||--o{ AGENTS : registers
    WORKSPACES ||--o{ API_KEYS : owns
    WORKSPACES ||--o{ WORKFLOWS : contains
    WORKFLOWS ||--o{ EVENTS : records
    WORKFLOWS ||--o{ MEMORIES : retains
    EVENTS ||--o{ MEMORY_EVIDENCE : proves
    MEMORIES ||--o{ MEMORY_EVIDENCE : supported_by
    WORKFLOWS ||--o{ QUERY_LOGS : retrieves
    WORKSPACES ||--o{ AUDIT_LOGS : audits
    WORKSPACES ||--o{ USAGE_EVENTS : meters
```

Every business object carries a `workspace_id`. Foreign keys and policies prevent linking objects across Workspaces.

## State model

A Workflow stores `current_state` and `state_version`. Events carry `state_ops`; the database applies those operations and increments the version as part of the write transaction.

Supported operations:

```json
{ "op": "set", "path": ["phase"], "value": "review" }
{ "op": "set", "path": ["round"], "value": 1 }
{ "op": "unset", "path": ["scratch"] }
```

Paths are arrays. Empty paths and dangerous property names are rejected. State operations are validated before persistence.

## Memory and evidence

A Memory represents durable information such as a decision, fact, preference, or project status. It must be supported by at least one `memory_evidence` row pointing to an Event.

When creating Memory through the API, `evidence_excerpt` must be a substring of the Event summary. This simple rule makes unsupported assertions harder to save and gives readers a direct audit path:

```text
Memory → Evidence → Event → State operation
```

## Security boundaries

1. **Browser boundary:** public static assets and same-origin API calls only.
2. **Application boundary:** authentication, role checks, input validation, and scope checks.
3. **Database boundary:** RLS, constraints, and `SECURITY DEFINER` functions with fixed search paths.
4. **Credential boundary:** API Keys are hashed; only public Supabase configuration reaches the Node process.

See [security.md](security.md) for deployment limitations and hardening guidance.

## Migration order

Apply files in lexical order:

```text
001_init.sql
002_hardening.sql
003_constraints.sql
004_audit_labels.sql
005_fabula_rename.sql
006_demo_auth.sql
007_role_fix.sql
008_search_fix.sql
009_audit_workspace_fix.sql
010_query_audit.sql
```

The migrations are designed to be idempotent. Do not reorder them; later files replace earlier functions and tighten policies.
