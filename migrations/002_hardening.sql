-- Hardening: remove direct DML, centralize writes, close tenant and audit boundaries.

CREATE OR REPLACE FUNCTION nebula_upsert_agent(
  p_workspace uuid,
  p_agent uuid,
  p_name text,
  p_platform text,
  p_permission text,
  p_status text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM nebula_authorize(p_workspace, null, true);
  IF p_agent IS NULL THEN
    IF coalesce(btrim(p_name), '') = '' OR coalesce(btrim(p_platform), '') = '' THEN RAISE EXCEPTION 'Agent 名称与来源平台不能为空' USING ERRCODE = '22023'; END IF;
    IF coalesce(p_permission, 'read_write') NOT IN ('read', 'read_write') OR coalesce(p_status, 'active') NOT IN ('active', 'paused') THEN RAISE EXCEPTION 'Agent 权限或状态无效' USING ERRCODE = '22023'; END IF;
    INSERT INTO agents (workspace_id, name, platform, permission, status)
    VALUES (p_workspace, btrim(p_name), btrim(p_platform), coalesce(p_permission, 'read_write'), coalesce(p_status, 'active'))
    RETURNING id INTO v_id;
  ELSE
    IF coalesce(p_permission, 'read_write') NOT IN ('read', 'read_write') OR coalesce(p_status, 'active') NOT IN ('active', 'paused') THEN RAISE EXCEPTION 'Agent 权限或状态无效' USING ERRCODE = '22023'; END IF;
    UPDATE agents SET
      name = coalesce(nullif(btrim(p_name), ''), name),
      platform = coalesce(nullif(btrim(p_platform), ''), platform),
      permission = coalesce(p_permission, permission),
      status = coalesce(p_status, status),
      updated_at = now()
    WHERE id = p_agent AND workspace_id = p_workspace RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Agent 不存在' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN (SELECT to_jsonb(a) FROM agents a WHERE a.id = v_id);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_create_api_key(
  p_workspace uuid,
  p_name text,
  p_key_prefix text,
  p_key_hash text,
  p_scopes jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM nebula_authorize(p_workspace, null, true);
  IF coalesce(btrim(p_name), '') = '' OR coalesce(p_key_prefix, '') = '' OR p_key_hash IS NULL OR length(p_key_hash) <> 64 THEN RAISE EXCEPTION 'API Key 参数无效' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(p_scopes) <> 'array' OR jsonb_array_length(p_scopes) = 0 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(p_scopes) scope WHERE scope NOT IN ('events:write', 'context:read', 'memories:write')
  ) THEN RAISE EXCEPTION 'API Key 权限范围无效' USING ERRCODE = '22023'; END IF;
  INSERT INTO api_keys (workspace_id, name, key_prefix, key_hash, scopes)
  VALUES (p_workspace, btrim(p_name), p_key_prefix, p_key_hash, p_scopes)
  RETURNING id INTO v_id;
  RETURN (SELECT jsonb_build_object('id', id, 'name', name, 'key_prefix', key_prefix, 'scopes', scopes, 'last_used_at', last_used_at, 'revoked_at', revoked_at, 'created_at', created_at) FROM api_keys WHERE id = v_id);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_revoke_api_key(p_workspace uuid, p_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM nebula_authorize(p_workspace, null, true);
  UPDATE api_keys SET revoked_at = coalesce(revoked_at, now()) WHERE id = p_key AND workspace_id = p_workspace RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'API Key 不存在' USING ERRCODE = 'P0002'; END IF;
  RETURN (SELECT jsonb_build_object('id', id, 'name', name, 'key_prefix', key_prefix, 'scopes', scopes, 'last_used_at', last_used_at, 'revoked_at', revoked_at, 'created_at', created_at) FROM api_keys WHERE id = v_id);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_create_workflow(
  p_workspace uuid,
  p_external_id text,
  p_title text,
  p_workflow_type text,
  p_subject_key text,
  p_initial_state jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM nebula_authorize(p_workspace, 'events:write');
  IF coalesce(btrim(p_external_id), '') = '' OR coalesce(btrim(p_title), '') = '' OR coalesce(btrim(p_subject_key), '') = '' THEN RAISE EXCEPTION '工作流参数不完整' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(p_initial_state) <> 'object' THEN RAISE EXCEPTION 'initial_state 必须是 JSON 对象' USING ERRCODE = '22023'; END IF;
  INSERT INTO workflows (workspace_id, external_workflow_id, workflow_type, subject_type, subject_key, title, initial_state, current_state, state_version, status)
  VALUES (p_workspace, btrim(p_external_id), coalesce(nullif(btrim(p_workflow_type), ''), 'project_handoff'), 'project', btrim(p_subject_key), btrim(p_title), p_initial_state, p_initial_state, 0, 'active')
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(w) FROM workflows w WHERE w.id = v_id);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_audit_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_key record;
  v_row jsonb;
  v_workspace uuid;
  v_resource text;
  v_action text;
  v_actor text;
  v_metadata jsonb;
BEGIN
  v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  IF TG_TABLE_NAME = 'profiles' THEN
    v_workspace := null;
    v_resource := v_row ->> 'id';
    v_action := 'profile.created';
    v_metadata := jsonb_build_object('display_name', v_row ->> 'display_name');
  ELSE
    v_workspace := (v_row ->> 'workspace_id')::uuid;
    v_resource := v_row ->> 'id';
    v_action := lower(TG_TABLE_NAME) || '.' || lower(TG_OP);
    IF TG_TABLE_NAME = 'api_keys' THEN
      v_metadata := jsonb_build_object('name', v_row ->> 'name', 'key_prefix', v_row ->> 'key_prefix', 'scopes', v_row -> 'scopes', 'revoked_at', v_row ->> 'revoked_at');
      IF v_row ->> 'revoked_at' IS NOT NULL THEN v_action := 'api_key.revoked'; END IF;
    ELSE
      v_metadata := v_row;
    END IF;
  END IF;
  SELECT * INTO v_key FROM nebula_key_context();
  IF v_uid IS NOT NULL THEN
    SELECT coalesce(display_name, '用户') INTO v_actor FROM profiles WHERE id = v_uid;
  ELSIF v_key.workspace_id IS NOT NULL THEN
    SELECT 'API Key ' || key_prefix INTO v_actor FROM api_keys WHERE id = v_key.api_key_id;
  ELSE
    v_actor := '系统';
  END IF;
  INSERT INTO audit_logs (workspace_id, actor_user_id, actor_key_id, actor_label, action, resource_type, resource_id, metadata)
  VALUES (v_workspace, v_uid, v_key.api_key_id, coalesce(v_actor, '系统'), v_action, TG_TABLE_NAME, v_resource, v_metadata);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workflows_id_workspace_key' AND conrelid = 'workflows'::regclass) THEN
    ALTER TABLE workflows ADD CONSTRAINT workflows_id_workspace_key UNIQUE (id, workspace_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_workflow_workspace_fk' AND conrelid = 'events'::regclass) THEN
    ALTER TABLE events ADD CONSTRAINT events_workflow_workspace_fk FOREIGN KEY (workflow_id, workspace_id) REFERENCES workflows(id, workspace_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'memories_workflow_workspace_fk' AND conrelid = 'memories'::regclass) THEN
    ALTER TABLE memories ADD CONSTRAINT memories_workflow_workspace_fk FOREIGN KEY (workflow_id, workspace_id) REFERENCES workflows(id, workspace_id);
  END IF;
END;
$$;

DROP POLICY IF EXISTS members_insert ON workspace_members;
DROP POLICY IF EXISTS members_update ON workspace_members;
DROP POLICY IF EXISTS members_delete ON workspace_members;
DROP POLICY IF EXISTS agents_insert ON agents;
DROP POLICY IF EXISTS agents_update ON agents;
DROP POLICY IF EXISTS keys_insert ON api_keys;
DROP POLICY IF EXISTS keys_update ON api_keys;
DROP POLICY IF EXISTS workflows_insert ON workflows;
DROP POLICY IF EXISTS events_insert ON events;
DROP POLICY IF EXISTS memories_insert ON memories;
DROP POLICY IF EXISTS evidence_insert ON memory_evidence;
DROP POLICY IF EXISTS query_logs_insert ON query_logs;

REVOKE ALL ON profiles, workspaces, workspace_members, agents, api_keys, workflows, events, memories, memory_evidence, audit_logs, usage_events, query_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON profiles, workspaces, workspace_members, agents, workflows, events, memories, memory_evidence, audit_logs, usage_events, query_logs TO public;
GRANT SELECT (id, workspace_id, name, key_prefix, scopes, last_used_at, revoked_at, created_at) ON api_keys TO public;

REVOKE ALL ON FUNCTION nebula_seed_workspace(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION nebula_audit_trigger(), nebula_usage_trigger(), nebula_state_guard(), nebula_memory_evidence_guard(), nebula_immutable_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION nebula_upsert_agent(uuid, uuid, text, text, text, text), nebula_create_api_key(uuid, text, text, text, jsonb), nebula_revoke_api_key(uuid, uuid), nebula_create_workflow(uuid, text, text, text, text, jsonb) TO anon, authenticated;
