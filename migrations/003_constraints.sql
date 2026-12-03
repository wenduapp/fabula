CREATE OR REPLACE FUNCTION nebula_event_ops_guard()
RETURNS trigger LANGUAGE plpgsql
AS $$
DECLARE v_op jsonb; v_part text;
BEGIN
  IF jsonb_typeof(NEW.state_ops) <> 'array' THEN RAISE EXCEPTION 'state_ops 必须是数组' USING ERRCODE = '22023'; END IF;
  FOR v_op IN SELECT value FROM jsonb_array_elements(NEW.state_ops) LOOP
    IF jsonb_typeof(v_op -> 'path') <> 'array' OR jsonb_array_length(v_op -> 'path') = 0 THEN RAISE EXCEPTION 'state_ops 路径不能为空' USING ERRCODE = '22023'; END IF;
    FOR v_part IN SELECT jsonb_array_elements_text(v_op -> 'path') LOOP
      IF v_part IN ('__proto__', 'prototype', 'constructor') THEN RAISE EXCEPTION 'state_ops 路径包含禁止的保留字段' USING ERRCODE = '22023'; END IF;
    END LOOP;
  END LOOP;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS nebula_events_ops_guard ON events;
CREATE TRIGGER nebula_events_ops_guard BEFORE INSERT OR UPDATE ON events FOR EACH ROW EXECUTE FUNCTION nebula_event_ops_guard();
REVOKE ALL ON FUNCTION nebula_event_ops_guard() FROM PUBLIC, anon, authenticated;
