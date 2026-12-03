DROP TRIGGER IF EXISTS nebula_query_logs_audit ON query_logs;
CREATE TRIGGER nebula_query_logs_audit AFTER INSERT ON query_logs FOR EACH ROW EXECUTE FUNCTION nebula_audit_trigger();
