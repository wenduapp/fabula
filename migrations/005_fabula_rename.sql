-- Product rename: keep stable internal identifiers, update user-facing sample copy.
CREATE OR REPLACE FUNCTION nebula_seed_workspace(p_workspace uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_workflow uuid; v_event1 uuid; v_event2 uuid; v_memory1 uuid; v_memory2 uuid;
BEGIN
  INSERT INTO agents (workspace_id, name, platform, permission, status)
  VALUES (p_workspace, 'QwenWork', 'QwenWork', 'read_write', 'active'), (p_workspace, 'WorkBuddy', 'WorkBuddy', 'read_write', 'active');
  INSERT INTO workflows (workspace_id, external_workflow_id, workflow_type, subject_type, subject_key, title, initial_state)
  VALUES (p_workspace, 'project-nebula-lite', 'project_handoff', 'project', 'project-nebula-lite', 'Fabula 跨 Agent 项目交接',
    '{"project":"Fabula","phase":"架构评审","owner":"QwenWork","next_action":"WorkBuddy 核对 Evidence 并补充 API 验收","completed_tasks":[],"open_risks":["MCP 客户端尚未完成端到端联调"]}'::jsonb)
  RETURNING id INTO v_workflow;
  INSERT INTO events (workspace_id, workflow_id, external_event_id, event_type, actor, content, state_ops, occurred_at)
  VALUES (p_workspace, v_workflow, 'seed-event-001', 'handoff.created', '{"name":"QwenWork","platform":"QwenWork"}'::jsonb,
    '{"summary":"QwenWork 完成通用 Workflow/Event/State/Memory API，并移交 WorkBuddy 继续验证。","details":"State 只由调用方 state_ops 确定性重放，Memory 必须关联 Event 与 Evidence。"}'::jsonb,
    '[{"op":"set","path":["phase"],"value":"开发完成"},{"op":"set","path":["owner"],"value":"QwenWork"}]'::jsonb, now() - interval '2 hours')
  RETURNING id INTO v_event1;
  INSERT INTO memories (workspace_id, workflow_id, memory_type, subject_key, attribute_key, value_text)
  VALUES (p_workspace, v_workflow, 'fact', 'project-nebula-lite', 'implementation_status', '通用 API 与 State 重放已完成') RETURNING id INTO v_memory1;
  INSERT INTO memory_evidence (memory_id, event_id, excerpt, locator)
  VALUES (v_memory1, v_event1, 'QwenWork 完成通用 Workflow/Event/State/Memory API', '{"field":"content.summary"}'::jsonb);
  INSERT INTO events (workspace_id, workflow_id, external_event_id, event_type, actor, content, state_ops, occurred_at)
  VALUES (p_workspace, v_workflow, 'seed-event-002', 'handoff.accepted', '{"name":"WorkBuddy","platform":"WorkBuddy"}'::jsonb,
    '{"summary":"WorkBuddy 已接收交接，确认 Memory 均带原文证据；下一步补充 MCP 端到端验收。","details":"接收方保留 query_log_id，便于复核每次上下文检索。"}'::jsonb,
    '[{"op":"set","path":["phase"],"value":"联调验收"},{"op":"set","path":["owner"],"value":"WorkBuddy"},{"op":"set","path":["next_action"],"value":"补充 MCP 端到端验收并记录 query_log_id"}]'::jsonb, now() - interval '1 hour')
  RETURNING id INTO v_event2;
  INSERT INTO memories (workspace_id, workflow_id, memory_type, subject_key, attribute_key, value_text)
  VALUES (p_workspace, v_workflow, 'decision', 'project-nebula-lite', 'next_step', '补充 MCP 端到端验收并记录 query_log_id') RETURNING id INTO v_memory2;
  INSERT INTO memory_evidence (memory_id, event_id, excerpt, locator)
  VALUES (v_memory2, v_event2, '下一步补充 MCP 端到端验收', '{"field":"content.summary"}'::jsonb);
  PERFORM set_config('nebula.state_write', 'on', true);
  UPDATE workflows SET current_state = jsonb_set(jsonb_set(jsonb_set(jsonb_set(current_state, '{phase}', '"联调验收"'), '{owner}', '"WorkBuddy"'), '{next_action}', '"补充 MCP 端到端验收并记录 query_log_id"'), '{completed_tasks}', '["通用 API","State 重放","Evidence 校验"]'), state_version = 2, updated_at = now() WHERE id = v_workflow;
  PERFORM set_config('nebula.state_write', 'off', true);
END;
$$;
REVOKE ALL ON FUNCTION nebula_seed_workspace(uuid) FROM PUBLIC, anon, authenticated;

ALTER TABLE workflows DISABLE TRIGGER nebula_workflows_state_guard;
UPDATE workflows
SET title = 'Fabula 跨 Agent 项目交接',
    initial_state = jsonb_set(initial_state, '{project}', '"Fabula"'),
    current_state = jsonb_set(current_state, '{project}', '"Fabula"'),
    updated_at = now()
WHERE external_workflow_id = 'project-nebula-lite';
ALTER TABLE workflows ENABLE TRIGGER nebula_workflows_state_guard;
