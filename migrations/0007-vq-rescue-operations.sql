PRAGMA foreign_keys=ON;
CREATE TABLE rescue_incident_types(code TEXT PRIMARY KEY,label TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),sort_order INTEGER NOT NULL DEFAULT 0);
INSERT INTO rescue_incident_types VALUES ('start','Không khởi động được',1,1),('tyre','Thủng / nổ lốp',1,2),('stall','Chết máy',1,3),('accident','Tai nạn',1,4),('fuel','Hết nhiên liệu',1,5),('battery','Hết ắc quy',1,6),('other','Sự cố khác',1,7);
CREATE TABLE rescue_attachments(id TEXT PRIMARY KEY,request_id TEXT NOT NULL REFERENCES rescue_requests(id),object_key TEXT NOT NULL UNIQUE,kind TEXT NOT NULL CHECK(kind IN ('customer','staff')),size INTEGER NOT NULL CHECK(size>0 AND size<=1048576),created_at INTEGER NOT NULL);
CREATE TABLE rescue_quotation_items(quotation_id TEXT NOT NULL REFERENCES rescue_quotations(id),position INTEGER NOT NULL,description TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>=0),PRIMARY KEY(quotation_id,position));
CREATE TABLE rescue_quotation_decisions(quotation_id TEXT PRIMARY KEY REFERENCES rescue_quotations(id),decision TEXT NOT NULL CHECK(decision IN ('accepted','rejected')),decided_at INTEGER NOT NULL);
CREATE TABLE rescue_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
INSERT INTO rescue_settings VALUES ('accepting','true'),('hotline',''),('alert_minutes','3'),('repeat_minutes','5'),('gps_retention_days','7'),('pii_retention_months','12'),('tracking_retention_days','7'),('sound','true'),('push','true'),('garage_latitude','21.0285'),('garage_longitude','105.8542');
CREATE TABLE rescue_service_areas(id TEXT PRIMARY KEY,name TEXT NOT NULL,min_lat REAL NOT NULL,max_lat REAL NOT NULL,min_lon REAL NOT NULL,max_lon REAL NOT NULL,CHECK(min_lat<=max_lat AND min_lon<=max_lon));
CREATE TABLE rescue_notifications(id INTEGER PRIMARY KEY,request_id TEXT REFERENCES rescue_requests(id),kind TEXT NOT NULL,audience TEXT NOT NULL CHECK(audience IN ('managers','team')),team_id TEXT REFERENCES rescue_teams(id),created_at INTEGER NOT NULL,dedupe TEXT NOT NULL UNIQUE);
CREATE TABLE rescue_push_subscriptions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,endpoint TEXT NOT NULL UNIQUE,p256dh TEXT NOT NULL,auth TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE rescue_notification_outbox(id INTEGER PRIMARY KEY,notification_id INTEGER NOT NULL REFERENCES rescue_notifications(id),subscription_id TEXT NOT NULL REFERENCES rescue_push_subscriptions(id) ON DELETE CASCADE,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed')),attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL,lease_until INTEGER,UNIQUE(notification_id,subscription_id));
ALTER TABLE rescue_requests ADD COLUMN outside_area INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rescue_requests ADD COLUMN anonymized_at INTEGER;
ALTER TABLE rescue_requests ADD COLUMN legal_hold INTEGER NOT NULL DEFAULT 0 CHECK(legal_hold IN (0,1));
ALTER TABLE rescue_requests ADD COLUMN last_alert_at INTEGER;
ALTER TABLE rescue_staff_roles ADD COLUMN read_notification_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rescue_requests ADD COLUMN incident_label TEXT;
CREATE INDEX rescue_location_history_assignment_time ON rescue_location_history(assignment_id,recorded_at);
CREATE INDEX rescue_attachments_request ON rescue_attachments(request_id,kind);
CREATE INDEX rescue_notifications_audience ON rescue_notifications(audience,team_id,id);
CREATE INDEX rescue_outbox_due ON rescue_notification_outbox(status,next_attempt,lease_until);
CREATE INDEX rescue_requests_phone ON rescue_requests(phone,created_at);
CREATE TRIGGER rescue_notify_new AFTER INSERT ON rescue_requests BEGIN
 INSERT INTO rescue_notifications(request_id,kind,audience,created_at,dedupe) VALUES(NEW.id,'request_new','managers',NEW.created_at,NEW.id||':new');
END;
CREATE TRIGGER rescue_notify_status AFTER UPDATE OF status ON rescue_requests WHEN OLD.status<>NEW.status BEGIN
 INSERT INTO rescue_notifications(request_id,kind,audience,created_at,dedupe) VALUES(NEW.id,NEW.status,'managers',NEW.updated_at,NEW.id||':status:'||NEW.version);
END;
CREATE TRIGGER rescue_quote_items AFTER INSERT ON rescue_quotations BEGIN
 INSERT INTO rescue_quotation_items SELECT NEW.id,CAST(j.key AS INTEGER),json_extract(j.value,'$.description'),json_extract(j.value,'$.amount') FROM json_each(NEW.items) j;
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) SELECT NEW.request_id,'quote_created',actor,NEW.created_at FROM rescue_requests WHERE id=NEW.request_id;
END;
CREATE TRIGGER rescue_quote_decision AFTER UPDATE OF status ON rescue_quotations WHEN OLD.status='pending' AND NEW.status IN ('accepted','rejected') BEGIN
 INSERT INTO rescue_quotation_decisions VALUES(NEW.id,NEW.status,NEW.decided_at);
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) VALUES(NEW.request_id,'quote_'||NEW.status,'customer',NEW.decided_at);
 INSERT INTO rescue_notifications(request_id,kind,audience,created_at,dedupe) VALUES(NEW.request_id,'quote_'||NEW.status,'managers',NEW.decided_at,NEW.id||':decision');
