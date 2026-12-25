CREATE TRIGGER rescue_request_actor_guard BEFORE UPDATE OF status ON rescue_requests WHEN OLD.status<>NEW.status AND NEW.actor<>'customer' BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rescue_staff_roles WHERE user_id=NEW.actor) THEN RAISE(ABORT,'rescue actor no longer authorized') END;
END;
CREATE TRIGGER rescue_gps_insert_guard BEFORE INSERT ON rescue_live_locations BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rescue_assignments a JOIN rescue_team_members m ON m.team_id=a.team_id AND m.user_id=a.accepted_by JOIN rescue_staff_roles r ON r.user_id=m.user_id AND r.role='staff' WHERE a.id=NEW.assignment_id AND a.status='active') THEN RAISE(ABORT,'GPS no longer authorized') END;
END;
CREATE TRIGGER rescue_gps_update_guard BEFORE UPDATE ON rescue_live_locations BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rescue_assignments a JOIN rescue_team_members m ON m.team_id=a.team_id AND m.user_id=a.accepted_by JOIN rescue_staff_roles r ON r.user_id=m.user_id AND r.role='staff' WHERE a.id=NEW.assignment_id AND a.status='active') THEN RAISE(ABORT,'GPS no longer authorized') END;
END;
CREATE TRIGGER rescue_staff_payment_guard BEFORE INSERT ON rescue_payment_records WHEN EXISTS(SELECT 1 FROM rescue_staff_roles WHERE user_id=NEW.actor AND role='staff') BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rescue_assignments a JOIN rescue_team_members m ON m.team_id=a.team_id AND m.user_id=a.accepted_by WHERE a.request_id=NEW.request_id AND a.status='active' AND a.accepted_by=NEW.actor) THEN RAISE(ABORT,'payment no longer authorized') END;
END;
CREATE INDEX rescue_requests_period ON rescue_requests(created_at);
CREATE INDEX rescue_payment_period ON rescue_payment_records(created_at,request_id);
CREATE INDEX rescue_assignments_request ON rescue_assignments(request_id,created_at);
CREATE INDEX rescue_assignments_team ON rescue_assignments(team_id,created_at);
