-- Store only keyed digests of client IP and fixed time windows.
CREATE TABLE IF NOT EXISTS vq_request_rate_limits (
 key TEXT PRIMARY KEY,
 count INTEGER NOT NULL CHECK (count >= 1),
 expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS vq_request_rate_limits_expires
 ON vq_request_rate_limits(expires_at);
