-- Additive upgrade. Preserve all historical payments, never delete a receipt.
ALTER TABLE rescue_payment_records ADD COLUMN voided_at INTEGER;
ALTER TABLE rescue_payment_records ADD COLUMN voided_by TEXT;
ALTER TABLE rescue_payment_records ADD COLUMN void_reason TEXT;
ALTER TABLE rescue_payment_records ADD COLUMN team_id TEXT REFERENCES rescue_teams(id);
UPDATE rescue_payment_records SET team_id=(SELECT a.team_id FROM rescue_assignments a WHERE a.request_id=rescue_payment_records.request_id AND a.created_at<=rescue_payment_records.created_at AND a.status IN ('active','completed') ORDER BY a.created_at DESC LIMIT 1);
ALTER TABLE rescue_audit_logs ADD COLUMN before_json TEXT;
ALTER TABLE rescue_audit_logs ADD COLUMN after_json TEXT;
ALTER TABLE rescue_service_areas ADD COLUMN polygon_json TEXT;
INSERT INTO rescue_settings(key,value) VALUES('gps_slow_seconds','30'),('gps_stale_seconds','60') ON CONFLICT DO NOTHING;
DROP TRIGGER rescue_quote_payment_floor;
CREATE TRIGGER rescue_quote_payment_floor BEFORE INSERT ON rescue_quotations BEGIN
 SELECT CASE WHEN NEW.total<(SELECT COALESCE(SUM(amount),0) FROM rescue_payment_records WHERE request_id=NEW.request_id AND voided_at IS NULL) THEN RAISE(ABORT,'quote below recorded payment') END;
END;
CREATE TRIGGER rescue_payment_team AFTER INSERT ON rescue_payment_records BEGIN
 UPDATE rescue_payment_records SET team_id=(SELECT team_id FROM rescue_assignments WHERE request_id=NEW.request_id AND status IN ('active','completed') ORDER BY created_at DESC LIMIT 1) WHERE id=NEW.id;
END;
CREATE TRIGGER rescue_payment_void_guard BEFORE UPDATE OF voided_at ON rescue_payment_records WHEN NEW.voided_at IS NOT OLD.voided_at BEGIN
 SELECT CASE WHEN OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL OR NEW.voided_by IS NULL OR length(trim(COALESCE(NEW.void_reason,'')))=0 OR NOT EXISTS(SELECT 1 FROM rescue_staff_roles WHERE user_id=NEW.voided_by AND role='admin') THEN RAISE(ABORT,'invalid payment correction') END;
END;
CREATE TRIGGER rescue_payment_void_audit AFTER UPDATE OF voided_at ON rescue_payment_records WHEN OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at,before_json,after_json) VALUES(NEW.request_id,'payment_voided',NEW.voided_by,NEW.voided_at,json_object('payment_id',NEW.id,'amount',NEW.amount,'method',NEW.method),json_object('voided',1));
END;
CREATE TRIGGER rescue_status_diff AFTER UPDATE OF status ON rescue_requests WHEN OLD.status<>NEW.status BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at,before_json,after_json) VALUES(NEW.id,'request_transition',NEW.actor,NEW.updated_at,json_object('status',OLD.status),json_object('status',NEW.status));
END;
CREATE TRIGGER rescue_assignment_diff AFTER UPDATE OF status ON rescue_assignments WHEN OLD.status<>NEW.status BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at,before_json,after_json) VALUES(NEW.request_id,'assignment_transition',COALESCE(NEW.changed_by,'system'),COALESCE(NEW.changed_at,NEW.created_at),json_object('assignment_id',OLD.id,'status',OLD.status),json_object('assignment_id',NEW.id,'status',NEW.status));
END;
CREATE INDEX rescue_map_order ON rescue_requests(status,created_at,id);
CREATE INDEX rescue_notification_page ON rescue_notifications(audience,id);
-- Resetting ETA while changing teams is not a manual ETA update.
DROP TRIGGER rescue_audit_manual_eta;
CREATE TRIGGER rescue_audit_manual_eta AFTER UPDATE OF eta_minutes,eta_updated_at ON rescue_requests WHEN NEW.eta_source='manual' AND NEW.eta_updated_at IS NOT NULL AND NEW.eta_updated_at IS NOT OLD.eta_updated_at BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at,before_json,after_json) VALUES(NEW.id,'eta_changed',NEW.actor,NEW.eta_updated_at,json_object('minutes',OLD.eta_minutes),json_object('minutes',NEW.eta_minutes));
END;

