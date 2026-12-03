-- Fabula Commercial V1: idempotent schema, RLS, audited writes and deterministic state.

CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '演示用户',
  email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  platform text NOT NULL CHECK (length(btrim(platform)) BETWEEN 1 AND 80),
  permission text NOT NULL DEFAULT 'read_write' CHECK (permission IN ('read', 'read_write')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  scopes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scopes) = 'array'),
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  external_workflow_id text NOT NULL,
  workflow_type text NOT NULL DEFAULT 'project_handoff',
  subject_type text NOT NULL DEFAULT 'project',
  subject_key text NOT NULL,
  title text NOT NULL,
  initial_state jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(initial_state) = 'object'),
  current_state jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(current_state) = 'object'),
  state_version integer NOT NULL DEFAULT 0 CHECK (state_version >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, external_workflow_id)
);

CREATE TABLE IF NOT EXISTS events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  workflow_id uuid NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  external_event_id text NOT NULL,
  event_type text NOT NULL,
  actor jsonb NOT NULL DEFAULT '{}'::jsonb,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  state_ops jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(state_ops) = 'array'),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workflow_id, external_event_id)
);

CREATE TABLE IF NOT EXISTS memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  workflow_id uuid NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  memory_type text NOT NULL DEFAULT 'fact',
  subject_key text NOT NULL,
  attribute_key text NOT NULL,
  value_text text NOT NULL CHECK (length(btrim(value_text)) > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disputed', 'deprecated')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memory_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_id uuid NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  excerpt text NOT NULL CHECK (length(btrim(excerpt)) > 0),
  locator jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (memory_id, event_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_key_id uuid REFERENCES api_keys(id) ON DELETE SET NULL,
  actor_label text NOT NULL DEFAULT '系统',
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  metric text NOT NULL,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS query_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  workflow_id uuid NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  query_text text NOT NULL,
  response_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  latency_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_members_user ON workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_agents_workspace ON agents(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_keys_workspace ON api_keys(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflows_workspace ON workflows(workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_workflow_time ON events(workflow_id, occurred_at, created_at);
CREATE INDEX IF NOT EXISTS idx_memories_workflow ON memories(workflow_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_workspace_time ON audit_logs(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_workspace_time ON usage_events(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_query_logs_workflow ON query_logs(workflow_id, created_at DESC);

CREATE OR REPLACE FUNCTION nebula_key_context()
RETURNS TABLE (workspace_id uuid, api_key_id uuid, scopes jsonb)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT k.workspace_id, k.id, k.scopes
  FROM api_keys k
  WHERE k.revoked_at IS NULL
    AND k.key_hash = encode(sha256(convert_to(coalesce(current_setting('request.headers', true)::jsonb ->> 'x-api-key', ''), 'UTF8')), 'hex')
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION nebula_user_role(p_workspace uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT m.role FROM workspace_members m
  WHERE m.workspace_id = p_workspace AND m.user_id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION nebula_workspace_role(p_workspace uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT nebula_user_role(p_workspace)
  UNION ALL
  SELECT 'api' FROM nebula_key_context() WHERE workspace_id = p_workspace
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION nebula_has_scope(p_workspace uuid, p_scope text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT CASE
    WHEN auth.uid() IS NOT NULL THEN nebula_user_role(p_workspace) IS NOT NULL
    ELSE EXISTS (
      SELECT 1 FROM nebula_key_context()
      WHERE workspace_id = p_workspace AND p_scope = ANY (SELECT jsonb_array_elements_text(scopes))
    )
  END;
$$;

CREATE OR REPLACE FUNCTION nebula_can_view_profile(p_user uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT p_user = auth.uid() OR EXISTS (
    SELECT 1
    FROM workspace_members mine
    JOIN workspace_members other ON other.workspace_id = mine.workspace_id
    WHERE mine.user_id = auth.uid() AND other.user_id = p_user
  );
$$;

CREATE OR REPLACE FUNCTION nebula_authorize(p_workspace uuid, p_scope text DEFAULT NULL, p_admin boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
DECLARE
  v_role text := nebula_workspace_role(p_workspace);
BEGIN
  IF v_role IS NULL THEN
    RAISE EXCEPTION '无权访问该 Workspace' USING ERRCODE = '42501';
  END IF;
  IF p_admin AND v_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION '需要 owner 或 admin 权限' USING ERRCODE = '42501';
  END IF;
  IF p_scope IS NOT NULL AND NOT nebula_has_scope(p_workspace, p_scope) THEN
    RAISE EXCEPTION '缺少权限范围：%', p_scope USING ERRCODE = '42501';
  END IF;
  RETURN v_role;
END;
$$;

CREATE OR REPLACE FUNCTION nebula_auth_context()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile jsonb := null;
  v_key record;
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT to_jsonb(p) INTO v_profile FROM profiles p WHERE p.id = v_uid;
    RETURN jsonb_build_object('user_id', v_uid, 'profile', v_profile, 'workspace_id', null, 'scopes', '[]'::jsonb, 'role', null);
  END IF;
  SELECT * INTO v_key FROM nebula_key_context();
  IF v_key IS NULL THEN
    RETURN jsonb_build_object('user_id', null, 'profile', null, 'workspace_id', null, 'scopes', '[]'::jsonb, 'role', null);
  END IF;
  RETURN jsonb_build_object('user_id', null, 'profile', null, 'workspace_id', v_key.workspace_id, 'api_key_id', v_key.api_key_id, 'scopes', v_key.scopes, 'role', 'api');
END;
$$;

CREATE OR REPLACE FUNCTION nebula_workspace_list()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'role', m.role, 'created_at', w.created_at) ORDER BY w.created_at)
    FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id
    WHERE m.user_id = auth.uid()
  ), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_seed_workspace(p_workspace uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_workflow uuid;
  v_event1 uuid;
  v_event2 uuid;
  v_memory1 uuid;
  v_memory2 uuid;
BEGIN
  INSERT INTO agents (workspace_id, name, platform, permission, status)
  VALUES (p_workspace, 'QwenWork', 'QwenWork', 'read_write', 'active'),
         (p_workspace, 'WorkBuddy', 'WorkBuddy', 'read_write', 'active');

  INSERT INTO workflows (workspace_id, external_workflow_id, workflow_type, subject_type, subject_key, title, initial_state)
  VALUES (
    p_workspace, 'project-nebula-lite', 'project_handoff', 'project', 'project-nebula-lite', 'Fabula Lite 跨 Agent 项目交接',
    '{"project":"Fabula Lite","phase":"架构评审","owner":"QwenWork","next_action":"WorkBuddy 核对 Evidence 并补充 API 验收","completed_tasks":[],"open_risks":["MCP 客户端尚未完成端到端联调"]}'::jsonb
  ) RETURNING id INTO v_workflow;

  INSERT INTO events (workspace_id, workflow_id, external_event_id, event_type, actor, content, state_ops, occurred_at)
  VALUES (
    p_workspace, v_workflow, 'seed-event-001', 'handoff.created',
    '{"name":"QwenWork","platform":"QwenWork"}'::jsonb,
    '{"summary":"QwenWork 完成通用 Workflow/Event/State/Memory API，并移交 WorkBuddy 继续验证。","details":"State 只由调用方 state_ops 确定性重放，Memory 必须关联 Event 与 Evidence。"}'::jsonb,
    '[{"op":"set","path":["phase"],"value":"开发完成"},{"op":"set","path":["owner"],"value":"QwenWork"}]'::jsonb,
    now() - interval '2 hours'
  ) RETURNING id INTO v_event1;

  INSERT INTO memories (workspace_id, workflow_id, memory_type, subject_key, attribute_key, value_text)
  VALUES (p_workspace, v_workflow, 'fact', 'project-nebula-lite', 'implementation_status', '通用 API 与 State 重放已完成')
  RETURNING id INTO v_memory1;
  INSERT INTO memory_evidence (memory_id, event_id, excerpt, locator)
  VALUES (v_memory1, v_event1, 'QwenWork 完成通用 Workflow/Event/State/Memory API', '{"field":"content.summary"}'::jsonb);

  INSERT INTO events (workspace_id, workflow_id, external_event_id, event_type, actor, content, state_ops, occurred_at)
  VALUES (
    p_workspace, v_workflow, 'seed-event-002', 'handoff.accepted',
    '{"name":"WorkBuddy","platform":"WorkBuddy"}'::jsonb,
    '{"summary":"WorkBuddy 已接收交接，确认 Memory 均带原文证据；下一步补充 MCP 端到端验收。","details":"接收方保留 query_log_id，便于复核每次上下文检索。"}'::jsonb,
    '[{"op":"set","path":["phase"],"value":"联调验收"},{"op":"set","path":["owner"],"value":"WorkBuddy"},{"op":"set","path":["next_action"],"value":"补充 MCP 端到端验收并记录 query_log_id"}]'::jsonb,
    now() - interval '1 hour'
  ) RETURNING id INTO v_event2;

  INSERT INTO memories (workspace_id, workflow_id, memory_type, subject_key, attribute_key, value_text)
  VALUES (p_workspace, v_workflow, 'decision', 'project-nebula-lite', 'next_step', '补充 MCP 端到端验收并记录 query_log_id')
  RETURNING id INTO v_memory2;
  INSERT INTO memory_evidence (memory_id, event_id, excerpt, locator)
  VALUES (v_memory2, v_event2, '下一步补充 MCP 端到端验收', '{"field":"content.summary"}'::jsonb);

  PERFORM set_config('nebula.state_write', 'on', true);
  UPDATE workflows
  SET current_state = jsonb_set(jsonb_set(jsonb_set(jsonb_set(current_state, '{phase}', '"联调验收"'), '{owner}', '"WorkBuddy"'), '{next_action}', '"补充 MCP 端到端验收并记录 query_log_id"'), '{completed_tasks}', '["通用 API","State 重放","Evidence 校验"]'),
      state_version = 2,
      updated_at = now()
  WHERE id = v_workflow;
  PERFORM set_config('nebula.state_write', 'off', true);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_create_workspace(p_name text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_workspace uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录' USING ERRCODE = '42501'; END IF;
  IF p_name IS NULL OR length(btrim(p_name)) = 0 OR length(p_name) > 80 THEN
    RAISE EXCEPTION 'Workspace 名称无效' USING ERRCODE = '22023';
  END IF;
  INSERT INTO workspaces (name, created_by) VALUES (btrim(p_name), v_uid) RETURNING id INTO v_workspace;
  INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (v_workspace, v_uid, 'owner');
  PERFORM nebula_seed_workspace(v_workspace);
  RETURN (SELECT to_jsonb(w) FROM workspaces w WHERE w.id = v_workspace);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_list_members(p_workspace uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  PERFORM nebula_authorize(p_workspace, null, true);
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', m.id, 'user_id', m.user_id, 'role', m.role, 'created_at', m.created_at,
      'display_name', p.display_name, 'email', p.email
    ) ORDER BY m.created_at)
    FROM workspace_members m JOIN profiles p ON p.id = m.user_id
    WHERE m.workspace_id = p_workspace
  ), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_add_member(p_workspace uuid, p_email text, p_role text DEFAULT 'member')
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_actor text := nebula_authorize(p_workspace, null, true);
  v_user uuid;
  v_member uuid;
BEGIN
  IF p_role NOT IN ('owner', 'admin', 'member') THEN RAISE EXCEPTION '角色无效' USING ERRCODE = '22023'; END IF;
  IF p_role = 'owner' AND v_actor <> 'owner' THEN RAISE EXCEPTION '只有 owner 可以授予 owner' USING ERRCODE = '42501'; END IF;
  SELECT id INTO v_user FROM profiles WHERE lower(email) = lower(p_email) LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION '该邮箱尚未注册 Fabula，请对方先登录一次' USING ERRCODE = '22023'; END IF;
  INSERT INTO workspace_members (workspace_id, user_id, role)
  VALUES (p_workspace, v_user, p_role)
  ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
  RETURNING id INTO v_member;
  RETURN (SELECT to_jsonb(m) FROM workspace_members m WHERE m.id = v_member);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_update_member(p_workspace uuid, p_member uuid, p_role text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_actor text := nebula_authorize(p_workspace, null, true);
  v_target workspace_members%ROWTYPE;
  v_owners integer;
BEGIN
  IF p_role NOT IN ('owner', 'admin', 'member') THEN RAISE EXCEPTION '角色无效' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_target FROM workspace_members WHERE id = p_member AND workspace_id = p_workspace;
  IF NOT FOUND THEN RAISE EXCEPTION '成员不存在' USING ERRCODE = 'P0002'; END IF;
  IF v_target.role = 'owner' AND (v_actor <> 'owner' OR p_role <> 'owner') THEN
    RAISE EXCEPTION '只有 owner 可以变更 owner，且不能移除最后一个 owner' USING ERRCODE = '42501';
  END IF;
  IF p_role = 'owner' AND v_actor <> 'owner' THEN RAISE EXCEPTION '只有 owner 可以授予 owner' USING ERRCODE = '42501'; END IF;
  UPDATE workspace_members SET role = p_role WHERE id = p_member;
  RETURN (SELECT to_jsonb(m) FROM workspace_members m WHERE m.id = p_member);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_remove_member(p_workspace uuid, p_member uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_actor text := nebula_authorize(p_workspace, null, true);
  v_target workspace_members%ROWTYPE;
  v_owners integer;
BEGIN
  SELECT * INTO v_target FROM workspace_members WHERE id = p_member AND workspace_id = p_workspace;
  IF NOT FOUND THEN RAISE EXCEPTION '成员不存在' USING ERRCODE = 'P0002'; END IF;
  IF v_target.user_id = auth.uid() THEN RAISE EXCEPTION '不能移除自己，请先转移 Workspace 所有权' USING ERRCODE = '42501'; END IF;
  IF v_target.role = 'owner' THEN
    SELECT count(*) INTO v_owners FROM workspace_members WHERE workspace_id = p_workspace AND role = 'owner';
    IF v_owners <= 1 OR v_actor <> 'owner' THEN RAISE EXCEPTION '不能移除最后一个 owner' USING ERRCODE = '42501'; END IF;
  END IF;
  DELETE FROM workspace_members WHERE id = p_member;
  RETURN jsonb_build_object('id', p_member, 'removed', true);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_append_event(
  p_workspace uuid,
  p_workflow uuid,
  p_event_type text,
  p_actor_name text,
  p_platform text,
  p_summary text,
  p_state_ops jsonb DEFAULT '[]'::jsonb,
  p_memory jsonb DEFAULT null,
  p_external_event_id text DEFAULT null
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_workflow workflows%ROWTYPE;
  v_state jsonb;
  v_op jsonb;
  v_path text[];
  v_event uuid;
  v_memory uuid;
  v_memory_json jsonb := null;
  v_event_id text;
BEGIN
  PERFORM nebula_authorize(p_workspace, 'events:write');
  IF p_memory IS NOT NULL THEN PERFORM nebula_authorize(p_workspace, 'memories:write'); END IF;
  SELECT * INTO v_workflow FROM workflows WHERE id = p_workflow AND workspace_id = p_workspace FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '工作流不存在' USING ERRCODE = 'P0002'; END IF;
  IF p_event_type IS NULL OR length(btrim(p_event_type)) = 0 OR p_summary IS NULL OR length(btrim(p_summary)) = 0 THEN
    RAISE EXCEPTION '事件类型与摘要不能为空' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_state_ops) <> 'array' THEN RAISE EXCEPTION 'state_ops 必须是数组' USING ERRCODE = '22023'; END IF;

  v_state := v_workflow.current_state;
  FOR v_op IN SELECT value FROM jsonb_array_elements(p_state_ops) LOOP
    IF NOT (v_op ? 'op') OR v_op ->> 'op' NOT IN ('set', 'unset') THEN
      RAISE EXCEPTION 'state_ops 仅支持 set 与 unset' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_op -> 'path') <> 'array' OR jsonb_array_length(v_op -> 'path') = 0 THEN
      RAISE EXCEPTION 'state_ops 路径不能为空' USING ERRCODE = '22023';
    END IF;
    SELECT array_agg(value ORDER BY ordinality) INTO v_path
    FROM jsonb_array_elements_text(v_op -> 'path') WITH ORDINALITY;
    IF EXISTS (SELECT 1 FROM unnest(v_path) AS part WHERE part IS NULL OR length(part) = 0) THEN
      RAISE EXCEPTION 'state_ops 路径必须是非空字符串' USING ERRCODE = '22023';
    END IF;
    IF v_op ->> 'op' = 'set' THEN
      IF NOT (v_op ? 'value') THEN RAISE EXCEPTION 'set 操作必须提供 value' USING ERRCODE = '22023'; END IF;
      v_state := jsonb_set(v_state, v_path, v_op -> 'value', true);
    ELSE
      v_state := v_state #- v_path;
    END IF;
  END LOOP;

  v_event_id := coalesce(nullif(p_external_event_id, ''), 'evt_' || gen_random_uuid());
  INSERT INTO events (workspace_id, workflow_id, external_event_id, event_type, actor, content, state_ops)
  VALUES (
    p_workspace, p_workflow, v_event_id, p_event_type,
    jsonb_build_object('name', p_actor_name, 'platform', p_platform),
    jsonb_build_object('summary', p_summary), p_state_ops
  ) RETURNING id INTO v_event;

  IF p_memory IS NOT NULL THEN
    IF coalesce(p_memory ->> 'attribute_key', '') = '' OR coalesce(p_memory ->> 'value_text', '') = '' OR coalesce(p_memory ->> 'evidence_excerpt', '') = '' THEN
      RAISE EXCEPTION 'Memory 需要 attribute_key、value_text 和 evidence_excerpt' USING ERRCODE = '22023';
    END IF;
    IF position(p_memory ->> 'evidence_excerpt' IN p_summary) = 0 THEN
      RAISE EXCEPTION '证据摘录必须出现在事件摘要中' USING ERRCODE = '22023';
    END IF;
    INSERT INTO memories (workspace_id, workflow_id, memory_type, subject_key, attribute_key, value_text)
    VALUES (p_workspace, p_workflow, 'fact', v_workflow.subject_key, p_memory ->> 'attribute_key', p_memory ->> 'value_text')
    RETURNING id INTO v_memory;
    INSERT INTO memory_evidence (memory_id, event_id, excerpt, locator)
    VALUES (v_memory, v_event, p_memory ->> 'evidence_excerpt', jsonb_build_object('field', 'content.summary'));
    SELECT jsonb_build_object('id', m.id, 'attribute_key', m.attribute_key, 'value_text', m.value_text, 'status', m.status, 'created_at', m.created_at)
    INTO v_memory_json FROM memories m WHERE m.id = v_memory;
  END IF;

  PERFORM set_config('nebula.state_write', 'on', true);
  UPDATE workflows SET current_state = v_state, state_version = v_workflow.state_version + 1, updated_at = now()
  WHERE id = p_workflow;
  PERFORM set_config('nebula.state_write', 'off', true);

  RETURN jsonb_build_object(
    'event', (SELECT to_jsonb(e) FROM events e WHERE e.id = v_event),
    'memory', v_memory_json,
    'state', v_state,
    'state_version', v_workflow.state_version + 1
  );
END;
$$;

CREATE OR REPLACE FUNCTION nebula_search_context(p_workspace uuid, p_workflow uuid, p_query text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_workflow workflows%ROWTYPE;
  v_memories jsonb;
  v_events jsonb;
  v_log uuid;
  v_started timestamptz := clock_timestamp();
  v_payload jsonb;
BEGIN
  PERFORM nebula_authorize(p_workspace, 'context:read');
  SELECT * INTO v_workflow FROM workflows WHERE id = p_workflow AND workspace_id = p_workspace;
  IF NOT FOUND THEN RAISE EXCEPTION '工作流不存在' USING ERRCODE = 'P0002'; END IF;
  IF p_query IS NULL OR length(btrim(p_query)) = 0 THEN RAISE EXCEPTION '检索问题不能为空' USING ERRCODE = '22023'; END IF;

  SELECT COALESCE(jsonb_agg(item ORDER BY item.created_at DESC), '[]'::jsonb) INTO v_memories
  FROM (
    SELECT jsonb_build_object(
      'id', m.id, 'memory_type', m.memory_type, 'subject_key', m.subject_key,
      'attribute_key', m.attribute_key, 'value_text', m.value_text, 'status', m.status, 'created_at', m.created_at,
      'evidence', COALESCE((SELECT jsonb_agg(jsonb_build_object('event_id', me.event_id, 'excerpt', me.excerpt)) FROM memory_evidence me WHERE me.memory_id = m.id), '[]'::jsonb)
    ) AS item, m.created_at
    FROM memories m
    WHERE m.workflow_id = p_workflow AND m.status = 'active'
    ORDER BY CASE WHEN m.value_text ILIKE '%' || p_query || '%' OR m.attribute_key ILIKE '%' || p_query || '%' THEN 0 ELSE 1 END, m.created_at DESC
    LIMIT 8
  ) ranked;

  SELECT COALESCE(jsonb_agg(item ORDER BY item.occurred_at DESC), '[]'::jsonb) INTO v_events
  FROM (
    SELECT to_jsonb(e) AS item, e.occurred_at
    FROM events e
    WHERE e.workflow_id = p_workflow
    ORDER BY CASE WHEN e.content::text ILIKE '%' || p_query || '%' OR e.event_type ILIKE '%' || p_query || '%' THEN 0 ELSE 1 END, e.occurred_at DESC
    LIMIT 8
  ) ranked;

  v_payload := jsonb_build_object('state', v_workflow.current_state, 'state_version', v_workflow.state_version, 'memories', v_memories, 'events', v_events);
  INSERT INTO query_logs (workspace_id, workflow_id, query_text, response_payload)
  VALUES (p_workspace, p_workflow, p_query, v_payload) RETURNING id INTO v_log;
  UPDATE query_logs SET latency_ms = greatest(1, floor(extract(epoch FROM (clock_timestamp() - v_started)) * 1000)::integer) WHERE id = v_log;

  RETURN v_payload || jsonb_build_object(
    'query_log_id', v_log,
    'latency_ms', (SELECT latency_ms FROM query_logs WHERE id = v_log)
  );
END;
$$;

CREATE OR REPLACE FUNCTION nebula_overview(p_workspace uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  PERFORM nebula_authorize(p_workspace, 'context:read');
  RETURN jsonb_build_object(
    'workspace', (SELECT to_jsonb(w) FROM workspaces w WHERE w.id = p_workspace),
    'role', nebula_workspace_role(p_workspace),
    'counts', jsonb_build_object(
      'agents', (SELECT count(*) FROM agents WHERE workspace_id = p_workspace),
      'active_agents', (SELECT count(*) FROM agents WHERE workspace_id = p_workspace AND status = 'active'),
      'workflows', (SELECT count(*) FROM workflows WHERE workspace_id = p_workspace),
      'events', (SELECT count(*) FROM events WHERE workspace_id = p_workspace),
      'memories', (SELECT count(*) FROM memories WHERE workspace_id = p_workspace)
    ),
    'usage', jsonb_build_object(
      'event_writes', (SELECT coalesce(sum(quantity), 0) FROM usage_events WHERE workspace_id = p_workspace AND metric = 'event_write'),
      'context_queries', (SELECT coalesce(sum(quantity), 0) FROM usage_events WHERE workspace_id = p_workspace AND metric = 'context_query')
    ),
    'recent_audit', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', id, 'action', action, 'resource_type', resource_type, 'resource_id', resource_id, 'actor_label', actor_label, 'created_at', created_at) ORDER BY created_at DESC)
      FROM (SELECT * FROM audit_logs WHERE workspace_id = p_workspace ORDER BY created_at DESC LIMIT 8) recent
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION nebula_usage_summary(p_workspace uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  PERFORM nebula_authorize(p_workspace);
  RETURN jsonb_build_object(
    'usage', jsonb_build_object(
      'event_writes', (SELECT coalesce(sum(quantity), 0) FROM usage_events WHERE workspace_id = p_workspace AND metric = 'event_write'),
      'context_queries', (SELECT coalesce(sum(quantity), 0) FROM usage_events WHERE workspace_id = p_workspace AND metric = 'context_query')
    ),
    'active_agents', (SELECT count(*) FROM agents WHERE workspace_id = p_workspace AND status = 'active'),
    'stored_memories', (SELECT count(*) FROM memories WHERE workspace_id = p_workspace),
    'recent', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('metric', metric, 'quantity', quantity, 'created_at', created_at) ORDER BY created_at DESC)
      FROM (SELECT * FROM usage_events WHERE workspace_id = p_workspace ORDER BY created_at DESC LIMIT 30) recent
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION nebula_log_login()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;
  INSERT INTO audit_logs (actor_user_id, actor_label, action, resource_type, resource_id, metadata)
  VALUES (v_uid, coalesce((SELECT display_name FROM profiles WHERE id = v_uid), '用户'), 'auth.login', 'profile', v_uid, '{}'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_audit_trigger()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_key record;
  v_workspace uuid;
  v_resource text;
  v_action text;
  v_actor text;
  v_metadata jsonb;
BEGIN
  IF TG_TABLE_NAME = 'profiles' THEN
    v_workspace := null;
    v_resource := NEW.id::text;
    v_action := 'profile.created';
    v_metadata := jsonb_build_object('display_name', NEW.display_name);
  ELSE
    v_workspace := NEW.workspace_id;
    v_resource := NEW.id::text;
    v_action := lower(TG_TABLE_NAME) || '.' || lower(TG_OP);
    IF TG_TABLE_NAME = 'api_keys' THEN
      v_metadata := jsonb_build_object('name', NEW.name, 'key_prefix', NEW.key_prefix, 'scopes', NEW.scopes, 'revoked_at', NEW.revoked_at);
      IF NEW.revoked_at IS NOT NULL THEN v_action := 'api_key.revoked'; END IF;
    ELSE
      v_metadata := to_jsonb(NEW);
    END IF;
  END IF;

  SELECT * INTO v_key FROM nebula_key_context();
  IF v_uid IS NOT NULL THEN
    SELECT coalesce(display_name, '用户') INTO v_actor FROM profiles WHERE id = v_uid;
  ELSIF v_key IS NOT NULL THEN
    SELECT 'API Key ' || key_prefix INTO v_actor FROM api_keys WHERE id = v_key.api_key_id;
  ELSE
    v_actor := '系统';
  END IF;

  INSERT INTO audit_logs (workspace_id, actor_user_id, actor_key_id, actor_label, action, resource_type, resource_id, metadata)
  VALUES (v_workspace, v_uid, v_key.api_key_id, coalesce(v_actor, '系统'), v_action, TG_TABLE_NAME, v_resource, v_metadata);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION nebula_usage_trigger()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  IF TG_TABLE_NAME = 'events' AND TG_OP = 'INSERT' THEN
    INSERT INTO usage_events (workspace_id, metric, quantity) VALUES (NEW.workspace_id, 'event_write', 1);
  ELSIF TG_TABLE_NAME = 'query_logs' AND TG_OP = 'INSERT' THEN
    INSERT INTO usage_events (workspace_id, metric, quantity) VALUES (NEW.workspace_id, 'context_query', 1);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION nebula_state_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.current_state IS DISTINCT FROM OLD.current_state OR NEW.state_version IS DISTINCT FROM OLD.state_version)
     AND coalesce(current_setting('nebula.state_write', true), '') <> 'on' THEN
    RAISE EXCEPTION 'State 只能由事件中的显式 state_ops 更新' USING ERRCODE = '42501';
  END IF;
  IF NEW.initial_state IS DISTINCT FROM OLD.initial_state THEN
    RAISE EXCEPTION 'initial_state 创建后不可修改' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION nebula_memory_evidence_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM memory_evidence me JOIN events e ON e.id = me.event_id
    WHERE me.memory_id = NEW.id AND e.workflow_id = NEW.workflow_id AND e.workspace_id = NEW.workspace_id
  ) THEN
    RAISE EXCEPTION 'Memory 必须关联同一工作流中的 Event 与 Evidence' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION nebula_immutable_audit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '审计日志不可修改或删除' USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION nebula_ensure_profile(p_display_name text, p_email text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录' USING ERRCODE = '42501';
  END IF;
  INSERT INTO profiles (id, email, display_name)
  VALUES (v_uid, p_email, coalesce(nullif(p_display_name, ''), '演示用户'))
  ON CONFLICT (id) DO NOTHING;
END;
$$;

DROP TRIGGER IF EXISTS nebula_profiles_audit ON profiles;
CREATE TRIGGER nebula_profiles_audit AFTER INSERT ON profiles FOR EACH ROW EXECUTE FUNCTION nebula_audit_trigger();
DROP TRIGGER IF EXISTS nebula_workspaces_audit ON workspaces;
CREATE TRIGGER nebula_workspaces_audit AFTER INSERT ON workspaces FOR EACH ROW EXECUTE FUNCTION nebula_audit_trigger();
DROP TRIGGER IF EXISTS nebula_members_audit ON workspace_members;
CREATE TRIGGER nebula_members_audit AFTER INSERT OR UPDATE OR DELETE ON workspace_members FOR EACH ROW EXECUTE FUNCTION nebula_audit_trigger();
DROP TRIGGER IF EXISTS nebula_agents_audit ON agents;
CREATE TRIGGER nebula_agents_audit AFTER INSERT OR UPDATE ON agents FOR EACH ROW EXECUTE FUNCTION nebula_audit_trigger();
DROP TRIGGER IF EXISTS nebula_keys_audit ON api_keys;
CREATE TRIGGER nebula_keys_audit AFTER INSERT OR UPDATE ON api_keys FOR EACH ROW EXECUTE FUNCTION nebula_audit_trigger();
DROP TRIGGER IF EXISTS nebula_workflows_audit ON workflows;
CREATE TRIGGER nebula_workflows_audit AFTER INSERT OR UPDATE ON workflows FOR EACH ROW EXECUTE FUNCTION nebula_audit_trigger();
DROP TRIGGER IF EXISTS nebula_events_audit ON events;
CREATE TRIGGER nebula_events_audit AFTER INSERT ON events FOR EACH ROW EXECUTE FUNCTION nebula_audit_trigger();
DROP TRIGGER IF EXISTS nebula_memories_audit ON memories;
CREATE TRIGGER nebula_memories_audit AFTER INSERT OR UPDATE ON memories FOR EACH ROW EXECUTE FUNCTION nebula_audit_trigger();
DROP TRIGGER IF EXISTS nebula_usage_on_events ON events;
CREATE TRIGGER nebula_usage_on_events AFTER INSERT ON events FOR EACH ROW EXECUTE FUNCTION nebula_usage_trigger();
DROP TRIGGER IF EXISTS nebula_usage_on_queries ON query_logs;
CREATE TRIGGER nebula_usage_on_queries AFTER INSERT ON query_logs FOR EACH ROW EXECUTE FUNCTION nebula_usage_trigger();
DROP TRIGGER IF EXISTS nebula_workflows_state_guard ON workflows;
CREATE TRIGGER nebula_workflows_state_guard BEFORE UPDATE ON workflows FOR EACH ROW EXECUTE FUNCTION nebula_state_guard();
DROP TRIGGER IF EXISTS nebula_memories_evidence_guard ON memories;
CREATE CONSTRAINT TRIGGER nebula_memories_evidence_guard AFTER INSERT OR UPDATE ON memories DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION nebula_memory_evidence_guard();
DROP TRIGGER IF EXISTS nebula_audit_immutable ON audit_logs;
CREATE TRIGGER nebula_audit_immutable BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION nebula_immutable_audit();

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE memory_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE query_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_select ON profiles;
CREATE POLICY profiles_select ON profiles FOR SELECT TO public USING (nebula_can_view_profile(id));
DROP POLICY IF EXISTS workspaces_select ON workspaces;
CREATE POLICY workspaces_select ON workspaces FOR SELECT TO public USING (nebula_user_role(id) IS NOT NULL);
DROP POLICY IF EXISTS members_select ON workspace_members;
CREATE POLICY members_select ON workspace_members FOR SELECT TO public USING (nebula_user_role(workspace_id) IS NOT NULL);
DROP POLICY IF EXISTS members_insert ON workspace_members;
CREATE POLICY members_insert ON workspace_members FOR INSERT TO public WITH CHECK (nebula_user_role(workspace_id) IN ('owner', 'admin'));
DROP POLICY IF EXISTS members_update ON workspace_members;
CREATE POLICY members_update ON workspace_members FOR UPDATE TO public USING (nebula_user_role(workspace_id) IN ('owner', 'admin')) WITH CHECK (nebula_user_role(workspace_id) IN ('owner', 'admin'));
DROP POLICY IF EXISTS members_delete ON workspace_members;
CREATE POLICY members_delete ON workspace_members FOR DELETE TO public USING (nebula_user_role(workspace_id) IN ('owner', 'admin'));
DROP POLICY IF EXISTS agents_select ON agents;
CREATE POLICY agents_select ON agents FOR SELECT TO public USING (nebula_has_scope(workspace_id, 'context:read'));
DROP POLICY IF EXISTS agents_insert ON agents;
CREATE POLICY agents_insert ON agents FOR INSERT TO public WITH CHECK (nebula_user_role(workspace_id) IN ('owner', 'admin'));
DROP POLICY IF EXISTS agents_update ON agents;
CREATE POLICY agents_update ON agents FOR UPDATE TO public USING (nebula_user_role(workspace_id) IN ('owner', 'admin')) WITH CHECK (nebula_user_role(workspace_id) IN ('owner', 'admin'));
DROP POLICY IF EXISTS keys_select ON api_keys;
CREATE POLICY keys_select ON api_keys FOR SELECT TO public USING (nebula_user_role(workspace_id) IN ('owner', 'admin'));
DROP POLICY IF EXISTS keys_insert ON api_keys;
CREATE POLICY keys_insert ON api_keys FOR INSERT TO public WITH CHECK (nebula_user_role(workspace_id) IN ('owner', 'admin'));
DROP POLICY IF EXISTS keys_update ON api_keys;
CREATE POLICY keys_update ON api_keys FOR UPDATE TO public USING (nebula_user_role(workspace_id) IN ('owner', 'admin')) WITH CHECK (nebula_user_role(workspace_id) IN ('owner', 'admin'));
DROP POLICY IF EXISTS workflows_select ON workflows;
CREATE POLICY workflows_select ON workflows FOR SELECT TO public USING (nebula_has_scope(workspace_id, 'context:read'));
DROP POLICY IF EXISTS workflows_insert ON workflows;
CREATE POLICY workflows_insert ON workflows FOR INSERT TO public WITH CHECK (nebula_has_scope(workspace_id, 'events:write'));
DROP POLICY IF EXISTS events_select ON events;
CREATE POLICY events_select ON events FOR SELECT TO public USING (nebula_has_scope(workspace_id, 'context:read'));
DROP POLICY IF EXISTS events_insert ON events;
CREATE POLICY events_insert ON events FOR INSERT TO public WITH CHECK (nebula_has_scope(workspace_id, 'events:write'));
DROP POLICY IF EXISTS memories_select ON memories;
CREATE POLICY memories_select ON memories FOR SELECT TO public USING (nebula_has_scope(workspace_id, 'context:read'));
DROP POLICY IF EXISTS memories_insert ON memories;
CREATE POLICY memories_insert ON memories FOR INSERT TO public WITH CHECK (nebula_has_scope(workspace_id, 'memories:write'));
DROP POLICY IF EXISTS evidence_select ON memory_evidence;
CREATE POLICY evidence_select ON memory_evidence FOR SELECT TO public USING (EXISTS (SELECT 1 FROM memories m WHERE m.id = memory_id AND nebula_has_scope(m.workspace_id, 'context:read')));
DROP POLICY IF EXISTS evidence_insert ON memory_evidence;
CREATE POLICY evidence_insert ON memory_evidence FOR INSERT TO public WITH CHECK (EXISTS (SELECT 1 FROM memories m WHERE m.id = memory_id AND nebula_has_scope(m.workspace_id, 'memories:write')));
DROP POLICY IF EXISTS audit_select ON audit_logs;
CREATE POLICY audit_select ON audit_logs FOR SELECT TO public USING (nebula_user_role(workspace_id) IS NOT NULL);
DROP POLICY IF EXISTS usage_select ON usage_events;
CREATE POLICY usage_select ON usage_events FOR SELECT TO public USING (nebula_user_role(workspace_id) IS NOT NULL);
DROP POLICY IF EXISTS query_logs_select ON query_logs;
CREATE POLICY query_logs_select ON query_logs FOR SELECT TO public USING (nebula_has_scope(workspace_id, 'context:read'));
DROP POLICY IF EXISTS query_logs_insert ON query_logs;
CREATE POLICY query_logs_insert ON query_logs FOR INSERT TO public WITH CHECK (nebula_has_scope(workspace_id, 'context:read'));

REVOKE ALL ON profiles, workspaces, workspace_members, agents, api_keys, workflows, events, memories, memory_evidence, audit_logs, usage_events, query_logs FROM anon, authenticated;
GRANT SELECT ON profiles, workspaces, workspace_members, agents, workflows, events, memories, memory_evidence, audit_logs, usage_events, query_logs TO public;
GRANT INSERT, UPDATE, DELETE ON workspace_members TO public;
GRANT INSERT, UPDATE ON agents TO public;
GRANT INSERT, UPDATE ON api_keys TO public;
GRANT SELECT (id, workspace_id, name, key_prefix, scopes, last_used_at, revoked_at, created_at) ON api_keys TO public;
GRANT INSERT ON workflows, events, memories, memory_evidence, query_logs TO public;
GRANT UPDATE (revoked_at, last_used_at) ON api_keys TO public;

GRANT EXECUTE ON FUNCTION nebula_key_context(), nebula_user_role(uuid), nebula_workspace_role(uuid), nebula_has_scope(uuid, text), nebula_can_view_profile(uuid), nebula_authorize(uuid, text, boolean), nebula_auth_context(), nebula_workspace_list(), nebula_create_workspace(text), nebula_list_members(uuid), nebula_add_member(uuid, text, text), nebula_update_member(uuid, uuid, text), nebula_remove_member(uuid, uuid), nebula_append_event(uuid, uuid, text, text, text, text, jsonb, jsonb, text), nebula_search_context(uuid, uuid, text), nebula_overview(uuid), nebula_usage_summary(uuid), nebula_log_login(), nebula_ensure_profile(text, text) TO anon, authenticated;
