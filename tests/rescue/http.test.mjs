import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { handleRescue } from '../../src/lib/rescue/http.mjs';
import { scheduledRescue } from '../../src/lib/rescue/maintenance.mjs';
import { csvCell } from '../../src/lib/rescue/operations.mjs';
import { sanitizeJpeg } from '../../src/lib/rescue/storage.mjs';
import { encryptPush, b64url } from '../../src/lib/rescue/push.mjs';
function fixture() { const sqlite = new DatabaseSync(':memory:'); for (const f of readdirSync(new URL('../../migrations/', import.meta.url)).sort())
    if (f.endsWith('.sql'))
        sqlite.exec(readFileSync(new URL('../../migrations/' + f, import.meta.url), 'utf8')); const wrap = (q, args = []) => ({ bind: (...a) => wrap(q, a), first: async () => sqlite.prepare(q).get(...args) || null, all: async () => ({ results: sqlite.prepare(q).all(...args), success: true }), run: async () => { const r = sqlite.prepare(q).run(...args); return { success: true, meta: { changes: Number(r.changes) } }; }, execute: () => { const r = sqlite.prepare(q).run(...args); return { success: true, meta: { changes: Number(r.changes) } }; } }); const db = { prepare: q => wrap(q), batch: async (statements) => { sqlite.exec('BEGIN'); try {
        const results = statements.map(x => x.execute());
        sqlite.exec('COMMIT');
        return results;
    }
    catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
    } } }; const env = { DB: db, RESCUE_ENABLED: 'true', RESCUE_SECRET: 'test-secret-only-for-tests-0123456789', RESCUE_BOOTSTRAP_ADMIN_ID: 'admin' }; const admin = { id: 'admin', role: 50 }, dispatcher = { id: 'dispatch', role: 40 }, staff = { id: 'staff', role: 10 }, other = { id: 'other', role: 10 }; let cookie = ''; async function call(path, { method = 'GET', body, user, customer = true, headers = {}, useCookie = true } = {}) { const full = 'https://rescue.example/api/' + (customer ? 'rescue/' : 'staff/rescue/') + path; const url = new URL(full); const request = new Request(url, { method, headers: { origin: url.origin, 'x-vq-rescue': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(useCookie && cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const resp = await handleRescue({ request, url, locals: { user }, params: { path: path.split('?')[0] } }, env, !customer); const newCookie = resp.headers.get('set-cookie'); if (newCookie) {
    const pair = newCookie.split(';')[0];
    cookie = [...cookie.split('; ').filter(x => x && x.split('=')[0] !== pair.split('=')[0]), pair].join('; ');
} return { status: resp.status, data: resp.headers.get('content-type')?.includes('json') ? await resp.json() : await resp.text() }; } const publicPost = (p, b) => call(p, { method: 'POST', body: b }); const management = (p, b, user = admin, method = b === undefined ? 'GET' : 'POST') => call(p, { method, body: b, user, customer: false }); return { sqlite, db, env, call, publicPost, management, admin, dispatcher, staff, other }; }
const requestData = () => ({ key: crypto.randomUUID(), phone: '0912345678', latitude: 21.03, longitude: 105.8, incident: 'battery', address: 'Địa điểm test' });
async function ok(p, status = 200) { const r = await p; assert.equal(r.status, status, JSON.stringify(r.data)); assert.equal(r.data.ok, true); return r.data; }
async function prepare(f) { const { management: m, publicPost: p, staff } = f; await ok(m('me')); await ok(m('roles', { userId: 'staff', role: 'staff' })); await ok(m('roles', { userId: 'dispatch', role: 'dispatcher' })); await ok(m('roles', { userId: 'other', role: 'staff' })); const team = await ok(m('teams', { name: 'Đội A', latitude: 21, longitude: 105.8, phone: '0912345679' }), 201); await ok(m(`teams/${team.id}/members`, { userId: 'staff' })); const r = await ok(p('requests', requestData()), 201); await ok(m(`requests/${r.id}/receive`, {})); const q = await ok(m(`requests/${r.id}/quotations`, { items: [{ description: 'Công cứu hộ', amount: 200000 }] })); await ok(p(`tracking/${r.id}/quote-decision`, { quoteId: q.id, decision: 'accepted' })); return { team, r, q }; }
test('full customer → quotation → assignment → GPS → payment → completion with persistent SQLite', async () => { const f = fixture(); try {
    const { team, r } = await prepare(f), m = f.management, p = f.publicPost;
    const a = await ok(m(`requests/${r.id}/assignments`, { teamId: team.id }));
    assert.equal((await m(`my-tasks/${a.id}/depart`, { eta: 15 }, f.staff)).status, 409);
    await ok(m(`my-tasks/${a.id}/accept`, {}, f.staff));
    await ok(m(`my-tasks/${a.id}/depart`, { eta: 15 }, f.staff));
    assert.equal((await p(`tracking/${r.id}/cancel`, {})).status, 409);
    const recordedAt = Date.now();
    await ok(m(`my-tasks/${a.id}/location`, { latitude: 21.01, longitude: 105.79, accuracy: 10, recordedAt }, f.staff));
    await ok(m(`my-tasks/${a.id}/location`, { latitude: 20.99, longitude: 105.7, recordedAt: recordedAt - 1000 }, f.staff));
    const tracked = await ok(f.call(`tracking/${r.id}`));
    assert.equal(tracked.gps.latitude, 21.01);
    assert.equal(tracked.request.status, 'en_route');
    assert.equal((await m(`my-tasks/${a.id}/location`, { latitude: 21, longitude: 105, recordedAt }, f.other)).status, 404);
    await ok(m(`my-tasks/${a.id}/arrive`, {}, f.staff));
    await ok(m(`my-tasks/${a.id}/start`, {}, f.staff));
    assert.equal((await m(`my-tasks/${a.id}/complete`, { result: '' }, f.staff)).status, 409);
    const payment = { amount: 200000, method: 'cash', key: crypto.randomUUID() };
    await ok(m(`my-tasks/${a.id}/payment`, payment, f.staff));
    await ok(m(`my-tasks/${a.id}/payment`, payment, f.staff));
    await ok(m(`my-tasks/${a.id}/complete`, { result: 'Đã hỗ trợ khởi động' }, f.staff));
    const complete = await ok(f.call(`tracking/${r.id}`));
    assert.equal(complete.request.status, 'completed');
    assert.equal(complete.payment, 200000);
    assert.equal(complete.gps, null);
    const overview = await ok(m('overview'));
    assert.equal(overview.available, 1);
    const report = await ok(m('reports'));
    assert.equal(report.revenue, 200000);
    assert.equal(report.summary.completed, 1);
    assert.ok((await m('reports/export')).data.includes('200000'));
}
finally {
    f.sqlite.close();
} });
test('idempotency, authorization and secure duplicate lookup', async () => { const f = fixture(); try {
    const data = requestData();
    const r = await ok(f.publicPost('requests', data), 201);
    const again = await ok(f.publicPost('requests', data));
    assert.equal(again.id, r.id);
    assert.equal((await f.publicPost('requests', { ...data, phone: '0911111111' })).status, 409);
    assert.equal((await f.call(`tracking/${r.id}`, { useCookie: false })).status, 404);
    assert.equal((await f.call('requests/check-duplicate', { method: 'POST', body: { phone: data.phone }, useCookie: false })).data.duplicate, false);
    assert.equal((await f.publicPost('requests/check-duplicate', { phone: data.phone })).data.duplicate, true);
    assert.equal((await f.management('requests', undefined, { id: 'anonymous', role: 50 })).status, 403);
    assert.equal((await f.call('requests', { method: 'POST', body: requestData(), headers: { origin: 'https://evil.example' } })).status, 403);
}
finally {
    f.sqlite.close();
} });
test('one active assignment per team; location revision invalidates quote; reassignment revokes GPS', async () => { const f = fixture(); try {
    const { team, r, q } = await prepare(f), m = f.management, p = f.publicPost;
    const a = await ok(m(`requests/${r.id}/assignments`, { teamId: team.id }));
    const r2 = await ok(p('requests', requestData()), 201);
    await ok(m(`requests/${r2.id}/receive`, {}));
    const q2 = await ok(m(`requests/${r2.id}/quotations`, { items: [{ description: 'Phí xe', amount: 100000 }] }));
    await ok(p(`tracking/${r2.id}/quote-decision`, { quoteId: q2.id, decision: 'accepted' }));
    assert.equal((await m(`requests/${r2.id}/assignments`, { teamId: team.id })).status, 409);
    await ok(f.call(`tracking/${r.id}/location`, { method: 'PATCH', body: { latitude: 21.05, longitude: 105.85, address: 'Vị trí mới' } }));
    assert.equal((await p(`tracking/${r.id}/quote-decision`, { quoteId: q.id, decision: 'accepted' })).status, 409);
    assert.equal((await m(`my-tasks/${a.id}`, undefined, f.staff)).status, 404);
    assert.equal((await ok(f.call(`tracking/${r.id}`))).request.status, 'awaiting_quote');
    const a2 = await ok(m(`requests/${r2.id}/assignments`, { teamId: team.id }));
    await ok(m(`my-tasks/${a2.id}/accept`, {}, f.staff));
    await ok(m(`my-tasks/${a2.id}/depart`, { eta: 10 }, f.staff));
    await ok(m(`requests/${r2.id}/reassign`, { reason: 'Xe hỏng' }));
    assert.equal((await m(`my-tasks/${a2.id}/location`, { latitude: 21, longitude: 105.8, recordedAt: Date.now() }, f.staff)).status, 404);
    assert.equal((await p(`tracking/${r2.id}/cancel`, {})).status, 409);
}
finally {
    f.sqlite.close();
} });
test('scheduled reminder deduplicates and terminal token is revoked after retention', async () => { const f = fixture(); try {
    const r = await ok(f.publicPost('requests', requestData()), 201);
    await f.db.prepare('UPDATE rescue_requests SET created_at=? WHERE id=?').bind(Date.now() - 240000, r.id).run();
    await scheduledRescue(f.env);
    await scheduledRescue(f.env);
    const n = await f.db.prepare("SELECT COUNT(*) AS total FROM rescue_notifications WHERE kind='request_overdue'").first();
    assert.equal(n.total, 1);
    await ok(f.publicPost(`tracking/${r.id}/cancel`, {}));
    await f.db.prepare('UPDATE rescue_requests SET ended_at=? WHERE id=?').bind(Date.now() - 8 * 86400000, r.id).run();
    await scheduledRescue(f.env);
    assert.equal((await f.call(`tracking/${r.id}`)).status, 404);
}
finally {
    f.sqlite.close();
} });
test('CSV formula values are escaped; invalid JPEG rejected; push ciphertext includes RFC8188 header', async () => { assert.equal(csvCell('=1+1'), '"\'=1+1"'); assert.throws(() => sanitizeJpeg(new Uint8Array([1, 2, 3]))); const receiver = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']); const key = b64url(await crypto.subtle.exportKey('raw', receiver.publicKey)), auth = b64url(crypto.getRandomValues(new Uint8Array(16))); const encrypted = await encryptPush(key, auth, 'hello'); assert.equal(encrypted[20], 65); assert.equal(new DataView(encrypted.buffer).getUint32(16), 4096); assert.equal(encrypted.length, 16 + 4 + 1 + 65 + 6 + 16); });

test('adaptive Turnstile permits low-risk requests and challenges repeated submissions without a provider call', async () => {
    const f=fixture();try{
        f.env.RESCUE_TURNSTILE_SECRET='test-secret';f.env.RESCUE_TURNSTILE_SITE_KEY='test-site';
        const one=await f.publicPost('requests',requestData());assert.equal(one.status,201);
        const two=await f.publicPost('requests',requestData());assert.equal(two.status,201);
        const third=await f.publicPost('requests',requestData());assert.equal(third.status,403);assert.equal(third.data.code,'CHALLENGE');
        assert.equal(f.sqlite.prepare('SELECT count(*) n FROM rescue_requests').get().n,2);
    }finally{f.sqlite.close();}
});
test('location updates emit one correctly attributed audit event and notification',async()=>{
    const f=fixture();try{const r=await ok(f.publicPost('requests',requestData()),201);await ok(f.call(`tracking/${r.id}/location`,{method:'PATCH',body:{latitude:21.05,longitude:105.81,address:'Vị trí mới'}}));
        const audit=f.sqlite.prepare("SELECT actor FROM rescue_audit_logs WHERE request_id=? AND action='location_changed'").all(r.id);assert.equal(audit.length,1);assert.equal(audit[0].actor,'customer');
        assert.equal(f.sqlite.prepare("SELECT count(*) n FROM rescue_notifications WHERE request_id=? AND kind='location_changed'").get(r.id).n,1);
    }finally{f.sqlite.close();}
});
test('assignment audit identifies dispatcher and accepting staff, not previous customer actor',async()=>{
    const f=fixture();try{const {team,r}=await prepare(f);const a=await ok(f.management(`requests/${r.id}/assignments`,{teamId:team.id},f.dispatcher));await ok(f.management(`my-tasks/${a.id}/accept`,{},f.staff));
        assert.equal(f.sqlite.prepare("SELECT actor FROM rescue_audit_logs WHERE request_id=? AND action='assignment_created'").get(r.id).actor,'dispatch');
        assert.equal(f.sqlite.prepare("SELECT actor FROM rescue_audit_logs WHERE request_id=? AND action='assignment_accepted'").get(r.id).actor,'staff');
    }finally{f.sqlite.close();}
});
test('management filters distinguish active, history and paginated totals',async()=>{
    const f=fixture();try{const {r}=await prepare(f);const m=f.management;const other=await ok(f.publicPost('requests',{...requestData(),phone:'0981234567'}),201);await ok(f.publicPost(`tracking/${other.id}/cancel`,{}));
        const active=await ok(m('requests?status=active'));assert.equal(active.total,1);assert.equal(active.items[0].id,r.id);
        const history=await ok(m('requests?status=history'));assert.equal(history.total,1);assert.equal(history.items[0].id,other.id);assert.equal(history.pageSize,50);
    }finally{f.sqlite.close();}
});
test('empty garage settings remain unconfigured rather than becoming coordinates 0,0',async()=>{
    const f=fixture();try{await ok(f.management('me'));await ok(f.management('settings',{garage_latitude:null,garage_longitude:null},f.admin,'PATCH'));const teams=await ok(f.management('teams'));assert.equal(teams.garage.latitude,null);assert.equal(teams.garage.longitude,null);}finally{f.sqlite.close();}
});
test('revoking active staff releases team and blocks old GPS without resetting departure history',async()=>{
    const f=fixture();try{const {team,r}=await prepare(f);const m=f.management;const a=await ok(m(`requests/${r.id}/assignments`,{teamId:team.id}));await ok(m(`my-tasks/${a.id}/accept`,{},f.staff));await ok(m(`my-tasks/${a.id}/depart`,{eta:12},f.staff));
        await ok(m('roles',{userId:'staff'},f.admin,'DELETE'));
        const d=await ok(f.call(`tracking/${r.id}`));assert.equal(d.request.status,'awaiting_assignment');assert.ok(d.request.departed_at);assert.equal(d.assignment,null);assert.equal((await m(`my-tasks/${a.id}/location`,{latitude:21,longitude:105,recordedAt:Date.now()},f.staff)).status,403);
    }finally{f.sqlite.close();}
});
test('stale GPS reminder is deduplicated until a fresh location arrives',async()=>{
    const f=fixture();try{const {team,r}=await prepare(f);const m=f.management;const a=await ok(m(`requests/${r.id}/assignments`,{teamId:team.id}));await ok(m(`my-tasks/${a.id}/accept`,{},f.staff));await ok(m(`my-tasks/${a.id}/depart`,{eta:12},f.staff));
        f.sqlite.prepare('UPDATE rescue_assignments SET changed_at=? WHERE id=?').run(Date.now()-120000,a.id);await scheduledRescue(f.env);await scheduledRescue(f.env);
        assert.equal(f.sqlite.prepare("SELECT count(*) n FROM rescue_notifications WHERE request_id=? AND kind='gps_stale'").get(r.id).n,1);
    }finally{f.sqlite.close();}
});

test('v0.3 tracking recovery requires a verified admin and invalidates the previous link',async()=>{
 const f=fixture();try{
  const {r}=await prepare(f),m=f.management,p=f.publicPost;
  assert.equal((await m(`requests/${r.id}/reissue-tracking`,{verified:true},f.dispatcher)).status,403);
  assert.equal((await m(`requests/${r.id}/reissue-tracking`,{verified:false})).status,403);
  const replacement=await ok(m(`requests/${r.id}/reissue-tracking`,{verified:true}));
  assert.notEqual(replacement.link,r.link);
  assert.equal((await f.call(`tracking/${r.id}`)).status,404);
  assert.equal((await p(`tracking/${r.id}/session`,{token:r.link.split('#')[1]})).status,404);
  await ok(p(`tracking/${r.id}/session`,{token:replacement.link.split('#')[1]}));
  assert.equal((await ok(f.call(`tracking/${r.id}`))).request.id,r.id);
  await ok(m(`requests/${r.id}/revoke-tracking`,{}));
  assert.equal((await f.call(`tracking/${r.id}`)).status,404);
 }finally{f.sqlite.close();}
});
test('v0.3 void payment preserves the receipt, removes revenue and blocks unauthorized correction',async()=>{
 const f=fixture();try{
  const {team,r}=await prepare(f),m=f.management;
  const a=await ok(m(`requests/${r.id}/assignments`,{teamId:team.id}));await ok(m(`my-tasks/${a.id}/accept`,{},f.staff));await ok(m(`my-tasks/${a.id}/depart`,{eta:10},f.staff));
  const payment={amount:50000,method:'cash',key:crypto.randomUUID()};await ok(m(`requests/${r.id}/payments`,payment));
  assert.equal((await ok(m(`reports?team=${team.id}`))).revenue,50000);
  assert.equal((await ok(m('reports'))).teams[0].revenue,50000);
  assert.equal((await m(`requests/${r.id}/void-payment`,{paymentId:payment.key,reason:'Nhập nhầm'},f.dispatcher)).status,403);
  await ok(m(`requests/${r.id}/void-payment`,{paymentId:payment.key,reason:'Nhập nhầm'}));
  const list=await ok(m(`requests/${r.id}/payments`));assert.equal(list.items.length,1);assert.ok(list.items[0].voided_at);assert.equal(list.items[0].void_reason,'Nhập nhầm');
  assert.equal((await ok(m('reports'))).revenue,0);assert.equal((await ok(f.call(`tracking/${r.id}`))).payment,0);
  assert.equal((await m(`requests/${r.id}/void-payment`,{paymentId:payment.key,reason:'Lặp'})).status,409);
  assert.equal((await m(`requests/${r.id}/payments`,payment)).status,409);
  const audit=await ok(m('audit-logs?q=payment_voided'));assert.equal(audit.total,1);assert.equal(JSON.parse(audit.items[0].before_json).amount,50000);
 }finally{f.sqlite.close();}
});
test('v0.3 GPS pause is persisted and prevents incoming coordinates until authorized resume',async()=>{
 const f=fixture();try{
  const {team,r}=await prepare(f),m=f.management;
  const a=await ok(m(`requests/${r.id}/assignments`,{teamId:team.id}));await ok(m(`my-tasks/${a.id}/accept`,{},f.staff));await ok(m(`my-tasks/${a.id}/depart`,{eta:10},f.staff));
  const location={latitude:21.1,longitude:105.8,recordedAt:Date.now()};await ok(m(`my-tasks/${a.id}/location`,location,f.staff));
  await ok(m(`my-tasks/${a.id}/gps-sharing`,{paused:true},f.staff));await ok(m(`my-tasks/${a.id}/gps-sharing`,{paused:true},f.staff));
  assert.equal((await m(`my-tasks/${a.id}/location`,{...location,latitude:22,recordedAt:Date.now()},f.staff)).status,403);
  let tracked=await ok(f.call(`tracking/${r.id}`));assert.ok(tracked.assignment.gps_paused_at);assert.equal(tracked.gps.latitude,21.1);
  const map=await ok(m('operations-map'));assert.ok(map.items[0].gps_paused_at);
  assert.equal((await m(`my-tasks/${a.id}/gps-sharing`,{paused:false},f.other)).status,404);
  await ok(m(`my-tasks/${a.id}/gps-sharing`,{paused:false},f.staff));
  await ok(m(`my-tasks/${a.id}/location`,{...location,latitude:21.2,recordedAt:Date.now()+10},f.staff));
  tracked=await ok(f.call(`tracking/${r.id}`));assert.equal(tracked.assignment.gps_paused_at,null);assert.equal(tracked.gps.latitude,21.2);
 }finally{f.sqlite.close();}
});
test('v0.3 GPS thresholds and polygon service area are configurable',async()=>{
 const f=fixture();try{
  const m=f.management;await ok(m('me'));
  assert.equal((await m('settings',{gps_slow_seconds:90,gps_stale_seconds:40},f.admin,'PATCH')).status,422);
  await ok(m('settings',{gps_slow_seconds:20,gps_stale_seconds:90},f.admin,'PATCH'));
  const config=await ok(f.call('config'));assert.deepEqual(config.gpsThresholds,{slow:20000,stale:90000});
  await ok(m('settings/areas',{name:'Vùng tam giác kiểm thử',minLat:21,maxLat:22,minLon:105,maxLon:106,polygon:[[105,21],[106,21],[105,22]]}));
  const inside=await ok(f.publicPost('requests',{...requestData(),latitude:21.2,longitude:105.2}),201);
  const outside=await ok(f.publicPost('requests',{...requestData(),latitude:21.8,longitude:105.8}),201);
  assert.equal((await ok(m(`requests/${inside.id}`))).request.outside_area,0);assert.equal((await ok(m(`requests/${outside.id}`))).request.outside_area,1);
 }finally{f.sqlite.close();}
});
test('v0.3 operations map paginates and filters completed requests without team GPS',async()=>{
 const f=fixture();try{const m=f.management;await ok(m('me'));
  const insert=f.sqlite.prepare("INSERT INTO rescue_requests(id,code,phone,incident,latitude,longitude,address,description,vehicle,plate,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
  for(let i=0;i<105;i++)insert.run(crypto.randomUUID(),`TEST-${i}`,'0912345678','battery',21,105,'','','','',1000+i,1000+i);
  const page1=await ok(m('operations-map?page=1&status=new')),page2=await ok(m('operations-map?page=2&status=new'));
  assert.equal(page1.total,105);assert.equal(page1.items.length,100);assert.equal(page2.items.length,5);assert.ok(!page1.items.some(x=>page2.items.some(y=>x.id===y.id)));
  assert.equal((await ok(m('operations-map?status=completed'))).total,0);
 }finally{f.sqlite.close();}
});
test('v0.3 notification pages preserve recipient scope and mark unread history',async()=>{
 const f=fixture();try{
  const {team,r}=await prepare(f),m=f.management;const a=await ok(m(`requests/${r.id}/assignments`,{teamId:team.id}));
  const mine=await ok(m('notifications',undefined,f.staff));assert.ok(mine.items.some(n=>n.kind==='assignment_new'));
  const other=await ok(m('notifications',undefined,f.other));assert.equal(other.items.length,0);
  await ok(m(`requests/${r.id}/reassign`,{reason:'Đổi đội'}));
  const old=await ok(m('notifications',undefined,f.staff));assert.equal(old.items.filter(n=>n.kind==='assignment_cancelled').length,1);assert.ok(!old.items.some(n=>n.kind==='assignment_new'));
  const insert=f.sqlite.prepare("INSERT INTO rescue_notifications(kind,audience,created_at,dedupe) VALUES('request_new','managers',?,?)");for(let i=0;i<55;i++)insert.run(i,'test-notice-'+i);
  const first=await ok(m('notifications'));assert.equal(first.items.length,50);assert.ok(first.nextCursor);assert.ok(first.unread>50);
  const second=await ok(m('notifications?before='+first.nextCursor));assert.ok(second.items.length>0);assert.ok(!first.items.some(x=>second.items.some(y=>x.id===y.id)));
  await ok(m('notifications/read',{id:first.latest}));assert.equal((await ok(m('notifications'))).unread,0);
 }finally{f.sqlite.close();}
});
test('v0.3 staff history only exposes completed tasks accepted by that employee',async()=>{
 const f=fixture();try{
  const {team,r}=await prepare(f),m=f.management;const a=await ok(m(`requests/${r.id}/assignments`,{teamId:team.id}));await ok(m(`my-tasks/${a.id}/accept`,{},f.staff));await ok(m(`my-tasks/${a.id}/depart`,{eta:10},f.staff));
  await ok(m(`my-tasks/${a.id}/arrive`,{},f.staff));await ok(m(`my-tasks/${a.id}/start`,{},f.staff));await ok(m(`my-tasks/${a.id}/complete`,{result:'Hoàn thành'},f.staff));
  const active=await ok(m('my-tasks',undefined,f.staff));assert.equal(active.total,0);
  const history=await ok(m('my-tasks?history=1&page=1',undefined,f.staff));assert.equal(history.total,1);assert.equal(history.items[0].assignment_id,a.id);
  assert.equal((await ok(m('my-tasks?history=1',undefined,f.other))).total,0);
  assert.equal((await m(`my-tasks/${a.id}`,undefined,f.other)).status,404);
 }finally{f.sqlite.close();}
});
test('v0.3 cleanup deletes route coordinates after GPS retention and preserves anonymized statistics',async()=>{
 const f=fixture();try{
  const {r}=await prepare(f),m=f.management;await ok(m(`requests/${r.id}/transitions`,{status:'cancelled'}));
  const old=Date.now()-400*86400000;f.sqlite.prepare('UPDATE rescue_requests SET ended_at=?,routing_latitude=21.1,routing_longitude=105.8,routing_checked_at=?,phone=?,address=?,description=? WHERE id=?').run(old,old,'0912345678','Địa chỉ nhạy cảm','Mô tả riêng tư',r.id);
  await scheduledRescue(f.env);const record=f.sqlite.prepare('SELECT * FROM rescue_requests WHERE id=?').get(r.id);assert.ok(record.anonymized_at);assert.equal(record.routing_latitude,null);assert.equal(record.routing_longitude,null);assert.equal(record.phone,'');assert.equal(record.address,'');assert.equal(record.description,'');
  assert.equal((await ok(m('reports'))).summary.cancelled,1);
  assert.equal((await f.call(`tracking/${r.id}`)).status,404);
 }finally{f.sqlite.close();}
});

test('multi-role admin can accept pending team task, use GPS and complete without losing management', async () => {
    const f=fixture(); try {
        const {team,r}=await prepare(f),m=f.management;
        const a=await ok(m(`requests/${r.id}/assignments`,{teamId:team.id}));
        assert.equal((await m('my-tasks')).status,403);
        assert.equal((await m(`teams/${team.id}/members`,{userId:'admin'})).status,422);
        await ok(m('roles',{userId:'admin',role:'admin',canStaff:true}));
        assert.equal((await ok(m('me'))).actor.canStaff,true);
        assert.equal((await ok(m('me'))).actor.role,'admin');
        assert.equal((await ok(m('my-tasks'))).total,0);
        assert.equal((await m(`my-tasks/${a.id}/accept`,{})).status,404);
        await ok(m(`teams/${team.id}/members`,{userId:'admin'}));
        assert.equal((await ok(m('my-tasks'))).total,1);
        assert.ok((await ok(m('notifications'))).items.some(x=>x.kind==='assignment_new'));
        await ok(m(`my-tasks/${a.id}/accept`,{}));
        assert.equal((await m(`teams/${team.id}/members`,{userId:'other'})).status,409);
        await ok(m(`my-tasks/${a.id}/depart`,{eta:10}));
        await ok(m(`my-tasks/${a.id}/location`,{latitude:21.01,longitude:105.79,accuracy:10,recordedAt:Date.now()}));
        await ok(m(`my-tasks/${a.id}/arrive`,{}));
        await ok(m(`my-tasks/${a.id}/start`,{}));
        await ok(m(`my-tasks/${a.id}/payment`,{amount:200000,method:'cash',key:crypto.randomUUID()}));
        await ok(m(`my-tasks/${a.id}/complete`,{result:'Demo hoàn thành'}));
        assert.equal((await ok(m('my-tasks?history=1'))).total,1);
        assert.equal((await ok(m('reports'))).revenue,200000);
        assert.equal(f.sqlite.prepare('SELECT accepted_by FROM rescue_assignments WHERE id=?').get(a.id).accepted_by,'admin');
    } finally { f.sqlite.close(); }
});

test('multi-role dispatcher requires explicit admin grant and loses task access on revocation', async()=>{
    const f=fixture();try {
        const {team,r}=await prepare(f),m=f.management;
        assert.equal((await m('roles',{userId:'dispatch',role:'dispatcher',canStaff:true},f.dispatcher)).status,404);
        await ok(m('roles',{userId:'dispatch',role:'dispatcher',canStaff:true}));
        await ok(m(`teams/${team.id}/members`,{userId:'dispatch'}));
        const a=await ok(m(`requests/${r.id}/assignments`,{teamId:team.id}));
        await ok(m(`my-tasks/${a.id}/accept`,{},f.dispatcher));
        await ok(m(`my-tasks/${a.id}/depart`,{eta:10},f.dispatcher));
        await ok(m('roles',{userId:'dispatch',role:'dispatcher',canStaff:false}));
        assert.equal((await m('my-tasks',undefined,f.dispatcher)).status,403);
        assert.equal((await ok(m('me',undefined,f.dispatcher))).actor.role,'dispatcher');
        assert.equal((await ok(m('me',undefined,f.dispatcher))).actor.canStaff,false);
        assert.equal(f.sqlite.prepare('SELECT status FROM rescue_assignments WHERE id=?').get(a.id).status,'cancelled');
        assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM rescue_team_members WHERE user_id=?').get('dispatch').n,0);
        await ok(m('overview',undefined,f.dispatcher));
    } finally {f.sqlite.close();}
});
