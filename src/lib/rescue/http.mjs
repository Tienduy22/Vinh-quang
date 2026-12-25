import { RescueError, requireCondition as check, validateRequest, coordinates, cleanText, transition, quoteTotal, distanceKm, incidents } from './domain.mjs';
import { readSettings } from './maintenance.mjs';
import { publicConfig, gpsThresholds, outsideArea, operationMap, report, exportReport, listNotifications, markRead, storeSubscription, removeSubscription, updateSettings, upsertIncident, upsertArea } from './operations.mjs';
import { uploadAttachment, getAttachment } from './storage.mjs';
import { refreshRouting } from './routing.mjs';
const now = () => Date.now();
const uuid = () => crypto.randomUUID();
const hex = x => Array.from(new Uint8Array(x), b => b.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const mac = async (secret, s) => hex(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(s)));
const sql = (db, q, ...v) => db.prepare(q).bind(...v);
const first = (db, q, ...v) => sql(db, q, ...v).first();
const all = async (db, q, ...v) => (await sql(db, q, ...v).all()).results;
const run = (db, q, ...v) => sql(db, q, ...v).run();
const terminal = s => ['completed', 'cancelled'].includes(s);
const fail = (message = 'Không tìm thấy yêu cầu.') => new RescueError('NOT_FOUND', message, 404);
const reply = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', ...headers } });
async function json(request) { check(request.headers.get('content-type')?.startsWith('application/json'), 'BAD_REQUEST', 'Dữ liệu không hợp lệ.', 400); const reader = request.body?.getReader(); check(reader, 'BAD_REQUEST', 'Thiếu dữ liệu.', 400); let n = 0, s = ''; const decoder = new TextDecoder(); try {
    while (true) {
        const { done, value } = await reader.read();
        if (done)
            break;
        n += value.byteLength;
        if (n > 32768) {
            await reader.cancel();
            throw new RescueError('TOO_LARGE', 'Dữ liệu quá lớn.', 413);
        }
        s += decoder.decode(value, { stream: true });
    }
    const value = JSON.parse(s + decoder.decode());
    check(value && typeof value === 'object' && !Array.isArray(value), 'BAD_REQUEST', 'Dữ liệu không hợp lệ.', 400);
    return value;
}
catch (e) {
    if (e instanceof RescueError)
        throw e;
    throw new RescueError('BAD_REQUEST', 'JSON không hợp lệ.', 400);
}
finally {
    reader.releaseLock();
} }
function cookieName(id) { return 'vq_rescue_' + id.replaceAll('-', ''); }
function cookie(id, token) { return `${cookieName(id)}=${token}; Path=/api/rescue; Secure; HttpOnly; SameSite=Strict; Max-Age=31536000`; }
function getCookie(request, id) { return (request.headers.get('cookie') || '').split(';').map(x => x.trim()).find(x => x.startsWith(cookieName(id) + '='))?.split('=')[1] || ''; }
async function tokenAccess(db, id, token) { check(/^[a-f0-9]{64}$/.test(token || ''), 'TRACKING_INVALID', 'Link theo dõi không hợp lệ.', 404); const r = await first(db, 'SELECT r.* FROM rescue_requests r JOIN rescue_tracking_tokens t ON t.request_id=r.id WHERE r.id=? AND t.token_hash=? AND t.revoked_at IS NULL AND r.anonymized_at IS NULL', id, await sha(token)); if (!r)
    throw fail(); const settings = await readSettings(db); check(!r.ended_at || now() < r.ended_at + (Number(settings.tracking_retention_days) || 7) * 86400000, 'TRACKING_EXPIRED', 'Link theo dõi đã hết hạn.', 410); return r; }
async function getRequest(db, id) { const r = await first(db, 'SELECT * FROM rescue_requests WHERE id=?', id); if (!r)
    throw fail(); return r; }
