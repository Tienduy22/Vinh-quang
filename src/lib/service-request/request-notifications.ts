/** Optional Resend email notification; no customer personal data leaves D1. */
export async function processRequestNotifications(runtime: Env) {
  const { DB: db, EMDASH_SITE_URL: site } = runtime;
  const { VQ_RESEND_API_KEY: key, VQ_NOTIFICATION_FROM: from, VQ_NOTIFICATION_TO: to } = runtime as Env & {
    VQ_RESEND_API_KEY?: string; VQ_NOTIFICATION_FROM?: string; VQ_NOTIFICATION_TO?: string;
  };
  if (!key || !from || !to) return;
  const inbox = new URL('/staff/service-requests', site);
  if (inbox.protocol !== 'https:') return;
  const now = new Date().toISOString();
  const batch = await db.prepare(`SELECT request_id FROM vq_request_notifications
    WHERE sent_at IS NULL AND attempts < 6 AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT 10`).bind(now).all<{request_id:string}>();
  if (!batch.success) throw new Error('Notification queue unavailable');
  for (const row of batch.results) {
    // Atomic lease prevents concurrent cron runs sending the same request.
    const lease = new Date(Date.now() + 15 * 60_000).toISOString();
    const claim = await db.prepare(`UPDATE vq_request_notifications SET attempts=attempts+1,next_attempt_at=?
      WHERE request_id=? AND sent_at IS NULL AND attempts<6 AND next_attempt_at<=?`).bind(lease,row.request_id,now).run();
    if (!claim.success || !claim.meta.changes) continue;
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method:'POST', headers:{ Authorization:`Bearer ${key}`, 'Content-Type':'application/json', 'Idempotency-Key':`vq-request-${row.request_id}` },
        body:JSON.stringify({from,to:[to],subject:'Vinh Quang Motors: yêu cầu khách hàng mới',text:`Có yêu cầu mới, mã ${row.request_id}. Đăng nhập để xem và xử lý: ${inbox.href}`}),
        signal:AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error('Notification provider rejected request');
      await db.prepare('UPDATE vq_request_notifications SET sent_at=? WHERE request_id=?').bind(new Date().toISOString(),row.request_id).run();
    } catch {
      // Keep pending for retry. Never log recipient, API token or customer details.
      console.warn('[vq-notifications] delivery not confirmed');
    }
  }
}
