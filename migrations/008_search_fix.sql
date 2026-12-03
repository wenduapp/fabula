CREATE OR REPLACE FUNCTION nebula_search_context(p_workspace uuid, p_workflow uuid, p_query text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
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

  SELECT COALESCE(jsonb_agg(ranked.item ORDER BY ranked.created_at DESC), '[]'::jsonb) INTO v_memories
  FROM (
    SELECT jsonb_build_object(
      'id', m.id, 'memory_type', m.memory_type, 'subject_key', m.subject_key,
      'attribute_key', m.attribute_key, 'value_text', m.value_text, 'status', m.status, 'created_at', m.created_at,
      'evidence', COALESCE((SELECT jsonb_agg(jsonb_build_object('event_id', me.event_id, 'excerpt', me.excerpt)) FROM memory_evidence me WHERE me.memory_id = m.id), '[]'::jsonb)
    ) AS item, m.created_at
    FROM memories m
    WHERE m.workflow_id = p_workflow AND m.workspace_id = p_workspace AND m.status = 'active'
    ORDER BY CASE WHEN m.value_text ILIKE '%' || p_query || '%' OR m.attribute_key ILIKE '%' || p_query || '%' THEN 0 ELSE 1 END, m.created_at DESC
    LIMIT 8
  ) ranked;

  SELECT COALESCE(jsonb_agg(ranked.item ORDER BY ranked.occurred_at DESC), '[]'::jsonb) INTO v_events
  FROM (
    SELECT to_jsonb(e) AS item, e.occurred_at
    FROM events e
    WHERE e.workflow_id = p_workflow AND e.workspace_id = p_workspace
    ORDER BY CASE WHEN e.content::text ILIKE '%' || p_query || '%' OR e.event_type ILIKE '%' || p_query || '%' THEN 0 ELSE 1 END, e.occurred_at DESC
    LIMIT 8
  ) ranked;

  v_payload := jsonb_build_object('state', v_workflow.current_state, 'state_version', v_workflow.state_version, 'memories', v_memories, 'events', v_events);
  INSERT INTO query_logs (workspace_id, workflow_id, query_text, response_payload)
  VALUES (p_workspace, p_workflow, p_query, v_payload) RETURNING id INTO v_log;
  UPDATE query_logs SET latency_ms = greatest(1, floor(extract(epoch FROM (clock_timestamp() - v_started)) * 1000)::integer) WHERE id = v_log;
  RETURN v_payload || jsonb_build_object('query_log_id', v_log, 'latency_ms', (SELECT latency_ms FROM query_logs WHERE id = v_log));
END;
$$;
GRANT EXECUTE ON FUNCTION nebula_search_context(uuid, uuid, text) TO anon, authenticated;
