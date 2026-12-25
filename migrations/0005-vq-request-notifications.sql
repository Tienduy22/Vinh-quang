-- Notification outbox: new requests only, no personal data copied into the queue.
CREATE TABLE IF NOT EXISTS vq_request_notifications (
 request_id TEXT PRIMARY KEY REFERENCES vq_service_requests(id) ON DELETE CASCADE,
 attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 sent_at TEXT
);
CREATE INDEX IF NOT EXISTS vq_request_notifications_due ON vq_request_notifications(sent_at,next_attempt_at);
CREATE TRIGGER IF NOT EXISTS vq_enqueue_request_notification AFTER INSERT ON vq_service_requests
BEGIN
 INSERT INTO vq_request_notifications(request_id) VALUES(NEW.id) ON CONFLICT(request_id) DO NOTHING;
END;
