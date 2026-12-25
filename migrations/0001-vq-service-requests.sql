-- Dedicated inbox; does not alter EmDash tables.
CREATE TABLE IF NOT EXISTS vq_service_requests (
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL CHECK (kind IN ('booking','contact')),
 customer_name TEXT NOT NULL,
 phone TEXT NOT NULL,
 email TEXT,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','processing','closed'))
);
CREATE INDEX IF NOT EXISTS vq_service_requests_created ON vq_service_requests(created_at);
CREATE INDEX IF NOT EXISTS vq_service_requests_phone ON vq_service_requests(phone,created_at);
