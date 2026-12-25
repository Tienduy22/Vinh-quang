ALTER TABLE rescue_assignments ADD COLUMN accepted_by TEXT;
ALTER TABLE rescue_requests ADD COLUMN eta_source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE rescue_requests ADD COLUMN eta_updated_at INTEGER;
ALTER TABLE rescue_requests ADD COLUMN routing_checked_at INTEGER;
ALTER TABLE rescue_requests ADD COLUMN routing_latitude REAL;
ALTER TABLE rescue_requests ADD COLUMN routing_longitude REAL;
ALTER TABLE rescue_idempotency_keys ADD COLUMN payload_hash TEXT;
UPDATE rescue_settings SET value='' WHERE key IN ('garage_latitude','garage_longitude');
-- Prevent inconsistent state even if an API guard regresses.
CREATE TRIGGER rescue_assignment_accept_guard BEFORE UPDATE OF status ON rescue_assignments WHEN NEW.status='accepted' AND OLD.status<>'accepted' BEGIN
 SELECT CASE WHEN NEW.accepted_by IS NULL OR NOT EXISTS(SELECT 1 FROM rescue_team_members WHERE team_id=NEW.team_id AND user_id=NEW.accepted_by) THEN RAISE(ABORT,'assignment requires team member') END;
END;
CREATE TRIGGER rescue_quote_payment_floor BEFORE INSERT ON rescue_quotations BEGIN
 SELECT CASE WHEN NEW.total<(SELECT COALESCE(SUM(amount),0) FROM rescue_payment_records WHERE request_id=NEW.request_id) THEN RAISE(ABORT,'quote below recorded payment') END;
END;
CREATE TRIGGER rescue_customer_location_audit AFTER UPDATE OF latitude,longitude,address ON rescue_requests WHEN OLD.latitude<>NEW.latitude OR OLD.longitude<>NEW.longitude OR OLD.address<>NEW.address BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) VALUES(NEW.id,'location_changed',NEW.actor,NEW.updated_at);
END;
CREATE TRIGGER rescue_attachment_audit AFTER INSERT ON rescue_attachments BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) SELECT NEW.request_id,'attachment_'||NEW.kind,CASE WHEN NEW.kind='customer' THEN 'customer' ELSE actor END,NEW.created_at FROM rescue_requests WHERE id=NEW.request_id;
END;
