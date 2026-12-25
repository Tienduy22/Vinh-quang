-- Preserve the original kind constraint while distinguishing technical questions.
ALTER TABLE vq_service_requests ADD COLUMN request_kind TEXT NOT NULL DEFAULT 'contact'
 CHECK (request_kind IN ('booking','contact','question'));
UPDATE vq_service_requests SET request_kind = 'booking' WHERE kind = 'booking';
CREATE INDEX IF NOT EXISTS vq_service_requests_kind_created
 ON vq_service_requests(request_kind, created_at DESC);
