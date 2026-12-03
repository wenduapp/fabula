CREATE OR REPLACE FUNCTION nebula_workspace_role(p_workspace uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT coalesce(
    nebula_user_role(p_workspace),
    (SELECT 'api' FROM nebula_key_context() WHERE workspace_id = p_workspace LIMIT 1)
  );
$$;
GRANT EXECUTE ON FUNCTION nebula_workspace_role(uuid) TO anon, authenticated;
