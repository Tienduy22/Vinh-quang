import { sendPush } from './push.mjs';
import { notificationAllowed } from './notification-policy.mjs';
const MIN = 60000, DAY = 86400000;
export async function readSettings(db) { const rows = (await db.prepare('SELECT key,value FROM rescue_settings').all()).results; return Object.fromEntries(rows.map(x => [x.key, x.value])); }
function integer(value, fallback, min, max) { const n = Number(value); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; }
export async function scheduledRescue(env, { cleanup = true } = {}) {
    if (env.RESCUE_ENABLED !== 'true' || !env.DB || env.RESCUE_DB)
        return;
    const db = env.DB, t = Date.now(), config = await readSettings(db);
    const alert = integer(config.alert_minutes, 3, 1, 60) * MIN, repeat = integer(config.repeat_minutes, 5, 1, 60) * MIN;
    // A unique notification key and conditional claim make overlapping cron invocations safe.
    const due = (await db.prepare("SELECT id,created_at,last_alert_at FROM rescue_requests WHERE status='new' AND created_at<=? AND (last_alert_at IS NULL OR last_alert_at<=?) ORDER BY created_at LIMIT 100").bind(t - alert, t - repeat).all()).results;
    for (const r of due) {
        const mark = r.last_alert_at === null ? r.created_at + alert : r.last_alert_at + repeat;
        await db.batch([db.prepare("INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,created_at,dedupe) SELECT id,'request_overdue','managers',?,id||':overdue:'||? FROM rescue_requests WHERE id=? AND status='new' AND COALESCE(last_alert_at,0)=?").bind(t, mark, r.id, r.last_alert_at || 0), db.prepare("UPDATE rescue_requests SET last_alert_at=? WHERE id=? AND status='new' AND COALESCE(last_alert_at,0)=?").bind(t, r.id, r.last_alert_at || 0)]);
    }
    // Notify once for each stale GPS episode (new sample timestamp opens a new episode).
    // No coordinates or phone numbers enter the notification payload.
    const stale=(await db.prepare("SELECT a.id,a.request_id,MAX(COALESCE(l.recorded_at,0),COALESCE(a.gps_resumed_at,0),COALESCE(a.changed_at,r.departed_at,0)) AS last_at FROM rescue_assignments a JOIN rescue_requests r ON r.id=a.request_id LEFT JOIN rescue_live_locations l ON l.assignment_id=a.id WHERE a.status='active' AND a.gps_paused_at IS NULL AND r.status='en_route' AND MAX(COALESCE(l.recorded_at,0),COALESCE(a.gps_resumed_at,0),COALESCE(a.changed_at,r.departed_at,0))<? LIMIT 100").bind(t-integer(config.gps_stale_seconds,60,20,900)*1000).all()).results;
    for(const a of stale){await db.prepare("INSERT OR IGNORE INTO rescue_notifications(request_id,kind,audience,created_at,dedupe) SELECT request_id,'gps_stale','managers',?,id||':gps-stale:'||? FROM rescue_assignments WHERE id=? AND status='active'").bind(t,a.last_at||0,a.id).run();}
    if (config.push === 'true' && env.RESCUE_VAPID_PRIVATE_JWK && env.RESCUE_VAPID_PUBLIC_KEY && env.RESCUE_VAPID_SUBJECT) {
        const items = (await db.prepare("SELECT o.attempts,p.*,p.id AS subscription_id,o.id AS outbox_id,n.id AS notification_id,n.kind,n.audience,n.team_id FROM rescue_notification_outbox o JOIN rescue_push_subscriptions p ON p.id=o.subscription_id JOIN rescue_notifications n ON n.id=o.notification_id WHERE (o.status='pending' AND o.next_attempt<=?) OR (o.status='sending' AND o.lease_until<=?) ORDER BY o.next_attempt LIMIT 20").bind(t, t).all()).results;
        for (const item of items) {
            const claimed = await db.prepare("UPDATE rescue_notification_outbox SET status='sending',attempts=attempts+1,lease_until=? WHERE id=? AND ((status='pending' AND next_attempt<=?) OR (status='sending' AND lease_until<=?))").bind(t + MIN, item.outbox_id, t, t).run();
            if (!claimed.meta.changes)
                continue;
            try {
                const permitted = await notificationAllowed(db,item.notification_id,item.user_id);
                if (!permitted) {
                    await db.prepare("UPDATE rescue_notification_outbox SET status='failed' WHERE id=?").bind(item.outbox_id).run();
                    continue;
                }
                const response = await sendPush(env, item, { title: 'Vinh Quang · Cứu hộ', body: item.kind === 'assignment_new' ? 'Bạn có nhiệm vụ cứu hộ mới.' : 'Có cập nhật cứu hộ cần kiểm tra.', url: item.audience === 'team' ? '/staff/rescue-mobile' : '/staff/rescue' });
                if (response.status === 404 || response.status === 410) {
                    await db.prepare('DELETE FROM rescue_push_subscriptions WHERE id=?').bind(item.subscription_id).run();
                    continue;
                }
                if (!response.ok)
                    throw new Error('Push failed');
                await db.prepare("UPDATE rescue_notification_outbox SET status='sent',lease_until=NULL WHERE id=?").bind(item.outbox_id).run();
            }
            catch {
                const attempts = item.attempts + 1;
                await db.prepare("UPDATE rescue_notification_outbox SET status=?,next_attempt=?,lease_until=NULL WHERE id=?").bind(attempts >= 5 ? 'failed' : 'pending', t + MIN * Math.min(60, 2 ** attempts), item.outbox_id).run();
            }
        }
    }
    if (!cleanup)
        return;
    // Cleanup batches are bounded and restartable. Only expired terminal records are affected.
    const gpsCut = t - integer(config.gps_retention_days, 7, 1, 365) * DAY;
    const trackingCut = t - integer(config.tracking_retention_days, 7, 1, 365) * DAY;
    await db.batch([db.prepare('DELETE FROM rescue_rate_limits WHERE expires_at<?').bind(t), db.prepare('DELETE FROM rescue_location_history WHERE id IN (SELECT l.id FROM rescue_location_history l JOIN rescue_assignments a ON a.id=l.assignment_id WHERE a.ended_at IS NOT NULL AND a.ended_at<? LIMIT 500)').bind(gpsCut), db.prepare('DELETE FROM rescue_live_locations WHERE assignment_id IN (SELECT id FROM rescue_assignments WHERE ended_at IS NOT NULL AND ended_at<? LIMIT 500)').bind(gpsCut), db.prepare('UPDATE rescue_tracking_tokens SET revoked_at=? WHERE revoked_at IS NULL AND request_id IN (SELECT id FROM rescue_requests WHERE ended_at IS NOT NULL AND ended_at<? LIMIT 500)').bind(t, trackingCut)]);
    await db.prepare('UPDATE rescue_requests SET routing_latitude=NULL,routing_longitude=NULL,routing_checked_at=NULL WHERE id IN (SELECT id FROM rescue_requests WHERE ended_at IS NOT NULL AND ended_at<? AND (routing_latitude IS NOT NULL OR routing_longitude IS NOT NULL) LIMIT 500)').bind(gpsCut).run();
    const cutDate = new Date(t);
    cutDate.setUTCMonth(cutDate.getUTCMonth() - integer(config.pii_retention_months, 12, 1, 120));
    const cut = cutDate.getTime();
    const expired = (await db.prepare('SELECT id FROM rescue_requests WHERE ended_at IS NOT NULL AND ended_at<? AND legal_hold=0 AND anonymized_at IS NULL LIMIT 20').bind(cut).all()).results;
    for (const r of expired) {
        await db.batch([db.prepare("UPDATE rescue_requests SET phone='',address='',description='',vehicle='',plate='',latitude=0,longitude=0,routing_latitude=NULL,routing_longitude=NULL,routing_checked_at=NULL,result=NULL,anonymized_at=? WHERE id=? AND legal_hold=0 AND anonymized_at IS NULL").bind(t, r.id), db.prepare("UPDATE rescue_quotations SET note='',items=(SELECT json_group_array(json_object('description','Khoản phí','amount',amount)) FROM rescue_quotation_items WHERE quotation_id=rescue_quotations.id) WHERE request_id=? AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND anonymized_at=?)").bind(r.id, r.id, t), db.prepare("UPDATE rescue_quotation_items SET description='Khoản phí' WHERE quotation_id IN (SELECT id FROM rescue_quotations WHERE request_id=?) AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND anonymized_at=?)").bind(r.id, r.id, t), db.prepare('UPDATE rescue_assignments SET reason=NULL WHERE request_id=? AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND anonymized_at=?)').bind(r.id, r.id, t), db.prepare('UPDATE rescue_tracking_tokens SET revoked_at=? WHERE request_id=? AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND anonymized_at=?)').bind(t, r.id, r.id, t),db.prepare("UPDATE rescue_payment_records SET void_reason=CASE WHEN voided_at IS NULL THEN NULL ELSE 'Đã ẩn danh' END WHERE request_id=? AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND anonymized_at=?)").bind(r.id,r.id,t),db.prepare('DELETE FROM rescue_idempotency_keys WHERE request_id=? AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND anonymized_at=?)').bind(r.id,r.id,t)]);
    }
    if (env.RESCUE_MEDIA) {
        const images = (await db.prepare('SELECT a.id,a.object_key FROM rescue_attachments a JOIN rescue_requests r ON r.id=a.request_id WHERE r.anonymized_at IS NOT NULL LIMIT 50').all()).results;
        for (const image of images) {
            try {
                await env.RESCUE_MEDIA.delete(image.object_key);
                await db.prepare('DELETE FROM rescue_attachments WHERE id=?').bind(image.id).run();
            }
            catch { }
        }
        // R2 put may succeed before a database transaction fails; scan a bounded page,
        // only delete unreferenced objects older than one day.
        const cursor = config._media_cursor || undefined;
        try {
            const page = await env.RESCUE_MEDIA.list({ prefix: 'rescue/', limit: 100, ...(cursor ? { cursor } : {}) });
            for (const object of page.objects) {
                if (+new Date(object.uploaded) < t - DAY && !await db.prepare('SELECT 1 FROM rescue_attachments WHERE object_key=?').bind(object.key).first())
                    await env.RESCUE_MEDIA.delete(object.key);
            }
            await db.prepare("INSERT INTO rescue_settings(key,value) VALUES('_media_cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(page.truncated ? page.cursor : '').run();
        }
        catch {
            await db.prepare("DELETE FROM rescue_settings WHERE key='_media_cursor'").run();
        }
    }
}