-- Record explicit pause state without collecting new positions while paused.
ALTER TABLE rescue_assignments ADD COLUMN gps_paused_at INTEGER;
ALTER TABLE rescue_assignments ADD COLUMN gps_resumed_at INTEGER;
DROP TRIGGER rescue_notify_assignment_update;
DROP TRIGGER rescue_notify_assignment_changes;
CREATE TRIGGER rescue_notify_assignment_changes AFTER UPDATE OF status ON rescue_assignments WHEN OLD.status<>NEW.status AND NEW.status IN ('declined','cancelled','completed') BEGIN
 INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,created_at,dedupe) VALUES(NEW.request_id,'assignment_'||NEW.status,'managers',COALESCE(NEW.ended_at,NEW.created_at),NEW.id||':managers:'||NEW.status);
 INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,team_id,created_at,dedupe) VALUES(NEW.request_id,'assignment_'||NEW.status,'team',NEW.team_id,COALESCE(NEW.ended_at,NEW.created_at),NEW.id||':team:'||NEW.status);
END;
-- Pause or resume writes are rejected after the assignment is revoked.
CREATE TRIGGER rescue_gps_pause_audit AFTER UPDATE OF gps_paused_at ON rescue_assignments WHEN OLD.gps_paused_at IS NOT NEW.gps_paused_at BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at,before_json,after_json) VALUES(NEW.request_id,CASE WHEN NEW.gps_paused_at IS NULL THEN 'gps_resumed' ELSE 'gps_paused' END,COALESCE(NEW.accepted_by,'system'),COALESCE(NEW.gps_paused_at,NEW.gps_resumed_at,NEW.changed_at,NEW.created_at),json_object('paused',OLD.gps_paused_at IS NOT NULL),json_object('paused',NEW.gps_paused_at IS NOT NULL));
END;
-- No address/coordinate/phone values are written to audit records.
DROP TRIGGER rescue_audit_position;
CREATE TRIGGER rescue_audit_position AFTER UPDATE OF latitude,longitude,address ON rescue_requests WHEN NEW.anonymized_at IS NULL AND (OLD.latitude IS NOT NEW.latitude OR OLD.longitude IS NOT NEW.longitude OR OLD.address IS NOT NEW.address) BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at,before_json,after_json) VALUES(NEW.id,'location_changed',NEW.actor,NEW.updated_at,json_object('revision',OLD.version),json_object('revision',NEW.version,'location_changed',1,'outside_area',NEW.outside_area));
 INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,created_at,dedupe) VALUES(NEW.id,'location_changed','managers',NEW.updated_at,NEW.id||':location:'||NEW.version);
END;
DROP TRIGGER rescue_payment_audit;
CREATE TRIGGER rescue_payment_audit AFTER INSERT ON rescue_payment_records BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at,after_json) VALUES(NEW.request_id,'payment_recorded',NEW.actor,NEW.created_at,json_object('payment_id',NEW.id,'amount',NEW.amount,'method',NEW.method));
END;
CREATE TRIGGER rescue_quote_status_diff AFTER UPDATE OF status ON rescue_quotations WHEN OLD.status<>NEW.status BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at,before_json,after_json) SELECT NEW.request_id,'quote_transition',CASE WHEN NEW.status IN ('accepted','rejected') THEN 'customer' ELSE actor END,COALESCE(NEW.decided_at,updated_at),json_object('version',OLD.version,'status',OLD.status),json_object('version',NEW.version,'status',NEW.status,'total',NEW.total) FROM rescue_requests WHERE id=NEW.request_id;
END;
CREATE INDEX rescue_staff_task_history ON rescue_assignments(accepted_by,status,created_at);
