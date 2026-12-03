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
  v_resource_type text;
BEGIN
  v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_resource_type := CASE TG_TABLE_NAME
    WHEN 'workspaces' THEN 'workspace'
    WHEN 'workspace_members' THEN 'member'
    WHEN 'agents' THEN 'agent'
    WHEN 'api_keys' THEN 'api_key'
    WHEN 'workflows' THEN 'workflow'
    WHEN 'events' THEN 'event'
    WHEN 'memories' THEN 'memory'
    WHEN 'query_logs' THEN 'query_log'
    ELSE TG_TABLE_NAME END;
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
      IF v_row ->> 'revoked_at' IS NOT NULL THEN v_action := 'api_key.revoked'; ELSE v_action := 'api_key.created'; END IF;
    ELSIF TG_TABLE_NAME = 'workspaces' THEN v_action := 'workspace.created';
    ELSIF TG_TABLE_NAME = 'workspace_members' THEN v_action := 'member.' || lower(TG_OP);
    ELSIF TG_TABLE_NAME = 'agents' THEN v_action := 'agent.' || CASE WHEN TG_OP = 'INSERT' THEN 'created' ELSE 'updated' END;
    ELSIF TG_TABLE_NAME = 'workflows' THEN v_action := 'workflow.' || CASE WHEN TG_OP = 'INSERT' THEN 'created' ELSE 'updated' END;
    ELSIF TG_TABLE_NAME = 'events' THEN v_action := 'workflow.event_appended';
    ELSIF TG_TABLE_NAME = 'memories' THEN v_action := 'memory.created';
    ELSIF TG_TABLE_NAME = 'query_logs' THEN v_action := 'context.searched';
    ELSE v_metadata := v_row;
    END IF;
    IF TG_TABLE_NAME <> 'api_keys' THEN v_metadata := v_row; END IF;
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
  VALUES (v_workspace, v_uid, v_key.api_key_id, coalesce(v_actor, '系统'), v_action, v_resource_type, v_resource, v_metadata);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION nebula_log_login()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;
  INSERT INTO audit_logs (actor_user_id, actor_label, action, resource_type, resource_id, metadata)
  VALUES (v_uid, coalesce((SELECT display_name FROM profiles WHERE id = v_uid), '用户'), 'auth.login', 'profile', v_uid, '{}'::jsonb);
  INSERT INTO audit_logs (workspace_id, actor_user_id, actor_label, action, resource_type, resource_id, metadata)
  SELECT workspace_id, v_uid, coalesce((SELECT display_name FROM profiles WHERE id = v_uid), '用户'), 'auth.login', 'profile', v_uid, '{}'::jsonb
  FROM workspace_members WHERE user_id = v_uid;
END;
$$;
REVOKE ALL ON FUNCTION nebula_audit_trigger(), nebula_log_login() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION nebula_log_login() TO anon, authenticated;
