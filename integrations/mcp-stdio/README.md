# Fabulabot MCP stdio bridge

A dependency-free Node.js 22 bridge for MCP clients that launch local stdio processes. It forwards newline-delimited JSON-RPC messages to Fabulabot's HTTP MCP endpoint and adds the `X-API-Key` header.

## Configure

```bash
export FABULA_MCP_URL="http://127.0.0.1:8081/api/mcp"
export FABULA_API_KEY="nl_your_key"
node /absolute/path/to/fabula/integrations/mcp-stdio/fabula-mcp-stdio.mjs
```

The URL defaults to `http://127.0.0.1:8081/api/mcp`. The API Key is required. Do not commit it or paste it into an issue.

## Generic stdio configuration

```json
{
  "mcpServers": {
    "fabula": {
      "command": "node",
      "args": ["/absolute/path/to/fabula/integrations/mcp-stdio/fabula-mcp-stdio.mjs"],
      "env": {
        "FABULA_MCP_URL": "http://127.0.0.1:8081/api/mcp",
        "FABULA_API_KEY": "<your-fabula-api-key>"
      }
    }
  }
}
```

## QwenWork custom MCP

In QwenWork, open **设置 → 连接器 → 自定义 MCP → 新增** and use:

| Field | Value |
|---|---|
| Name | `fabula` |
| Transport | `stdio` |
| Command | `node` |
| Arguments | absolute path to `fabula-mcp-stdio.mjs` |
| `FABULA_MCP_URL` | your Fabulabot URL + `/api/mcp` |
| `FABULA_API_KEY` | your Fabulabot API Key |

Start a new conversation after saving if the tools do not appear immediately.

## Tools

### `nebula_get_state`

```json
{
  "workspace_id": "<workspace-uuid>",
  "workflow_id": "<workflow-uuid>"
}
```

Requires `context:read`.

### `nebula_search_context`

```json
{
  "workspace_id": "<workspace-uuid>",
  "workflow_id": "<workflow-uuid>",
  "query": "当前项目的关键决策和下一步是什么？"
}
```

Returns State, Memories, Events, and `query_log_id`. Requires `context:read`.

### `nebula_append_event`

```json
{
  "workspace_id": "<workspace-uuid>",
  "workflow_id": "<workflow-uuid>",
  "event_type": "handoff.updated",
  "actor_name": "Research Agent",
  "platform": "QwenWork",
  "summary": "研究已完成，评审确认采用方案 B，并记录在验收清单中。",
  "state_ops": [
    { "op": "set", "path": ["phase"], "value": "done" }
  ],
  "memory": {
    "attribute_key": "decision",
    "value_text": "采用方案 B",
    "evidence_excerpt": "评审确认采用方案 B"
  }
}
```

Requires `events:write`, plus `memories:write` when a Memory is included. The evidence excerpt must appear verbatim in `summary`.

## Natural-language examples

```text
请读取 Fabulabot 中 workspace_id 为 <ID>、workflow_id 为 <ID> 的当前 State。
```

```text
请在 Fabulabot 检索“当前项目状态和关键决策”，Workspace 是 <ID>，Workflow 是 <ID>。
```

```text
请把以下进展写入 Fabulabot：
Workspace：<ID>
Workflow：<ID>
事件类型：handoff.updated
摘要：研究已完成，评审确认采用方案 B。
State：设置 phase = "done"
Memory：decision = 采用方案 B
Evidence：评审确认采用方案 B
```

## Troubleshooting

1. Confirm `node --version` is 22 or newer.
2. Confirm the bridge path is absolute.
3. Confirm the MCP URL ends with `/api/mcp`.
4. Confirm the Key is active and belongs to the requested Workspace.
5. Confirm the Key has the required scope.
6. Confirm the client supports custom stdio MCP servers.
