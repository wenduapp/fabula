# Multi-agent industry research

A workflow for turning a research question into a traceable report. Fabula stores shared progress and evidence; it does not perform web research itself.

## Roles

| Agent | Responsibility | Suggested scopes |
|---|---|---|
| Research collector | Gather candidate facts and sources | `events:write`, `memories:write` |
| Analyst | Compare findings and record conclusions | `events:write`, `memories:write`, `context:read` |
| Writer | Draft the report from shared context | `context:read` |
| Reviewer | Check claims against Evidence | `context:read`, `events:write` |

## Workflow definition

Send this body to `POST /api/workspaces/:workspace_id/workflows` with a browser session or a Key with `events:write`:

```json
{
  "external_workflow_id": "industry-research-ai-glasses",
  "title": "中国 AI 眼镜行业研究",
  "workflow_type": "industry_research",
  "subject_key": "china-ai-glasses",
  "initial_state": {
    "phase": "collecting",
    "question": "中国 AI 眼镜市场的规模、竞争格局和主要风险是什么？",
    "sources_reviewed": 0,
    "open_questions": ["市场规模", "竞争格局", "主要风险"]
  }
}
```

## Step 1 — Collect a finding

The collector saves a finding only when it has a source excerpt:

```json
{
  "event_type": "research.finding_added",
  "actor_name": "Research Collector",
  "platform": "QwenWork",
  "summary": "已记录证据：行业报告确认 2026 年市场规模为 42 亿元。",
  "state_ops": [
    { "op": "set", "path": ["sources_reviewed"], "value": 1 }
  ],
  "memory": {
    "attribute_key": "market_size_2026",
    "value_text": "行业报告估计 2026 年市场规模为 42 亿元",
    "evidence_excerpt": "行业报告确认 2026 年市场规模为 42 亿元"
  }
}
```

## Step 2 — Analyst advances the project

```json
{
  "event_type": "research.analysis_updated",
  "actor_name": "Research Analyst",
  "platform": "QwenWork",
  "summary": "已完成三家厂商的产品与价格对比，证据见研究清单。",
  "state_ops": [
    { "op": "set", "path": ["phase"], "value": "drafting" }
  ]
}
```

## Step 3 — Writer retrieves context

```json
{
  "query": "当前研究进度、已确认事实、关键证据和待解决问题是什么？"
}
```

Send this to `POST /api/v1/workspaces/:workspace_id/workflows/:workflow_id/search` with a Key that has `context:read`.

## Step 4 — Reviewer records a decision

```json
{
  "event_type": "research.reviewed",
  "actor_name": "Research Reviewer",
  "platform": "QwenWork",
  "summary": "复核完成，评审确认采用保守、中性、乐观三种市场情景。",
  "state_ops": [
    { "op": "set", "path": ["phase"], "value": "reviewed" },
    { "op": "unset", "path": ["open_questions"] }
  ],
  "memory": {
    "attribute_key": "forecast_method",
    "value_text": "采用保守、中性、乐观三种市场情景",
    "evidence_excerpt": "评审确认采用保守、中性、乐观三种市场情景"
  }
}
```

## Acceptance criteria

- Every factual Memory has an Event and an Evidence excerpt.
- The final State phase is `reviewed`.
- Context search returns the current State and relevant Events/Memories.
- Audit records show the participating Agents.
- Usage records show event writes and context queries.
- A Key from another Workspace cannot read or modify this workflow.
