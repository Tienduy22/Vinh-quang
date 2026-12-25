import { distanceKm, requireCondition as check } from './domain.mjs';
export async function mapBudget(db, env) { const configured = Number(env.RESCUE_MAP_DAILY_LIMIT || 1000); const cap = Number.isInteger(configured) && configured >= 1 && configured <= 100000 ? configured : 1000; const day = Math.floor(Date.now() / 86400000); const r = await db.prepare('INSERT INTO rescue_rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count<?').bind('geoapify:' + day, (day + 1) * 86400000, cap).run(); check(r.meta.changes, 'MAP_QUOTA', 'Đã đạt giới hạn tra cứu bản đồ. Vui lòng chọn vị trí thủ công.', 429); }
export async function refreshRouting(env, r, a, point) { if (!env.DB || env.RESCUE_DB || !env.RESCUE_GEOAPIFY_KEY || r.status !== 'en_route')
    return; const db = env.DB, t = Date.now(), previous = r.routing_checked_at || 0; const moved = Number.isFinite(r.routing_latitude) && Number.isFinite(r.routing_longitude) ? distanceKm(r.routing_latitude, r.routing_longitude, point.latitude, point.longitude) : Infinity; if (t - previous < 120000 || t - previous < 300000 && moved < 1)
    return; const claim = await db.prepare("UPDATE rescue_requests SET routing_checked_at=?,routing_latitude=?,routing_longitude=? WHERE id=? AND status='en_route' AND COALESCE(routing_checked_at,0)=? AND EXISTS(SELECT 1 FROM rescue_assignments WHERE id=? AND status='active' AND gps_paused_at IS NULL)").bind(t, point.latitude, point.longitude, r.id, previous, a.id).run(); if (!claim.meta.changes)
    return; try {
    await mapBudget(db, env);
    const q = new URLSearchParams({ waypoints: `${point.latitude},${point.longitude}|${r.latitude},${r.longitude}`, mode: 'drive', apiKey: env.RESCUE_GEOAPIFY_KEY });
    const res = await fetch('https://api.geoapify.com/v1/routing?' + q, { signal: AbortSignal.timeout(3500) });
    if (!res.ok)
        return;
    const data = await res.json();
    const time = data.features?.[0]?.properties?.time;
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0 || time > 86400)
        return;
    await db.prepare("UPDATE rescue_requests SET eta_minutes=?,eta_source='routing',eta_updated_at=? WHERE id=? AND status='en_route' AND routing_checked_at=? AND COALESCE(eta_updated_at,0)<=? AND EXISTS(SELECT 1 FROM rescue_assignments WHERE id=? AND status='active' AND gps_paused_at IS NULL)").bind(Math.max(1, Math.ceil(time / 60)), Date.now(), r.id, t, t, a.id).run();
}
catch { /* Retain the last reliable ETA. */ } }
