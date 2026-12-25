CREATE TABLE rescue_team_shifts (
 team_id TEXT PRIMARY KEY REFERENCES rescue_teams(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES rescue_staff_roles(user_id),
 state TEXT NOT NULL CHECK(state IN ('garage','returning','off_duty')),
 latitude REAL,
 longitude REAL,
 accuracy REAL,
 recorded_at INTEGER,
 updated_at INTEGER NOT NULL
);
CREATE INDEX rescue_team_shifts_state ON rescue_team_shifts(state,recorded_at);
CREATE TRIGGER rescue_start_return AFTER UPDATE OF status ON rescue_requests
WHEN NEW.status='completed' AND OLD.status<>'completed'
BEGIN
 INSERT INTO rescue_team_shifts(team_id,user_id,state,latitude,longitude,accuracy,recorded_at,updated_at)
 SELECT a.team_id,a.accepted_by,'returning',l.latitude,l.longitude,l.accuracy,l.recorded_at,NEW.updated_at
 FROM rescue_assignments a LEFT JOIN rescue_live_locations l ON l.assignment_id=a.id
 WHERE a.request_id=NEW.id AND a.accepted_by IS NOT NULL AND a.status IN ('active','completed')
 ORDER BY a.created_at DESC LIMIT 1
 ON CONFLICT(team_id) DO UPDATE SET user_id=excluded.user_id,state='returning',latitude=excluded.latitude,longitude=excluded.longitude,accuracy=excluded.accuracy,recorded_at=excluded.recorded_at,updated_at=excluded.updated_at;
END;
