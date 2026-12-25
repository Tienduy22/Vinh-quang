-- ONLY on isolated demo DB. Do not use after real records have been attached to demo teams.
DELETE FROM rescue_notification_outbox WHERE notification_id IN (SELECT id FROM rescue_notifications WHERE request_id GLOB 'vq-demo-20261217-req-*');
DELETE FROM rescue_notifications WHERE request_id GLOB 'vq-demo-20261217-req-*';
DELETE FROM rescue_live_locations WHERE assignment_id IN (SELECT id FROM rescue_assignments WHERE request_id GLOB 'vq-demo-20261217-req-*');
DELETE FROM rescue_location_history WHERE assignment_id IN (SELECT id FROM rescue_assignments WHERE request_id GLOB 'vq-demo-20261217-req-*');
DELETE FROM rescue_payment_records WHERE request_id GLOB 'vq-demo-20261217-req-*';
DELETE FROM rescue_quotation_decisions WHERE quotation_id IN (SELECT id FROM rescue_quotations WHERE request_id GLOB 'vq-demo-20261217-req-*');
DELETE FROM rescue_quotation_items WHERE quotation_id IN (SELECT id FROM rescue_quotations WHERE request_id GLOB 'vq-demo-20261217-req-*');
DELETE FROM rescue_quotations WHERE request_id GLOB 'vq-demo-20261217-req-*';
DELETE FROM rescue_assignments WHERE request_id GLOB 'vq-demo-20261217-req-*';
DELETE FROM rescue_tracking_tokens WHERE request_id GLOB 'vq-demo-20261217-req-*';
DELETE FROM rescue_idempotency_keys WHERE request_id GLOB 'vq-demo-20261217-req-*';
DELETE FROM rescue_status_history WHERE request_id GLOB 'vq-demo-20261217-req-*';
DELETE FROM rescue_audit_logs WHERE request_id GLOB 'vq-demo-20261217-req-*';
DELETE FROM rescue_requests WHERE id GLOB 'vq-demo-20261217-req-*';
DELETE FROM rescue_team_members WHERE team_id GLOB 'vq-demo-20261217-team-*';
DELETE FROM rescue_teams WHERE id GLOB 'vq-demo-20261217-team-*';
DELETE FROM rescue_staff_roles WHERE user_id GLOB 'vq-demo-20261217-staff-*' OR user_id='vq-demo-20261217-dispatcher';
