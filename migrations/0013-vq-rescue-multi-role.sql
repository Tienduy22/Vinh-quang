ALTER TABLE rescue_staff_roles ADD COLUMN can_staff INTEGER NOT NULL DEFAULT 0 CHECK(can_staff IN (0,1));
DROP TRIGGER rescue_gps_insert_guard;
DROP TRIGGER rescue_gps_update_guard;
CREATE TRIGGER rescue_gps_insert_guard BEFORE INSERT ON rescue_live_locations BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rescue_assignments a JOIN rescue_team_members m ON m.team_id=a.team_id AND m.user_id=a.accepted_by JOIN rescue_staff_roles r ON r.user_id=m.user_id AND (r.role='staff' OR r.can_staff=1) WHERE a.id=NEW.assignment_id AND a.status='active') THEN RAISE(ABORT,'GPS no longer authorized') END;
END;
CREATE TRIGGER rescue_gps_update_guard BEFORE UPDATE ON rescue_live_locations BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM rescue_assignments a JOIN rescue_team_members m ON m.team_id=a.team_id AND m.user_id=a.accepted_by JOIN rescue_staff_roles r ON r.user_id=m.user_id AND (r.role='staff' OR r.can_staff=1) WHERE a.id=NEW.assignment_id AND a.status='active') THEN RAISE(ABORT,'GPS no longer authorized') END;
END;
DROP TRIGGER rescue_assignment_accept_guard;
CREATE TRIGGER rescue_assignment_accept_guard BEFORE UPDATE OF status ON rescue_assignments WHEN NEW.status='accepted' AND OLD.status<>'accepted' BEGIN
 SELECT CASE WHEN NEW.accepted_by IS NULL OR NOT EXISTS(SELECT 1 FROM rescue_team_members m JOIN rescue_staff_roles r ON r.user_id=m.user_id WHERE m.team_id=NEW.team_id AND m.user_id=NEW.accepted_by AND (r.role='staff' OR r.can_staff=1)) THEN RAISE(ABORT,'assignment requires authorized team member') END;
END;
DROP TRIGGER rescue_member_busy_insert;
CREATE TRIGGER rescue_member_busy_insert BEFORE INSERT ON rescue_team_members
 WHEN EXISTS(SELECT 1 FROM rescue_assignments WHERE team_id=NEW.team_id AND status IN ('accepted','active'))
 BEGIN SELECT RAISE(ABORT,'team membership locked by accepted assignment'); END;