END;
CREATE TRIGGER rescue_notify_assignment AFTER INSERT ON rescue_assignments BEGIN
 INSERT INTO rescue_notifications(request_id,kind,audience,team_id,created_at,dedupe) VALUES(NEW.request_id,'assignment_new','team',NEW.team_id,NEW.created_at,NEW.id||':assigned');
END;
CREATE TRIGGER rescue_assignment_audit AFTER UPDATE OF status ON rescue_assignments WHEN OLD.status<>NEW.status BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) SELECT NEW.request_id,'assignment_'||NEW.status,actor,updated_at FROM rescue_requests WHERE id=NEW.request_id;
END;
CREATE TRIGGER rescue_payment_audit AFTER INSERT ON rescue_payment_records BEGIN
 INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) VALUES(NEW.request_id,'payment_recorded',NEW.actor,NEW.created_at);
END;
CREATE TRIGGER rescue_enqueue_push AFTER INSERT ON rescue_notifications BEGIN
 INSERT OR IGNORE INTO rescue_notification_outbox(notification_id,subscription_id,next_attempt)
 SELECT NEW.id,p.id,NEW.created_at FROM rescue_push_subscriptions p JOIN rescue_staff_roles r ON p.user_id=r.user_id
 WHERE (NEW.audience='managers' AND r.role IN ('admin','dispatcher')) OR (NEW.audience='team' AND EXISTS(SELECT 1 FROM rescue_team_members m WHERE m.team_id=NEW.team_id AND m.user_id=r.user_id));
END;
CREATE TRIGGER rescue_completion_guard BEFORE UPDATE OF status ON rescue_requests WHEN NEW.status='completed' AND OLD.status<>'completed' BEGIN
 SELECT CASE WHEN length(trim(COALESCE(NEW.result,'')))=0 OR NOT EXISTS(SELECT 1 FROM rescue_quotations WHERE request_id=NEW.id AND status='accepted') THEN RAISE(ABORT,'completion prerequisites') END;
END;
