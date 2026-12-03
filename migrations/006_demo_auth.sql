-- Built-in anonymous demo sessions, independent from Supabase Auth provider settings.
CREATE TABLE IF NOT EXISTS demo_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
ALTER TABLE demo_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON demo_sessions FROM PUBLIC, anon, authenticated;

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS auth_source text NOT NULL DEFAULT 'supabase' CHECK (auth_source IN ('supabase', 'demo'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_id_fkey' AND conrelid = 'profiles'::regclass) THEN
    ALTER TABLE profiles DROP CONSTRAINT profiles_id_fkey;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspaces_created_by_fkey' AND conrelid = 'workspaces'::regclass) THEN
    ALTER TABLE workspaces DROP CONSTRAINT workspaces_created_by_fkey;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspace_members_user_id_fkey' AND conrelid = 'workspace_members'::regclass) THEN
    ALTER TABLE workspace_members DROP CONSTRAINT workspace_members_user_id_fkey;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_actor_user_id_fkey' AND conrelid = 'audit_logs'::regclass) THEN
    ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_actor_user_id_fkey;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspaces_created_by_profile_fk' AND conrelid = 'workspaces'::regclass) THEN
    ALTER TABLE workspaces ADD CONSTRAINT workspaces_created_by_profile_fk FOREIGN KEY (created_by) REFERENCES profiles(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspace_members_user_profile_fk' AND conrelid = 'workspace_members'::regclass) THEN
    ALTER TABLE workspace_members ADD CONSTRAINT workspace_members_user_profile_fk FOREIGN KEY (user_id) REFERENCES profiles(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_actor_profile_fk' AND conrelid = 'audit_logs'::regclass) THEN
    ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_actor_profile_fk FOREIGN KEY (actor_user_id) REFERENCES profiles(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'demo_sessions_profile_fk' AND conrelid = 'demo_sessions'::regclass) THEN
    ALTER TABLE demo_sessions ADD CONSTRAINT demo_sessions_profile_fk FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE;
  END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS idx_demo_sessions_profile ON demo_sessions(profile_id);

CREATE OR REPLACE FUNCTION nebula_current_user()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT coalesce(
    auth.uid(),
    (SELECT ds.profile_id FROM demo_sessions ds
     WHERE ds.token_hash = encode(sha256(convert_to(coalesce(current_setting('request.headers', true)::jsonb ->> 'x-nebula-demo-token', ''), 'UTF8')), 'hex')
       AND ds.expires_at > now()
     LIMIT 1)
  );
$$;

CREATE OR REPLACE FUNCTION nebula_demo_login(p_display_name text, p_token_hash text, p_expires_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_profile uuid := gen_random_uuid();
BEGIN
  IF coalesce(btrim(p_display_name), '') = '' OR length(p_display_name) > 40 THEN RAISE EXCEPTION '显示名无效' USING ERRCODE = '22023'; END IF;
  IF p_token_hash IS NULL OR length(p_token_hash) <> 64 OR p_expires_at IS NULL OR p_expires_at <= now() THEN RAISE EXCEPTION '演示会话参数无效' USING ERRCODE = '22023'; END IF;
  INSERT INTO profiles (id, display_name, email, auth_source) VALUES (v_profile, btrim(p_display_name), null, 'demo');
  INSERT INTO demo_sessions (profile_id, token_hash, expires_at) VALUES (v_profile, p_token_hash, p_expires_at);
  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION nebula_demo_logout()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  DELETE FROM demo_sessions
  WHERE token_hash = encode(sha256(convert_to(coalesce(current_setting('request.headers', true)::jsonb ->> 'x-nebula-demo-token', ''), 'UTF8')), 'hex');
END;
$$;

CREATE OR REPLACE FUNCTION nebula_user_role(p_workspace uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT m.role FROM workspace_members m
  WHERE m.workspace_id = p_workspace AND m.user_id = nebula_current_user() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION nebula_has_scope(p_workspace uuid, p_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT CASE
    WHEN nebula_current_user() IS NOT NULL THEN nebula_user_role(p_workspace) IS NOT NULL
    ELSE EXISTS (
      SELECT 1 FROM nebula_key_context()
      WHERE workspace_id = p_workspace AND p_scope = ANY (SELECT jsonb_array_elements_text(scopes))
    )
  END;
$$;

CREATE OR REPLACE FUNCTION nebula_can_view_profile(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT p_user = nebula_current_user() OR EXISTS (
    SELECT 1 FROM workspace_members mine
    JOIN workspace_members other ON other.workspace_id = mine.workspace_id
    WHERE mine.user_id = nebula_current_user() AND other.user_id = p_user
  );
$$;

CREATE OR REPLACE FUNCTION nebula_auth_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
DECLARE v_uid uuid := nebula_current_user(); v_profile jsonb := null; v_key record;
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT to_jsonb(p) INTO v_profile FROM profiles p WHERE p.id = v_uid;
    RETURN jsonb_build_object('user_id', v_uid, 'profile', v_profile, 'workspace_id', null, 'scopes', '[]'::jsonb, 'role', null);
  END IF;
  SELECT * INTO v_key FROM nebula_key_context();
  IF v_key.workspace_id IS NULL THEN
    RETURN jsonb_build_object('user_id', null, 'profile', null, 'workspace_id', null, 'scopes', '[]'::jsonb, 'role', null);
  END IF;
  RETURN jsonb_build_object('user_id', null, 'profile', null, 'workspace_id', v_key.workspace_id, 'api_key_id', v_key.api_key_id, 'scopes', v_key.scopes, 'role', 'api');
END;
$$;

CREATE OR REPLACE FUNCTION nebula_workspace_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
BEGIN
  IF nebula_current_user() IS NULL THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'role', m.role, 'created_at', w.created_at) ORDER BY w.created_at)
    FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id WHERE m.user_id = nebula_current_user()
  ), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_create_workspace(p_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_uid uuid := nebula_current_user(); v_workspace uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录' USING ERRCODE = '42501'; END IF;
  IF p_name IS NULL OR length(btrim(p_name)) = 0 OR length(p_name) > 80 THEN RAISE EXCEPTION 'Workspace 名称无效' USING ERRCODE = '22023'; END IF;
  INSERT INTO workspaces (name, created_by) VALUES (btrim(p_name), v_uid) RETURNING id INTO v_workspace;
  INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (v_workspace, v_uid, 'owner');
  PERFORM nebula_seed_workspace(v_workspace);
  RETURN (SELECT to_jsonb(w) FROM workspaces w WHERE w.id = v_workspace);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_remove_member(p_workspace uuid, p_member uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_actor text := nebula_authorize(p_workspace, null, true); v_target workspace_members%ROWTYPE; v_owners integer;
BEGIN
  SELECT * INTO v_target FROM workspace_members WHERE id = p_member AND workspace_id = p_workspace;
  IF NOT FOUND THEN RAISE EXCEPTION '成员不存在' USING ERRCODE = 'P0002'; END IF;
  IF v_target.user_id = nebula_current_user() THEN RAISE EXCEPTION '不能移除自己，请先转移 Workspace 所有权' USING ERRCODE = '42501'; END IF;
  IF v_target.role = 'owner' THEN
    SELECT count(*) INTO v_owners FROM workspace_members WHERE workspace_id = p_workspace AND role = 'owner';
    IF v_owners <= 1 OR v_actor <> 'owner' THEN RAISE EXCEPTION '不能移除最后一个 owner' USING ERRCODE = '42501'; END IF;
  END IF;
  DELETE FROM workspace_members WHERE id = p_member;
  RETURN jsonb_build_object('id', p_member, 'removed', true);
END;
$$;

CREATE OR REPLACE FUNCTION nebula_log_login()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE v_uid uuid := nebula_current_user();
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;
  INSERT INTO audit_logs (actor_user_id, actor_label, action, resource_type, resource_id, metadata)
  VALUES (v_uid, coalesce((SELECT display_name FROM profiles WHERE id = v_uid), '用户'), 'auth.login', 'profile', v_uid, '{}'::jsonb);
  INSERT INTO audit_logs (workspace_id, actor_user_id, actor_label, action, resource_type, resource_id, metadata)
  SELECT workspace_id, v_uid, coalesce((SELECT display_name FROM profiles WHERE id = v_uid), '用户'), 'auth.login', 'profile', v_uid, '{}'::jsonb
  FROM workspace_members WHERE user_id = v_uid;
END;
$$;

CREATE OR REPLACE FUNCTION nebula_audit_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_uid uuid := nebula_current_user(); v_key record; v_row jsonb; v_workspace uuid; v_resource text; v_action text; v_actor text; v_metadata jsonb; v_resource_type text;
BEGIN
  v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_resource_type := CASE TG_TABLE_NAME WHEN 'workspaces' THEN 'workspace' WHEN 'workspace_members' THEN 'member' WHEN 'agents' THEN 'agent' WHEN 'api_keys' THEN 'api_key' WHEN 'workflows' THEN 'workflow' WHEN 'events' THEN 'event' WHEN 'memories' THEN 'memory' WHEN 'query_logs' THEN 'query_log' ELSE TG_TABLE_NAME END;
  IF TG_TABLE_NAME = 'profiles' THEN
    v_workspace := null; v_resource := v_row ->> 'id'; v_action := 'profile.created'; v_metadata := jsonb_build_object('display_name', v_row ->> 'display_name');
  ELSE
    v_workspace := (v_row ->> 'workspace_id')::uuid; v_resource := v_row ->> 'id'; v_action := lower(TG_TABLE_NAME) || '.' || lower(TG_OP);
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
  IF v_uid IS NOT NULL THEN SELECT coalesce(display_name, '用户') INTO v_actor FROM profiles WHERE id = v_uid;
  ELSIF v_key.workspace_id IS NOT NULL THEN SELECT 'API Key ' || key_prefix INTO v_actor FROM api_keys WHERE id = v_key.api_key_id;
  ELSE v_actor := '系统'; END IF;
  INSERT INTO audit_logs (workspace_id, actor_user_id, actor_key_id, actor_label, action, resource_type, resource_id, metadata)
  VALUES (v_workspace, v_uid, v_key.api_key_id, coalesce(v_actor, '系统'), v_action, v_resource_type, v_resource, v_metadata);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION nebula_current_user(), nebula_demo_login(text, text, timestamptz), nebula_demo_logout(), nebula_audit_trigger(), nebula_log_login() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION nebula_current_user(), nebula_demo_login(text, text, timestamptz), nebula_demo_logout(), nebula_log_login() TO anon, authenticated;
