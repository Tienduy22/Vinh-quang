-- Extend the dedicated inbox without rewriting existing customer submissions.
ALTER TABLE vq_service_requests ADD COLUMN workflow_status TEXT NOT NULL DEFAULT 'new'
 CHECK (workflow_status IN ('new','processing','contacted','completed','cancelled'));
UPDATE vq_service_requests SET workflow_status = CASE
 WHEN status = 'processing' THEN 'processing'
 WHEN status = 'closed' THEN 'completed'
 ELSE 'new' END;
CREATE INDEX IF NOT EXISTS vq_service_requests_workflow
 ON vq_service_requests(workflow_status, created_at DESC);
