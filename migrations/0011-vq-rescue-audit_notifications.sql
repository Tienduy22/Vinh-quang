-- Extend v0.1 audit coverage without copying PII into the audit log.
DROP TRIGGER rescue_customer_location_audit;
ALTER TABLE rescue_assignments ADD COLUMN changed_by TEXT;
ALTER TABLE rescue_assignments ADD COLUMN changed_at INTEGER;
ALTER TABLE rescue_attachments ADD COLUMN uploaded_by TEXT;
DROP TRIGGER rescue_assignment_audit;
DROP TRIGGER rescue_attachment_audit;
DROP TRIGGER rescue_terminal;
CREATE TRIGGER rescue_audit_created AFTER INSERT ON rescue_requests BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) VALUES(NEW.id,'request_created',NEW.actor,NEW.created_at);
END;
CREATE TRIGGER rescue_audit_position AFTER UPDATE OF latitude,longitude,address ON rescue_requests WHEN NEW.anonymized_at IS NULL AND (OLD.latitude IS NOT NEW.latitude OR OLD.longitude IS NOT NEW.longitude OR OLD.address IS NOT NEW.address) BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) VALUES(NEW.id,'location_changed',NEW.actor,NEW.updated_at);
 INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,created_at,dedupe) VALUES(NEW.id,'location_changed','managers',NEW.updated_at,NEW.id||':location:'||NEW.version);
END;
CREATE TRIGGER rescue_audit_manual_eta AFTER UPDATE OF eta_minutes,eta_updated_at ON rescue_requests WHEN NEW.eta_source='manual' AND NEW.eta_updated_at IS NOT OLD.eta_updated_at BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) VALUES(NEW.id,'eta_changed',NEW.actor,NEW.eta_updated_at);
END;
CREATE TRIGGER rescue_audit_assignment_created AFTER INSERT ON rescue_assignments BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) SELECT NEW.request_id,'assignment_created',COALESCE(NEW.changed_by,actor),NEW.created_at FROM rescue_requests WHERE id=NEW.request_id;
END;
CREATE TRIGGER rescue_notify_assignment_changes AFTER UPDATE OF status ON rescue_assignments WHEN OLD.status<>NEW.status AND NEW.status IN ('declined','cancelled') BEGIN
 INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,created_at,dedupe) VALUES(NEW.request_id,'assignment_'||NEW.status,'managers',COALESCE(NEW.ended_at,NEW.created_at),NEW.id||':'||NEW.status);
 INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,team_id,created_at,dedupe) VALUES(NEW.request_id,'assignment_'||NEW.status,'team',NEW.team_id,COALESCE(NEW.ended_at,NEW.created_at),NEW.id||':team:'||NEW.status);
END;
CREATE TRIGGER rescue_notify_quote_revision AFTER INSERT ON rescue_quotations WHEN NEW.version>1 BEGIN
 INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,team_id,created_at,dedupe) SELECT NEW.request_id,'quote_revised','team',team_id,NEW.created_at,NEW.id||':revision:'||id FROM rescue_assignments WHERE request_id=NEW.request_id AND status IN ('pending','accepted','active');
END;
CREATE TRIGGER rescue_audit_anonymized AFTER UPDATE OF anonymized_at ON rescue_requests WHEN OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) VALUES(NEW.id,'request_anonymized','system',NEW.anonymized_at);
END;
CREATE INDEX rescue_audit_request_time ON rescue_audit_logs(request_id,created_at);

CREATE TRIGGER rescue_assignment_audit AFTER UPDATE OF status ON rescue_assignments WHEN OLD.status<>NEW.status BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) SELECT NEW.request_id,'assignment_'||NEW.status,COALESCE(NEW.changed_by,actor),COALESCE(NEW.changed_at,NEW.ended_at,updated_at) FROM rescue_requests WHERE id=NEW.request_id;
END;
CREATE TRIGGER rescue_attachment_audit AFTER INSERT ON rescue_attachments BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) VALUES(NEW.request_id,'attachment_'||NEW.kind,COALESCE(NEW.uploaded_by,'legacy'),NEW.created_at);
END;
CREATE TRIGGER rescue_terminal AFTER UPDATE OF status ON rescue_requests WHEN NEW.status IN ('completed','cancelled') AND OLD.status<>NEW.status BEGIN
 UPDATE rescue_assignments SET status=CASE WHEN NEW.status='completed' THEN 'completed' ELSE 'cancelled' END,ended_at=NEW.updated_at,changed_by=NEW.actor,changed_at=NEW.updated_at WHERE request_id=NEW.id AND status IN ('pending','accepted','active');
END;

-- Prevent a completed assignment from being updated or reassigned as live.
CREATE TRIGGER rescue_member_busy_delete BEFORE DELETE ON rescue_team_members
 WHEN EXISTS(SELECT 1 FROM rescue_assignments WHERE team_id=OLD.team_id AND status IN ('pending','accepted','active'))
 BEGIN SELECT RAISE(ABORT,'team membership locked by active assignment'); END;
CREATE TRIGGER rescue_member_busy_insert BEFORE INSERT ON rescue_team_members
 WHEN EXISTS(SELECT 1 FROM rescue_assignments WHERE team_id=NEW.team_id AND status IN ('pending','accepted','active'))
 BEGIN SELECT RAISE(ABORT,'team membership locked by active assignment'); END;
CREATE TRIGGER rescue_team_busy_disable BEFORE UPDATE OF available ON rescue_teams
 WHEN OLD.available<>NEW.available AND NEW.available=0 AND EXISTS(SELECT 1 FROM rescue_assignments WHERE team_id=OLD.id AND status IN ('pending','accepted','active'))
 BEGIN SELECT RAISE(ABORT,'team is assigned'); END;

-- A network retry of the same re-encoded image must not consume another upload slot.
ALTER TABLE rescue_attachments ADD COLUMN content_hash TEXT;
CREATE UNIQUE INDEX rescue_attachment_content ON rescue_attachments(request_id,kind,content_hash);