async function roleFor(db, user, env) { if (!user?.id)
    return null; const id = String(user.id); let r = await first(db, 'SELECT role,can_staff FROM rescue_staff_roles WHERE user_id=?', id); if (!r && env.RESCUE_BOOTSTRAP_ADMIN_ID === id && (user.role ?? 0) >= 40) {
    await run(db, "INSERT INTO rescue_staff_roles(user_id,role) SELECT ?,'admin' WHERE NOT EXISTS(SELECT 1 FROM rescue_staff_roles WHERE role='admin') ON CONFLICT DO NOTHING", id);
    r = await first(db, 'SELECT role,can_staff FROM rescue_staff_roles WHERE user_id=?', id);
} return r ? { id, role: r.role, canStaff: r.role === 'staff' || !!r.can_staff } : null; }
async function rate(db, env, request, kind, limit) { const key = await mac(env.RESCUE_SECRET, `${kind}:${Math.floor(now() / 600000)}:${request.headers.get('cf-connecting-ip') || 'local'}`); const r = await run(db, 'INSERT INTO rescue_rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count<?', key, now() + 600000, limit); check(r.meta.changes, 'RATE_LIMIT', 'Thao tác quá nhiều, vui lòng thử lại.', 429); return (await first(db, 'SELECT count FROM rescue_rate_limits WHERE key=?', key))?.count || 1; }
// Role revocation takes effect immediately. Release affected team assignments before removing membership.
function releaseRevokedMember(db, userId, actor, t) {
    return [sql(db, "UPDATE rescue_assignments SET status='cancelled',reason='Quyền nhân viên thay đổi',ended_at=?,changed_by=?,changed_at=? WHERE status IN ('pending','accepted','active') AND team_id IN (SELECT team_id FROM rescue_team_members WHERE user_id=?)",t,actor,t,userId),
        sql(db,"UPDATE rescue_requests SET status=CASE WHEN EXISTS(SELECT 1 FROM rescue_quotations q WHERE q.request_id=rescue_requests.id AND q.status='accepted') THEN 'awaiting_assignment' ELSE 'awaiting_quote' END,eta_minutes=NULL,eta_updated_at=NULL,routing_checked_at=NULL,routing_latitude=NULL,routing_longitude=NULL,version=version+1,actor=?,updated_at=? WHERE status NOT IN ('completed','cancelled') AND id IN (SELECT request_id FROM rescue_assignments WHERE changed_by=? AND changed_at=? AND status='cancelled' AND reason='Quyền nhân viên thay đổi')",actor,t,actor,t)];
}
async function latestQuote(db, id) { const q = await first(db, 'SELECT * FROM rescue_quotations WHERE request_id=? ORDER BY version DESC LIMIT 1', id); return q ? { ...q, items: JSON.parse(q.items) } : null; }
async function activeAssignment(db, id) { return first(db, "SELECT a.*,t.name AS team_name,t.phone AS team_phone FROM rescue_assignments a JOIN rescue_teams t ON t.id=a.team_id WHERE a.request_id=? AND a.status IN ('pending','accepted','active')", id); }
async function details(db, r, customer = false) { const [quote, assignment, history, payment] = await Promise.all([latestQuote(db, r.id), activeAssignment(db, r.id), all(db, 'SELECT to_status,created_at FROM rescue_status_history WHERE request_id=? ORDER BY id', r.id), first(db, 'SELECT COALESCE(SUM(amount),0) AS total FROM rescue_payment_records WHERE request_id=? AND voided_at IS NULL', r.id)]); const gps = assignment?.status === 'active' ? await first(db, 'SELECT latitude,longitude,accuracy,recorded_at FROM rescue_live_locations WHERE assignment_id=?', assignment.id) : null; const attachments = await all(db, 'SELECT id,kind,size,created_at FROM rescue_attachments WHERE request_id=? ORDER BY created_at', r.id); return { attachments, request: customer ? { id: r.id, code: r.code, status: r.status, incident: r.incident, incident_label: r.incident_label, latitude: r.latitude, longitude: r.longitude, address: r.address, eta_minutes: r.eta_minutes, result: r.result, eta_source: r.eta_source, eta_updated_at: r.eta_updated_at, departed_at: r.departed_at, ended_at: r.ended_at, version: r.version } : r, quote, assignment: assignment ? { id: assignment.id, team_name: assignment.team_name, team_phone: assignment.team_phone, status: assignment.status, gps_paused_at:assignment.gps_paused_at, accepted_by: customer ? undefined : assignment.accepted_by } : null, history, gps, payment: payment?.total || 0, paymentStatus: quote?.status==='accepted' && (payment?.total||0)>=quote.total ? 'paid' : (payment?.total||0)>0?'partially_paid':'unpaid' }; }
async function setStatus(db, r, to, actor, context = {}, result = null) { transition(r.status, to, { ...context, departed: !!r.departed_at }); const t = now(); const resultDb = await run(db, 'UPDATE rescue_requests SET status=?,actor=?,updated_at=?,version=version+1,received_at=CASE WHEN ?=\'received\' THEN ? ELSE received_at END,departed_at=CASE WHEN ?=\'en_route\' THEN COALESCE(departed_at,?) ELSE departed_at END,ended_at=CASE WHEN ? IN (\'completed\',\'cancelled\') THEN ? ELSE ended_at END,result=COALESCE(?,result) WHERE id=? AND version=?', to, actor, t, to, t, to, t, to, t, result, r.id, r.version); check(resultDb.meta.changes, 'CONFLICT', 'Dữ liệu đã thay đổi. Vui lòng tải lại.', 409); }
async function mapSearch(env, url, reverse) { const p = new URLSearchParams({ lang: 'vi', limit: '5' }); if (env.RESCUE_GEOAPIFY_KEY) { p.set('apiKey', env.RESCUE_GEOAPIFY_KEY); p.set('format', 'json'); } if (reverse) {
    check(url.searchParams.get('lat')?.trim()&&url.searchParams.get('lon')?.trim(),'INVALID_LOCATION','Thiếu tọa độ.');const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    coordinates(lat, lon);
    p.set('lat', String(lat));
    p.set('lon', String(lon));
}
else {
    const q = cleanText(url.searchParams.get('q'), 180);
    check(q.length >= 3, 'INVALID_QUERY', 'Nhập ít nhất 3 ký tự.');
    p.set('text', q);
    if (env.RESCUE_GEOAPIFY_KEY) p.set('filter', 'countrycode:vn');
    else { p.delete('text'); p.set('q', q); }
} if (!env.RESCUE_GEOAPIFY_KEY) { if (!reverse) p.set('countrycode', 'VN'); p.set('lang', 'default'); }
const endpoint = env.RESCUE_GEOAPIFY_KEY ? 'https://api.geoapify.com/v1/geocode/' + (reverse ? 'reverse' : 'search') : 'https://photon.komoot.io/' + (reverse ? 'reverse' : 'api');
const resp = await fetch(endpoint + '?' + p, { signal: AbortSignal.timeout(6000) }); check(resp.ok, 'MAP_UNAVAILABLE', 'Tìm kiếm địa chỉ tạm thời không khả dụng.', 503); const data = await resp.json();
if (env.RESCUE_GEOAPIFY_KEY) return (data.results || []).map(x => ({ address: x.formatted, latitude: x.lat, longitude: x.lon }));
return (data.features || []).filter(x => x.properties?.countrycode?.toUpperCase() === 'VN' && Array.isArray(x.geometry?.coordinates)).map(x => ({ address: [x.properties.name, x.properties.street, x.properties.housenumber, x.properties.district, x.properties.city, x.properties.county, x.properties.state, x.properties.country].filter(Boolean).join(', '), latitude: x.geometry.coordinates[1], longitude: x.geometry.coordinates[0] })); }
export async function handleRescue(context, env, staff = false) {
    const { request, url, params, locals } = context;
    const path = (params.path || '').split('/').filter(Boolean);
    const method = request.method;
    const db = env.DB;
    try {
        check(env.RESCUE_ENABLED === 'true' && db && !env.RESCUE_DB && typeof env.RESCUE_SECRET === 'string' && env.RESCUE_SECRET.length >= 32, 'UNAVAILABLE', 'Cứu hộ trực tuyến chưa khả dụng. Vui lòng gọi hotline.', 503);
        if (method !== 'GET') {
            check(request.headers.get('origin') === url.origin && request.headers.get('x-vq-rescue') === '1', 'FORBIDDEN', 'Yêu cầu không hợp lệ.', 403);
        }
        if (!staff) {
            if (path[0] === 'config' && method === 'GET')
                return reply({ ok: true, ...await publicConfig(db, env) });
            if (['geocode', 'reverse-geocode'].includes(path[0]) && method === 'GET') {
                return reply({ ok: true, items: await mapSearch(env, url, path[0] === 'reverse-geocode') });
            }
            if (path[0] === 'requests' && path.length === 1 && method === 'POST') {
                const attempts = await rate(db, env, request, 'create', 10);
                const config = await publicConfig(db, env);
                check(config.enabled, 'RESCUE_CLOSED', 'Tạm ngừng tiếp nhận trực tuyến. Vui lòng gọi hotline.', 503);
                const b = await json(request), v = validateRequest(b, config.incidents);
                check(/^[a-f0-9-]{36}$/i.test(b.key || ''), 'INVALID_KEY', 'Mã gửi không hợp lệ.');
                const key = await mac(env.RESCUE_SECRET, 'create:' + b.key), token = await mac(env.RESCUE_SECRET, 'tracking:' + b.key);
                const fingerprint = await sha(JSON.stringify(v));
                const previous = await first(db, 'SELECT request_id,payload_hash FROM rescue_idempotency_keys WHERE key=?', key);
                if (previous) {
                    check(!previous.payload_hash || previous.payload_hash === fingerprint, 'IDEMPOTENCY_CONFLICT', 'Mã gửi đã được dùng cho dữ liệu khác.', 409);
                    const r = await tokenAccess(db, previous.request_id, token);
                    return reply({ ok: true, id: r.id, code: r.code, link: `/rescue/${r.id}#${token}` }, 200, { 'set-cookie': cookie(r.id, token) });
                }
                const recent = await first(db, 'SELECT COUNT(*) AS total FROM rescue_requests WHERE phone=? AND created_at>?', v.phone, now()-600000);
                if (env.RESCUE_TURNSTILE_SECRET && (attempts >= 3 || recent.total >= 2 || b.turnstileToken)) {
                    check(env.RESCUE_TURNSTILE_SITE_KEY, 'UNAVAILABLE', 'Chưa cấu hình xác minh chống spam.', 503);
                    check(typeof b.turnstileToken === 'string' && b.turnstileToken.length > 0 && b.turnstileToken.length <= 2048, 'CHALLENGE', 'Vui lòng xác minh chống spam.', 403);
                    const data = new URLSearchParams({ secret: env.RESCUE_TURNSTILE_SECRET, response: typeof b.turnstileToken === 'string' ? b.turnstileToken : '' });
                    const verification = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: data, signal: AbortSignal.timeout(6000) });
                    const verified = verification.ok ? await verification.json() : {};
                    check(verified.success && verified.hostname === url.hostname && verified.action === 'rescue_create', 'CHALLENGE', 'Vui lòng xác minh chống spam.', 403);
                }
                const id = uuid(), code = 'CH-' + id.slice(0, 12).toUpperCase(), t = now(), outside = await outsideArea(db, v.latitude, v.longitude);
                await db.batch([sql(db, 'INSERT INTO rescue_requests(id,code,phone,incident,latitude,longitude,address,description,vehicle,plate,created_at,updated_at,incident_label,outside_area) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, code, v.phone, v.incident, v.latitude, v.longitude, v.address, v.description, v.vehicle, v.plate, t, t, config.incidents[v.incident], outside), sql(db, 'INSERT INTO rescue_tracking_tokens(token_hash,request_id) VALUES(?,?)', await sha(token), id), sql(db, 'INSERT INTO rescue_idempotency_keys(key,request_id,created_at,payload_hash) VALUES(?,?,?,?)', key, id, t, fingerprint)]);
                return reply({ ok: true, id, code, link: `/rescue/${id}#${token}` }, 201, { 'set-cookie': cookie(id, token) });
            }
            if (path[0] === 'requests' && path[1] === 'check-duplicate' && method === 'POST') {
                await rate(db, env, request, 'duplicate', 15);
                const b = await json(request);
                const phone = cleanText(b.phone, 24).replace(/[\s.()-]/g, '').replace(/^\+84/, '0');
                const ids = (request.headers.get('cookie') || '').split(';').map(x => x.trim().match(/^vq_rescue_([a-f0-9]{32})=([a-f0-9]{64})$/)).filter(Boolean);
                for (const match of ids) {
                    const raw = match[1], id = raw.replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
                    try {
                        const r = await tokenAccess(db, id, match[2]);
                        if (r.phone === phone && !terminal(r.status))
                            return reply({ ok: true, duplicate: true, link: `/rescue/${id}#${match[2]}` });
                    }
                    catch { }
                }
                return reply({ ok: true, duplicate: false });
            }
            if (path[0] === 'tracking' && path[1]) {
                const id = path[1];
                check(/^[a-f0-9-]{36}$/i.test(id), 'NOT_FOUND', 'Không tìm thấy yêu cầu.', 404);
                if (path[2] === 'session' && method === 'POST') {
                    await rate(db, env, request, 'session', 30);
                    const b = await json(request);
                    await tokenAccess(db, id, b.token);
                    return reply({ ok: true }, 200, { 'set-cookie': cookie(id, b.token) });
                }
                const r = await tokenAccess(db, id, getCookie(request, id));
                if (method === 'GET' && path.length === 2)
                    return reply({ ok: true, ...await details(db, r, true), gpsThresholds: gpsThresholds(await readSettings(db)) });
                if (path[2] === 'attachments' && method === 'POST') {
                    await rate(db, env, request, 'upload', 12);
                    const id2 = await uploadAttachment(db, env.RESCUE_MEDIA, request, id, 'customer', 'customer');
                    return reply({ ok: true, id: id2 }, 201);
                }
                if (path[2] === 'attachments' && path[3] && method === 'GET')
                    return await getAttachment(db, env.RESCUE_MEDIA, path[3], id);
                if (method === 'POST' && path[2] === 'cancel') {
                    await setStatus(db, r, 'cancelled', 'customer', { customer: true });
                    return reply({ ok: true });
                }
                if (method === 'PATCH' && path[2] === 'location') {
                    check(!r.departed_at && !terminal(r.status), 'LOCATION_LOCKED', 'Vui lòng liên hệ nhân viên.', 409);
                    const b = await json(request);
                    const v = coordinates(b.latitude, b.longitude);
                    const address = cleanText(b.address, 500);
                    const t = now(), outside = await outsideArea(db, v.latitude, v.longitude);
                    const changed = await db.batch([sql(db, "UPDATE rescue_requests SET latitude=?,longitude=?,address=?,outside_area=?,status=CASE WHEN status IN ('awaiting_assignment','assigned','ready') THEN 'awaiting_quote' ELSE status END,version=version+1,updated_at=?,actor='customer' WHERE id=? AND version=? AND departed_at IS NULL AND status NOT IN ('completed','cancelled')", v.latitude, v.longitude, address, outside, t, id, r.version), sql(db, "UPDATE rescue_quotations SET status='superseded' WHERE request_id=? AND status IN ('pending','accepted') AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND version=? AND updated_at=? AND actor='customer')", id, id, r.version + 1, t), sql(db, "UPDATE rescue_assignments SET status='cancelled',ended_at=?,changed_by='customer',changed_at=? WHERE request_id=? AND status IN ('pending','accepted') AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND version=? AND updated_at=? AND actor='customer')", t, t, id, id, r.version + 1, t)]);
                    check(changed[0].meta.changes, 'CONFLICT', 'Dữ liệu đã thay đổi.', 409);
                    return reply({ ok: true });
                }
                if (method === 'POST' && path[2] === 'quote-decision') {
                    const b = await json(request);
                    check(['accepted', 'rejected'].includes(b.decision) && !terminal(r.status), 'INVALID_QUOTE', 'Báo giá không hợp lệ.', 409);
                    const q = await latestQuote(db, id);
                    check(q && q.id === b.quoteId && q.status === 'pending', 'QUOTE_CONFLICT', 'Báo giá đã thay đổi.', 409);
                    const t = now();
                    const results = await db.batch([sql(db, "UPDATE rescue_quotations SET status=?,decided_at=? WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND version=? AND status NOT IN ('completed','cancelled'))", b.decision, t, q.id, id, r.version), sql(db, "UPDATE rescue_requests SET status=CASE WHEN status='awaiting_quote' AND ?='accepted' THEN 'awaiting_assignment' ELSE status END,version=version+1,updated_at=?,actor='customer' WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM rescue_quotations WHERE id=? AND status=? AND decided_at=?)", b.decision, t, id, r.version, q.id, b.decision, t)]);
                    check(results[0].meta.changes, 'QUOTE_CONFLICT', 'Báo giá đã thay đổi.', 409);
                    return reply({ ok: true });
                }
            }
            throw fail();
        }
        const actor = await roleFor(db, locals.user, env);
        check(actor, 'FORBIDDEN', 'Không có quyền cứu hộ.', 403);
        const manager = actor.role === 'admin' || actor.role === 'dispatcher';
        const admin = actor.role === 'admin';
        if (path[0] === 'me' && method === 'GET') {
            const config = await readSettings(db);
            return reply({ ok: true, actor, pushKey: config.push === 'true' ? env.RESCUE_VAPID_PUBLIC_KEY || null : null, sound: config.sound === 'true' });
        }
        if (path[0] === 'presence' && method === 'POST') { await run(db,'UPDATE rescue_staff_roles SET last_seen_at=? WHERE user_id=?',now(),actor.id); return reply({ok:true}); }
        if (path[0] === 'notifications' && method === 'GET')
            return reply({ ok: true, ...await listNotifications(db, actor, url) });
        if (path[0] === 'notifications' && path[1] === 'read' && method === 'POST') {
            const b = await json(request);
            await markRead(db, actor, b.id);
            return reply({ ok: true });
        }
        if (path[0] === 'push-subscriptions' && method === 'POST') {
            await storeSubscription(db, actor, await json(request));
            return reply({ ok: true });
        }
        if (path[0] === 'push-subscriptions' && method === 'DELETE') {
            await removeSubscription(db, actor, await json(request));
            return reply({ ok: true });
        }
        if (path[0] === 'operations-map' && manager && method === 'GET')
            return reply({ ok: true, ...await operationMap(db, url) });
        if (path[0] === 'settings' && admin) {
            if (method === 'GET')
                return reply({ ok: true, settings: await readSettings(db), incidents: await all(db, 'SELECT * FROM rescue_incident_types ORDER BY sort_order'), areas: await all(db, 'SELECT * FROM rescue_service_areas ORDER BY name') });
            const b = await json(request);
            if (path[1] === 'incidents' && method === 'POST') {
                await upsertIncident(db, actor, b);
                return reply({ ok: true });
            }
            if (path[1] === 'areas' && method === 'POST') {
                const id = await upsertArea(db, actor, b);
                return reply({ ok: true, id });
            }
            if (path[1] === 'areas' && path[2] && method === 'DELETE') {
                await db.batch([sql(db, 'DELETE FROM rescue_service_areas WHERE id=?', path[2]), sql(db, 'INSERT INTO rescue_audit_logs(action,actor,created_at) VALUES(?,?,?)', 'area_deleted', actor.id, now())]);
                return reply({ ok: true });
            }
            if (path.length === 1 && method === 'PATCH') {
                await updateSettings(db, actor, b);
                return reply({ ok: true });
            }
        }
        if (path[0] === 'requests' && manager) {
            if (path.length === 1 && method === 'GET') {
                const status = url.searchParams.get('status') || '', q = (url.searchParams.get('q') || '').slice(0, 100);
                const page = Math.max(1, Math.min(1000, Math.floor(Number(url.searchParams.get('page')) || 1)));
                const where = "((?='' OR status=?) OR (?='active' AND status NOT IN ('new','completed','cancelled')) OR (?='history' AND status IN ('completed','cancelled'))) AND (?='' OR code LIKE ? OR phone LIKE ? OR address LIKE ?)";
                const args = [status,status,status,status,q,`%${q}%`,`%${q}%`,`%${q}%`];
                const [items,total] = await Promise.all([all(db, `SELECT * FROM rescue_requests WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT 50 OFFSET ?`,...args,(page-1)*50),first(db,`SELECT COUNT(*) AS total FROM rescue_requests WHERE ${where}`,...args)]);
                return reply({ok:true,items,total:total.total,page,pageSize:50});
            }
            const id = path[1];
            if (id) {
                const r = await getRequest(db, id);
                if (method === 'GET' && path.length === 2)
                    return reply({ ok: true, ...await details(db, r) });
                if (method === 'GET' && path[2] === 'payments') return reply({ok:true,items:await all(db,'SELECT * FROM rescue_payment_records WHERE request_id=? ORDER BY created_at DESC,id DESC',id)});
                if (method === 'GET' && path[2] === 'quotations') return reply({ok:true,items:(await all(db,'SELECT * FROM rescue_quotations WHERE request_id=? ORDER BY version DESC',id)).map(q=>({...q,items:JSON.parse(q.items)}))});
                if (method === 'GET' && path[2] === 'assignments') return reply({ok:true,items:await all(db,'SELECT a.status,a.created_at,a.ended_at,a.reason,t.name AS team_name FROM rescue_assignments a JOIN rescue_teams t ON t.id=a.team_id WHERE a.request_id=? ORDER BY a.created_at DESC',id)});
                if (method === 'GET' && path[2] === 'attachments' && path[3])
                    return await getAttachment(db, env.RESCUE_MEDIA, path[3], id);
                if (method === 'GET' && path[2] === 'team-suggestions') {
                    const config=await readSettings(db), garageLat=Number(config.garage_latitude), garageLon=Number(config.garage_longitude);
                    const garageReady=config.garage_latitude!==''&&config.garage_longitude!==''&&Number.isFinite(garageLat)&&Number.isFinite(garageLon);
                    const teams = await all(db, "SELECT t.*,s.state AS shift_state,s.latitude AS shift_latitude,s.longitude AS shift_longitude,s.accuracy AS shift_accuracy,s.recorded_at AS shift_recorded_at FROM rescue_teams t LEFT JOIN rescue_team_shifts s ON s.team_id=t.id WHERE t.available=1 AND COALESCE(s.state,'garage')<>'off_duty' AND EXISTS(SELECT 1 FROM rescue_team_members m JOIN rescue_staff_roles rr ON rr.user_id=m.user_id AND (rr.role='staff' OR rr.can_staff=1) WHERE m.team_id=t.id) AND NOT EXISTS(SELECT 1 FROM rescue_assignments a WHERE a.team_id=t.id AND a.status IN ('pending','accepted','active'))");
                    const items=teams.flatMap(t=>{const returning=t.shift_state==='returning',fresh=returning&&t.shift_recorded_at>=now()-120000&&Number.isFinite(t.shift_accuracy)&&t.shift_accuracy>=0&&t.shift_accuracy<=100; if(returning&&!fresh)return [];const latitude=fresh?t.shift_latitude:garageReady?garageLat:t.latitude,longitude=fresh?t.shift_longitude:garageReady?garageLon:t.longitude;return [{...t,origin:returning?'returning':garageReady?'garage':'standby',locationRecordedAt:fresh?t.shift_recorded_at:null,distance:distanceKm(latitude,longitude,r.latitude,r.longitude)}];}).sort((a,b)=>a.distance-b.distance);
                    return reply({ ok: true, items });
                }
                if (method === 'POST') {
                    const b = await json(request), t = now();
                    const act = path[2];
                    if (act === 'reissue-tracking') {
                        check(admin && !r.anonymized_at && b.verified === true, 'FORBIDDEN', 'Quản trị viên phải xác minh khách qua kênh liên hệ đã lưu.', 403);
                        const settings=await readSettings(db);
                        check(!r.ended_at || t<r.ended_at+Number(settings.tracking_retention_days||7)*86400000,'TRACKING_EXPIRED','Đã hết thời hạn theo dõi.',410);
                        const token=hex(crypto.getRandomValues(new Uint8Array(32)));
                        const hash=await sha(token);
                        const changed=await db.batch([sql(db,'UPDATE rescue_requests SET version=version+1 WHERE id=? AND version=? AND anonymized_at IS NULL',id,r.version),sql(db,'INSERT INTO rescue_tracking_tokens(token_hash,request_id) SELECT ?,? WHERE changes()=1',hash,id),sql(db,'UPDATE rescue_tracking_tokens SET revoked_at=? WHERE request_id=? AND revoked_at IS NULL AND token_hash<>? AND EXISTS(SELECT 1 FROM rescue_tracking_tokens WHERE token_hash=?)',t,id,hash,hash),sql(db,"INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) SELECT ?,'tracking_reissued',?,? WHERE EXISTS(SELECT 1 FROM rescue_tracking_tokens WHERE token_hash=?)",id,actor.id,t,hash)]);
                        check(changed[0].meta.changes,'CONFLICT','Yêu cầu đã thay đổi.',409);
                        return reply({ok:true,link:`/rescue/${id}#${token}`});
                    }
                    if (act === 'void-payment') {
                        check(admin && !r.anonymized_at,'FORBIDDEN','Cần quyền quản trị và hồ sơ chưa ẩn danh.',403);
                        const reason=cleanText(b.reason,500);check(reason,'INVALID_REASON','Nhập lý do điều chỉnh.');
                        const result=await run(db,'UPDATE rescue_payment_records SET voided_at=?,voided_by=?,void_reason=? WHERE id=? AND request_id=? AND voided_at IS NULL AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND anonymized_at IS NULL)',t,actor.id,reason,b.paymentId,id,id);
                        check(result.meta.changes,'PAYMENT_CONFLICT','Khoản ghi nhận không còn hiệu lực.',409);
                        return reply({ok:true});
                    }
                    if (act === 'revoke-tracking') {
                        check(admin, 'FORBIDDEN', 'Cần quyền quản trị.', 403);
                        await db.batch([sql(db,'UPDATE rescue_requests SET version=version+1 WHERE id=?',id),sql(db, 'UPDATE rescue_tracking_tokens SET revoked_at=? WHERE request_id=? AND revoked_at IS NULL', t, id), sql(db, 'INSERT INTO rescue_audit_logs(request_id,action,actor,created_at) VALUES(?,?,?,?)', id, 'tracking_revoked', actor.id, t)]);
                        return reply({ ok: true });
                    }
                    if (act === 'legal-hold') {
                        check(!r.anonymized_at, 'ALREADY_ANONYMIZED', 'Dữ liệu đã được ẩn danh.', 409);
                        check(admin && typeof b.hold === 'boolean', 'FORBIDDEN', 'Cần quyền quản trị.', 403);
                        await db.batch([sql(db, 'UPDATE rescue_requests SET legal_hold=? WHERE id=?', b.hold ? 1 : 0, id), sql(db, 'INSERT INTO rescue_audit_logs(request_id,action,actor,created_at,before_json,after_json) VALUES(?,?,?,?,?,?)', id, 'legal_hold_changed', actor.id, t,JSON.stringify({hold:!!r.legal_hold}),JSON.stringify({hold:b.hold}))]);
                        return reply({ ok: true });
                    }
                    if (act === 'receive') {
                        await setStatus(db, r, 'received', actor.id);
                        return reply({ ok: true });
                    }
                    if (act === 'quotations') {
                        check(!terminal(r.status) && r.status !== 'new', 'INVALID_TRANSITION', 'Cần tiếp nhận yêu cầu.', 409);
                        const total = quoteTotal(b.items), qid = uuid(), note = cleanText(b.note, 1000);
                        const paid = await first(db, 'SELECT COALESCE(SUM(amount),0) AS total FROM rescue_payment_records WHERE request_id=? AND voided_at IS NULL', id);
                        check(total >= paid.total, 'INVALID_QUOTE', 'Báo giá không được thấp hơn số tiền đã ghi nhận.', 409);
                        const results = await db.batch([sql(db, "UPDATE rescue_requests SET status=CASE WHEN departed_at IS NULL THEN 'awaiting_quote' ELSE status END,version=version+1,updated_at=?,actor=? WHERE id=? AND version=?", t, actor.id, id, r.version), sql(db, "UPDATE rescue_quotations SET status='superseded' WHERE request_id=? AND status IN ('pending','accepted') AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND version=? AND updated_at=? AND actor=?)", id, id, r.version + 1, t, actor.id), sql(db, "INSERT INTO rescue_quotations(id,request_id,version,status,items,total,note,created_at) SELECT ?,?,COALESCE((SELECT MAX(version)+1 FROM rescue_quotations WHERE request_id=?),1),'pending',?,?,?,? WHERE EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND version=? AND updated_at=? AND actor=?)", qid, id, id, JSON.stringify(b.items), total, note, t, id, r.version + 1, t, actor.id), sql(db, "UPDATE rescue_assignments SET status='cancelled',ended_at=?,changed_by=?,changed_at=? WHERE request_id=? AND status IN ('pending','accepted') AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND departed_at IS NULL AND version=? AND updated_at=? AND actor=?)", t, actor.id, t, id, id, r.version + 1, t, actor.id)]);
                        check(results[2].meta.changes, 'CONFLICT', 'Dữ liệu đã thay đổi.', 409);
                        return reply({ ok: true, id: qid });
                    }
                    if (act === 'assignments') {
                        const q = await latestQuote(db, id);
                        check(r.status === 'awaiting_assignment' && q?.status === 'accepted', 'QUOTE_NOT_ACCEPTED', 'Cần xác nhận báo giá.', 409);
                        const aid = uuid();
                        try {
                            const results = await db.batch([sql(db, "INSERT INTO rescue_assignments(id,request_id,team_id,status,created_at,changed_by,changed_at) SELECT ?,?,?, 'pending',?,?,? WHERE EXISTS(SELECT 1 FROM rescue_teams t LEFT JOIN rescue_team_shifts s ON s.team_id=t.id WHERE t.id=? AND t.available=1 AND (s.state IS NULL OR s.state='garage' OR (s.state='returning' AND s.recorded_at>=? AND s.accuracy<=100)) AND EXISTS(SELECT 1 FROM rescue_team_members m JOIN rescue_staff_roles rr ON rr.user_id=m.user_id AND (rr.role='staff' OR rr.can_staff=1) WHERE m.team_id=t.id)) AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND version=? AND status='awaiting_assignment')", aid, id, b.teamId, t, actor.id, t, b.teamId, t-120000, id, r.version), sql(db, "UPDATE rescue_requests SET status='assigned',version=version+1,actor=?,updated_at=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM rescue_assignments WHERE id=?)", actor.id, t, id, r.version, aid)]);
                            check(results[0].meta.changes, 'TEAM_NOT_AVAILABLE', 'Đội không khả dụng.', 409);
                        }
                        catch (e) {
                            if (e instanceof RescueError)
                                throw e;
                            throw new RescueError('TEAM_NOT_AVAILABLE', 'Đội không khả dụng hoặc đã được phân công.', 409);
                        }
                        return reply({ ok: true, id: aid });
                    }
                    if (act === 'reassign') {
                        const a = await activeAssignment(db, id);
                        check(a && !terminal(r.status), 'INVALID_TRANSITION', 'Không có nhiệm vụ hoạt động.', 409);
                        const reason = cleanText(b.reason, 500);
                        check(reason, 'INVALID_REASON', 'Nhập lý do.');
                        const changed = await db.batch([sql(db, "UPDATE rescue_requests SET status=CASE WHEN EXISTS(SELECT 1 FROM rescue_quotations WHERE request_id=rescue_requests.id AND status='accepted') THEN 'awaiting_assignment' ELSE 'awaiting_quote' END,eta_minutes=NULL,eta_updated_at=NULL,routing_checked_at=NULL,routing_latitude=NULL,routing_longitude=NULL,version=version+1,actor=?,updated_at=? WHERE id=? AND version=?", actor.id, t, id, r.version), sql(db, "UPDATE rescue_assignments SET status='cancelled',ended_at=?,reason=?,changed_by=?,changed_at=? WHERE id=? AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND version=? AND updated_at=? AND actor=?)", t, reason, actor.id, t, a.id, id, r.version + 1, t, actor.id)]);
                        check(changed[0].meta.changes, 'CONFLICT', 'Dữ liệu đã thay đổi.', 409);
                        return reply({ ok: true });
                    }
                    if (act === 'transitions' && b.status === 'cancelled') {
                        await setStatus(db, r, 'cancelled', actor.id);
                        return reply({ ok: true });
                    }
                    if (act === 'payments') {
                        check(r.status !== 'cancelled', 'INVALID_PAYMENT', 'Không ghi nhận thanh toán cho yêu cầu đã hủy.', 409);
                        const q = await latestQuote(db, id);
                        check(q?.status === 'accepted' && Number.isSafeInteger(b.amount) && b.amount > 0 && ['cash', 'transfer'].includes(b.method) && /^[a-f0-9-]{36}$/i.test(b.key || ''), 'INVALID_PAYMENT', 'Thanh toán không hợp lệ.');
                        const result = await run(db, "INSERT INTO rescue_payment_records(id,request_id,amount,method,actor,created_at) SELECT ?,?,?,?,?,? WHERE ?+(SELECT COALESCE(SUM(amount),0) FROM rescue_payment_records WHERE request_id=? AND voided_at IS NULL)<=? AND EXISTS(SELECT 1 FROM rescue_quotations q JOIN rescue_requests rr ON rr.id=q.request_id WHERE q.id=? AND q.status='accepted' AND rr.status<>'cancelled' AND rr.anonymized_at IS NULL) ON CONFLICT(id) DO NOTHING", b.key, id, b.amount, b.method, actor.id, t, b.amount, id, q.total, q.id);
                        const existing = await first(db, 'SELECT * FROM rescue_payment_records WHERE id=? AND request_id=? AND amount=? AND method=? AND voided_at IS NULL', b.key, id, b.amount, b.method);
                        check(result.meta.changes || existing, 'PAYMENT_CONFLICT', 'Số tiền vượt báo giá hoặc yêu cầu đã thay đổi.', 409);
                        return reply({ ok: true });
                    }
                }
            }
        }
        if (path[0] === 'teams' && manager) {
            if (method === 'GET' && path[1] && path[2] === 'members')
                return reply({ ok: true, items: await all(db, 'SELECT m.user_id,r.role,r.can_staff FROM rescue_team_members m JOIN rescue_staff_roles r ON r.user_id=m.user_id WHERE m.team_id=?', path[1]) });
            if (method === 'GET') {
                const config = await readSettings(db);
                return reply({ ok: true, garage: { latitude: config.garage_latitude === '' ? null : Number(config.garage_latitude), longitude: config.garage_longitude === '' ? null : Number(config.garage_longitude) }, items: await all(db, "SELECT t.*,EXISTS(SELECT 1 FROM rescue_assignments a WHERE a.team_id=t.id AND a.status IN ('pending','accepted','active')) AS busy FROM rescue_teams t ORDER BY name") });
            }
            const b = await json(request);
            if (method === 'POST' && path.length === 1) {
                const config = await readSettings(db);
                const v = (b.latitude == null && b.longitude == null && config.garage_latitude !== '' && config.garage_longitude !== '') ? coordinates(Number(config.garage_latitude), Number(config.garage_longitude)) : coordinates(b.latitude, b.longitude), name = cleanText(b.name, 100);
                check(name, 'INVALID_TEAM', 'Nhập tên đội.');
                const id = uuid();
                await db.batch([sql(db, 'INSERT INTO rescue_teams(id,name,vehicle,phone,latitude,longitude,available) VALUES(?,?,?,?,?,?,?)', id, name, cleanText(b.vehicle, 100), cleanText(b.phone, 24), v.latitude, v.longitude, b.available === false ? 0 : 1), sql(db, 'INSERT INTO rescue_audit_logs(action,actor,created_at) VALUES(?,?,?)', 'team_created', actor.id, now())]);
                return reply({ ok: true, id }, 201);
            }
            if (method === 'DELETE' && path[2] === 'members') {
                const userId = cleanText(b.userId, 100);
                check(!(await first(db, "SELECT 1 FROM rescue_assignments WHERE team_id=? AND status IN ('pending','accepted','active')", path[1])), 'TEAM_BUSY', 'Không thể đổi thành viên đội đang thực hiện nhiệm vụ.', 409);
                await db.batch([sql(db, 'DELETE FROM rescue_team_members WHERE team_id=? AND user_id=?', path[1], userId), sql(db, 'INSERT INTO rescue_audit_logs(action,actor,created_at) VALUES(?,?,?)', 'team_member_removed', actor.id, now())]);
                return reply({ ok: true });
            }
            if (method === 'POST' && path[2] === 'members') {
                const userId = cleanText(b.userId, 100);
                check(await first(db, "SELECT 1 FROM rescue_staff_roles WHERE user_id=? AND (role='staff' OR can_staff=1)", userId), 'INVALID_MEMBER', 'Tài khoản chưa có vai trò nhân viên cứu hộ.');
                check(!(await first(db, "SELECT 1 FROM rescue_assignments WHERE team_id=? AND status IN ('accepted','active')", path[1])), 'TEAM_BUSY', 'Không thể thêm thành viên sau khi nhiệm vụ đã được xác nhận.', 409);
                await db.batch([sql(db, 'INSERT INTO rescue_team_members(team_id,user_id) VALUES(?,?) ON CONFLICT DO NOTHING', path[1], userId), sql(db, 'INSERT INTO rescue_audit_logs(action,actor,created_at) VALUES(?,?,?)', 'team_member_added', actor.id, now())]);
                return reply({ ok: true });
            }
            if (method === 'PATCH' && path[1]) {
                const v = coordinates(b.latitude, b.longitude), name = cleanText(b.name, 100);
                check(name, 'INVALID_TEAM', 'Nhập tên đội.');
                check(b.available !== false || !(await first(db, "SELECT 1 FROM rescue_assignments WHERE team_id=? AND status IN ('pending','accepted','active')", path[1])), 'TEAM_BUSY', 'Cần điều phối lại trước khi tắt đội đang bận.', 409);
                await db.batch([sql(db, 'UPDATE rescue_teams SET name=?,vehicle=?,phone=?,latitude=?,longitude=?,available=? WHERE id=?', name, cleanText(b.vehicle, 100), cleanText(b.phone, 24), v.latitude, v.longitude, b.available === false ? 0 : 1, path[1]), sql(db, 'INSERT INTO rescue_audit_logs(action,actor,created_at) VALUES(?,?,?)', 'team_changed', actor.id, now())]);
                return reply({ ok: true });
            }
        }
        if (path[0] === 'roles' && admin) {
            if (method === 'GET')
                return reply({ ok: true, items: await all(db, 'SELECT * FROM rescue_staff_roles') });
            const b = await json(request);
            if (method === 'DELETE') {
                const id = cleanText(b.userId, 100);
                check(id && id !== actor.id, 'INVALID_ROLE', 'Không thể tự thu hồi quyền.', 409);
                await db.batch([...releaseRevokedMember(db,id,actor.id,now()),sql(db, 'DELETE FROM rescue_push_subscriptions WHERE user_id=?', id), sql(db, 'DELETE FROM rescue_team_members WHERE user_id=?', id), sql(db, 'DELETE FROM rescue_staff_roles WHERE user_id=?', id), sql(db, 'INSERT INTO rescue_audit_logs(action,actor,created_at) VALUES(?,?,?)', 'role_revoked', actor.id, now())]);
                return reply({ ok: true });
            }
            check(['admin', 'dispatcher', 'staff'].includes(b.role) && cleanText(b.userId, 100), 'INVALID_ROLE', 'Vai trò không hợp lệ.');
            check(b.userId !== actor.id || b.role === 'admin', 'INVALID_ROLE', 'Không thể tự bỏ quyền quản trị.', 409);
            check(b.canStaff === undefined || typeof b.canStaff === 'boolean', 'INVALID_ROLE', 'Quyền kiêm nhiệm không hợp lệ.');
            const previous = await first(db, 'SELECT role,can_staff FROM rescue_staff_roles WHERE user_id=?', b.userId);
            const canStaff = b.role === 'staff' || (b.canStaff ?? (previous?.role === b.role && !!previous.can_staff));
            const wasStaff = previous?.role === 'staff' || !!previous?.can_staff;
            await db.batch([...(wasStaff && !canStaff ? [...releaseRevokedMember(db,b.userId,actor.id,now()),sql(db, 'DELETE FROM rescue_team_members WHERE user_id=?', b.userId)] : []), sql(db, 'INSERT INTO rescue_staff_roles(user_id,role,can_staff) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET role=excluded.role,can_staff=excluded.can_staff', b.userId, b.role, canStaff && b.role !== 'staff' ? 1 : 0), sql(db, 'INSERT INTO rescue_audit_logs(action,actor,created_at) VALUES(?,?,?)', 'role_changed', actor.id, now())]);
            return reply({ ok: true });
        }
        if (path[0] === 'my-team' && path[1] === 'standby-location' && method === 'POST') {
            check(actor.canStaff, 'FORBIDDEN', 'Không có quyền đội cứu hộ.', 403);
            const b = await json(request), v = coordinates(b.latitude, b.longitude);
            const [result] = await db.batch([sql(db, "UPDATE rescue_teams SET latitude=?,longitude=? WHERE id=? AND EXISTS(SELECT 1 FROM rescue_team_members WHERE team_id=rescue_teams.id AND user_id=?) AND NOT EXISTS(SELECT 1 FROM rescue_assignments WHERE team_id=rescue_teams.id AND status IN ('pending','accepted','active'))", v.latitude, v.longitude, b.teamId, actor.id), sql(db, "INSERT INTO rescue_audit_logs(action,actor,created_at) SELECT 'standby_location_changed',?,? WHERE changes()>0", actor.id, now())]);
            check(result.meta.changes, 'TEAM_BUSY', 'Không có quyền hoặc đội đang bận.', 409);
            return reply({ ok: true });
        }
        if (path[0] === 'my-team' && path[1] === 'shift' && method === 'POST') {
            check(actor.canStaff,'FORBIDDEN','Không có quyền đội cứu hộ.',403);
            const b=await json(request),t=now();
            check(['garage','returning','off_duty'].includes(b.state),'INVALID_SHIFT','Trạng thái ca không hợp lệ.');
            const team=await first(db,"SELECT t.id FROM rescue_teams t JOIN rescue_team_members m ON m.team_id=t.id WHERE t.id=? AND m.user_id=?",b.teamId,actor.id);
            check(team,'FORBIDDEN','Bạn không thuộc đội này.',403);
            const busy=await first(db,"SELECT 1 FROM rescue_assignments WHERE team_id=? AND status IN ('pending','accepted','active')",b.teamId);
            check(!busy,'TEAM_BUSY','Đội đang thực hiện nhiệm vụ.',409);
            if(b.state==='returning'){
                const recent=await first(db,"SELECT 1 FROM rescue_assignments WHERE team_id=? AND status='completed' AND ended_at>?",b.teamId,t-12*3600000);
                check(recent,'INVALID_SHIFT','Chỉ đội vừa hoàn thành nhiệm vụ mới có thể đang về.',409);
            }
            const v=b.state==='returning'?coordinates(b.latitude,b.longitude):null;
            const accuracy=b.state==='returning'?Number(b.accuracy):null,recordedAt=b.state==='returning'?Number(b.recordedAt):null;
            if(v)check(Number.isFinite(accuracy)&&accuracy>=0&&accuracy<=100&&Number.isSafeInteger(recordedAt)&&recordedAt>=t-120000&&recordedAt<=t+10000,'INVALID_GPS','Vị trí GPS không đủ mới hoặc chính xác.');
            await run(db,"INSERT INTO rescue_team_shifts(team_id,user_id,state,latitude,longitude,accuracy,recorded_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(team_id) DO UPDATE SET user_id=excluded.user_id,state=excluded.state,latitude=excluded.latitude,longitude=excluded.longitude,accuracy=excluded.accuracy,recorded_at=excluded.recorded_at,updated_at=excluded.updated_at",b.teamId,actor.id,b.state,v?.latitude??null,v?.longitude??null,accuracy,recordedAt,t);
            return reply({ok:true});
        }
        if (path[0] === 'my-team' && path[1] === 'location' && method === 'POST') {
            check(actor.canStaff,'FORBIDDEN','Không có quyền đội cứu hộ.',403);
            const b=await json(request),v=coordinates(b.latitude,b.longitude),t=now(),accuracy=Number(b.accuracy),recordedAt=Number(b.recordedAt);
            check(Number.isFinite(accuracy)&&accuracy>=0&&accuracy<=100&&Number.isSafeInteger(recordedAt)&&recordedAt>=t-120000&&recordedAt<=t+10000,'INVALID_GPS','Vị trí GPS không đủ mới hoặc chính xác.');
            const updated=await run(db,"UPDATE rescue_team_shifts SET latitude=?,longitude=?,accuracy=?,recorded_at=?,updated_at=? WHERE team_id=? AND user_id=? AND state IN ('garage','returning') AND (recorded_at IS NULL OR recorded_at<?)",v.latitude,v.longitude,accuracy,recordedAt,t,b.teamId,actor.id,recordedAt);
            check(updated.meta.changes,'SHIFT_INACTIVE','Ca làm đã đổi hoặc GPS cũ.',409);
            return reply({ok:true});
        }
        if (path[0] === 'my-team' && method === 'GET') {
            check(actor.canStaff, 'FORBIDDEN', 'Không có quyền đội cứu hộ.', 403);
            return reply({ ok: true, items: await all(db, 'SELECT t.id,t.name,t.latitude,t.longitude,s.state AS shift_state,s.recorded_at AS shift_recorded_at,(s.user_id=?) AS can_publish FROM rescue_teams t JOIN rescue_team_members m ON m.team_id=t.id LEFT JOIN rescue_team_shifts s ON s.team_id=t.id WHERE m.user_id=?', actor.id,actor.id) });
        }
        if (path[0] === 'my-tasks') {
            check(actor.canStaff, 'FORBIDDEN', 'Chỉ nhân viên cứu hộ được truy cập nhiệm vụ.', 403);
            if (method === 'GET' && path.length === 1) {
                const history=url.searchParams.get('history')==='1';const page=Math.max(1,Math.min(10000,Math.floor(Number(url.searchParams.get('page'))||1))),pageSize=30;
                const where=history?"a.accepted_by=? AND a.status='completed'":"EXISTS(SELECT 1 FROM rescue_team_members m WHERE m.team_id=a.team_id AND m.user_id=?) AND a.status IN ('pending','accepted','active')";
                const [items,count]=await Promise.all([all(db,`SELECT a.id AS assignment_id,a.status AS assignment_status,r.* FROM rescue_assignments a JOIN rescue_requests r ON r.id=a.request_id WHERE ${where} ORDER BY a.created_at DESC,a.id DESC LIMIT ? OFFSET ?`,actor.id,pageSize,(page-1)*pageSize),first(db,`SELECT COUNT(*) AS total FROM rescue_assignments a WHERE ${where}`,actor.id)]);
                return reply({ok:true,items,total:count.total,page,pageSize});
            }
            const a = await first(db, "SELECT a.* FROM rescue_assignments a WHERE a.id=? AND ((a.status='completed' AND a.accepted_by=?) OR (a.status IN ('pending','accepted','active') AND EXISTS(SELECT 1 FROM rescue_team_members m WHERE m.team_id=a.team_id AND m.user_id=?)))", path[1], actor.id,actor.id);
            if (!a)
                throw fail();
            const r = await getRequest(db, a.request_id);
            if (method === 'GET' && path[2] === 'attachments' && path[3])
                return await getAttachment(db, env.RESCUE_MEDIA, path[3], r.id);
            if (method === 'GET')
                return reply({ ok: true, ...await details(db, r) });
            check(['pending', 'accepted', 'active'].includes(a.status) && !terminal(r.status), 'ASSIGNMENT_INACTIVE', 'Nhiệm vụ không còn hiệu lực.', 409);
            if (path[2] === 'attachments' && method === 'POST') {
                check(a.status === 'active' && a.accepted_by === actor.id, 'FORBIDDEN', 'Chỉ nhân viên phụ trách được gửi ảnh.', 403);
                const id = await uploadAttachment(db, env.RESCUE_MEDIA, request, r.id, 'staff', actor.id, a.id);
                return reply({ ok: true, id }, 201);
            }
            const b = await json(request), t = now(), act = path[2];
            if (act === 'accept' || act === 'decline') {
                check(a.status === 'pending' && r.status === 'assigned', 'INVALID_TRANSITION', 'Nhiệm vụ đã thay đổi.', 409);
                const accept = act === 'accept';
                const reason = accept ? '' : cleanText(b.reason, 500);
                check(accept || reason, 'INVALID_REASON', 'Nhập lý do từ chối.');
                const results = await db.batch([sql(db, "UPDATE rescue_assignments SET status=?,reason=?,ended_at=?,accepted_by=?,changed_by=?,changed_at=? WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND version=?)", accept ? 'accepted' : 'declined', reason, accept ? null : t, accept ? actor.id : null, actor.id, t, a.id, r.id, r.version), sql(db, 'UPDATE rescue_requests SET status=?,version=version+1,updated_at=?,actor=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM rescue_assignments WHERE id=? AND status=?)', accept ? 'ready' : 'awaiting_assignment', t, actor.id, r.id, r.version, a.id, accept ? 'accepted' : 'declined')]);
                check(results[0].meta.changes, 'CONFLICT', 'Nhiệm vụ đã thay đổi.', 409);
                return reply({ ok: true });
            }
            if (act === 'depart') {
                check(a.status === 'accepted' && r.status === 'ready', 'INVALID_TRANSITION', 'Cần xác nhận nhận nhiệm vụ trước khi xuất phát.', 409);
                check(a.accepted_by === actor.id, 'FORBIDDEN', 'Chỉ nhân viên đã nhận nhiệm vụ được xuất phát.', 403);
                const q = await latestQuote(db, r.id);
                transition(r.status, 'en_route', { quoteAccepted: q?.status === 'accepted', assignmentAccepted: a.status === 'accepted' });
                const eta = Number(b.eta);
                check(Number.isInteger(eta) && eta >= 1 && eta <= 1440, 'INVALID_ETA', 'Nhập ETA hợp lệ.');
                const results = await db.batch([sql(db, "UPDATE rescue_requests SET status='en_route',departed_at=COALESCE(departed_at,?),eta_minutes=?,eta_source='manual',eta_updated_at=?,routing_checked_at=NULL,version=version+1,actor=?,updated_at=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM rescue_assignments WHERE id=? AND status='accepted') AND EXISTS(SELECT 1 FROM rescue_quotations WHERE request_id=? AND status='accepted')", t, eta, t, actor.id, t, r.id, r.version, a.id, r.id), sql(db, "UPDATE rescue_assignments SET status='active',changed_by=?,changed_at=? WHERE id=? AND status='accepted' AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND version=? AND updated_at=? AND actor=?)", actor.id, t, a.id, r.id, r.version + 1, t, actor.id)]);
                check(results[0].meta.changes, 'CONFLICT', 'Nhiệm vụ đã thay đổi.', 409);
                return reply({ ok: true });
            }
            if (act === 'gps-sharing') {
                check(a.status==='active' && a.accepted_by===actor.id && typeof b.paused==='boolean','FORBIDDEN','Không có quyền chia sẻ GPS.',403);
                const result=await run(db,"UPDATE rescue_assignments SET gps_paused_at=?,gps_resumed_at=CASE WHEN ?=0 THEN ? ELSE gps_resumed_at END WHERE id=? AND status='active' AND accepted_by=? AND (gps_paused_at IS NULL)<>?",b.paused?t:null,b.paused?1:0,t,a.id,actor.id,b.paused?0:1);
                if(!result.meta.changes){const current=await first(db,"SELECT gps_paused_at FROM rescue_assignments WHERE id=? AND status='active' AND accepted_by=?",a.id,actor.id);check(current&&!!current.gps_paused_at===b.paused,'ASSIGNMENT_INACTIVE','Nhiệm vụ đã thay đổi.',409);}
                return reply({ok:true});
            }
            if (act === 'location') {
                check(a.accepted_by === actor.id, 'FORBIDDEN', 'Chỉ nhân viên phụ trách được gửi GPS.', 403);
                check(a.status === 'active' && !a.gps_paused_at && ['en_route', 'arrived', 'in_service'].includes(r.status), 'GPS_NOT_ALLOWED', 'Chưa được phép chia sẻ GPS.', 403);
                const v = coordinates(b.latitude, b.longitude), ts = Number(b.recordedAt);
                check(Number.isSafeInteger(ts) && ts >= t - 120000 && ts <= t + 10000, 'INVALID_GPS', 'Thời điểm GPS không hợp lệ.');
                const accuracy = typeof b.accuracy === 'number' && Number.isFinite(b.accuracy) && b.accuracy >= 0 ? b.accuracy : null;
                await db.batch([sql(db, "INSERT INTO rescue_live_locations(assignment_id,latitude,longitude,accuracy,recorded_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM rescue_assignments WHERE id=? AND status='active' AND gps_paused_at IS NULL) ON CONFLICT(assignment_id) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,accuracy=excluded.accuracy,recorded_at=excluded.recorded_at WHERE excluded.recorded_at>rescue_live_locations.recorded_at", a.id, v.latitude, v.longitude, accuracy, ts, a.id), sql(db, "INSERT INTO rescue_location_history(assignment_id,latitude,longitude,recorded_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM rescue_assignments WHERE id=? AND status='active' AND gps_paused_at IS NULL) AND EXISTS(SELECT 1 FROM rescue_live_locations WHERE assignment_id=? AND recorded_at=?) AND NOT EXISTS(SELECT 1 FROM rescue_location_history WHERE assignment_id=? AND recorded_at>=?)", a.id, v.latitude, v.longitude, ts, a.id, a.id, ts, a.id, ts - 60000)]);
                const latest = await first(db, 'SELECT recorded_at FROM rescue_live_locations WHERE assignment_id=?', a.id);
                if (latest?.recorded_at === ts) await refreshRouting(env, r, a, v);
                return reply({ ok: true });
            }
            if (act === 'eta') {
                check(a.status === 'active' && a.accepted_by === actor.id, 'FORBIDDEN', 'Không có quyền cập nhật ETA.', 403);
                const eta = Number(b.eta);
                check(Number.isInteger(eta) && eta >= 1 && eta <= 1440, 'INVALID_ETA', 'Nhập ETA hợp lệ.');
                const result = await run(db, "UPDATE rescue_requests SET eta_minutes=?,eta_source='manual',eta_updated_at=?,updated_at=?,version=version+1,actor=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM rescue_assignments WHERE id=? AND status='active' AND accepted_by=?)", eta, t, t, actor.id, r.id, r.version, a.id, actor.id);
                check(result.meta.changes, 'CONFLICT', 'Nhiệm vụ đã thay đổi.', 409);
                return reply({ ok: true });
            }
            if (act === 'payment') {
                check(a.status === 'active' && a.accepted_by === actor.id && r.status === 'in_service', 'FORBIDDEN', 'Không có quyền ghi nhận thanh toán.', 403);
                const q = await latestQuote(db, r.id);
                check(q?.status === 'accepted' && Number.isSafeInteger(b.amount) && b.amount > 0 && ['cash', 'transfer'].includes(b.method) && /^[a-f0-9-]{36}$/i.test(b.key || ''), 'INVALID_PAYMENT', 'Thanh toán không hợp lệ.');
                const result = await run(db, "INSERT INTO rescue_payment_records(id,request_id,amount,method,actor,created_at) SELECT ?,?,?,?,?,? WHERE ?+(SELECT COALESCE(SUM(amount),0) FROM rescue_payment_records WHERE request_id=? AND voided_at IS NULL)<=? AND EXISTS(SELECT 1 FROM rescue_quotations WHERE id=? AND status='accepted') AND EXISTS(SELECT 1 FROM rescue_assignments WHERE id=? AND status='active' AND accepted_by=?) ON CONFLICT(id) DO NOTHING", b.key, r.id, b.amount, b.method, actor.id, t, b.amount, r.id, q.total, q.id, a.id, actor.id);
                const existing = await first(db, 'SELECT 1 FROM rescue_payment_records WHERE id=? AND request_id=? AND amount=? AND method=? AND voided_at IS NULL', b.key, r.id, b.amount, b.method);
                check(result.meta.changes || existing, 'PAYMENT_CONFLICT', 'Số tiền vượt báo giá hoặc nhiệm vụ đã thay đổi.', 409);
                return reply({ ok: true });
            }
            if (act === 'arrive' || act === 'start' || act === 'complete') {
                check(a.accepted_by === actor.id, 'FORBIDDEN', 'Chỉ nhân viên phụ trách được cập nhật nhiệm vụ.', 403);
                check(a.status === 'active', 'ASSIGNMENT_INACTIVE', 'Nhiệm vụ chưa hoạt động.', 409);
                const to = act === 'arrive' ? 'arrived' : act === 'start' ? 'in_service' : 'completed', result = act === 'complete' ? cleanText(b.result, 2000) : null;
                const q = await latestQuote(db, r.id);
                await setStatus(db, r, to, actor.id, { quoteAccepted: q?.status === 'accepted', result }, result);
                return reply({ ok: true });
            }
        }
        if (path[0] === 'overview' && manager && method === 'GET') {
            const date = new Date(now() + 7 * 3600000).toISOString().slice(0, 10);
            const today = Date.parse(date + 'T00:00:00+07:00');
            const [counts, teams, metrics] = await Promise.all([all(db, 'SELECT status,COUNT(*) AS total FROM rescue_requests GROUP BY status'), first(db, "SELECT COUNT(*) AS total FROM rescue_teams t WHERE available=1 AND EXISTS(SELECT 1 FROM rescue_team_members m JOIN rescue_staff_roles rr ON rr.user_id=m.user_id AND (rr.role='staff' OR rr.can_staff=1) WHERE m.team_id=t.id) AND NOT EXISTS(SELECT 1 FROM rescue_assignments a WHERE a.team_id=t.id AND a.status IN ('pending','accepted','active'))"), first(db, "SELECT COALESCE(SUM(status='completed' AND ended_at>=? AND ended_at<?),0) AS completed_today,AVG(CASE WHEN received_at>=? AND received_at<? THEN received_at-created_at END)/60000 AS response_minutes FROM rescue_requests", today, today + 86400000, today, today + 86400000)]);
            return reply({ ok: true, counts, available: teams?.total || 0, completedToday: metrics?.completed_today || 0, responseMinutes: metrics?.response_minutes ?? null });
        }
        if (path[0] === 'reports' && manager && method === 'GET') {
            if (path[1] === 'export')
                return await exportReport(db, url);
            return reply({ ok: true, ...await report(db, url) });
        }
        if (path[0] === 'audit-logs' && admin && method === 'GET') {
            const page=Math.max(1,Math.min(1000,Math.floor(Number(url.searchParams.get('page'))||1))),query=(url.searchParams.get('q')||'').slice(0,100);
            const where="(?='' OR action LIKE ? OR actor LIKE ? OR request_id LIKE ?)";
            const args=[query,`%${query}%`,`%${query}%`,`%${query}%`];
            const [items,total]=await Promise.all([all(db,`SELECT * FROM rescue_audit_logs WHERE ${where} ORDER BY id DESC LIMIT 100 OFFSET ?`,...args,(page-1)*100),first(db,`SELECT COUNT(*) AS total FROM rescue_audit_logs WHERE ${where}`,...args)]);
            return reply({ok:true,items,total:total.total,page,pageSize:100});
        }
        throw fail();
    }
    catch (e) {
        if (e instanceof RescueError)
            return reply({ ok: false, code: e.code, message: e.message }, e.status);
        console.error('[rescue] operation failed');
        return reply({ ok: false, code: 'UNAVAILABLE', message: 'Không thể thực hiện thao tác. Vui lòng thử lại hoặc gọi hotline.' }, 503);
    }
}
