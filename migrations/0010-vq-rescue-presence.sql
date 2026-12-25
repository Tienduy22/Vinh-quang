ALTER TABLE rescue_staff_roles ADD COLUMN last_seen_at INTEGER;
CREATE INDEX rescue_staff_presence ON rescue_staff_roles(role,last_seen_at);
CREATE TRIGGER rescue_notify_assignment_update AFTER UPDATE OF status ON rescue_assignments WHEN OLD.status<>NEW.status AND NEW.status IN ('cancelled','declined','completed') BEGIN
 INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,team_id,created_at,dedupe) VALUES(NEW.request_id,'assignment_'||NEW.status,'team',NEW.team_id,COALESCE(NEW.ended_at,NEW.created_at),NEW.id||':'||NEW.status);
END;
