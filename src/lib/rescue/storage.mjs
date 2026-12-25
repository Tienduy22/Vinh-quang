import { RescueError, requireCondition as check } from './domain.mjs';
const MAX = 1048576;
// The client re-encodes images to JPEG. Strip application/comment segments again
// server-side; reject malformed structures and oversized dimensions. Only inert
// JPEG bytes are served from a private bucket with nosniff and authorization.
export function sanitizeJpeg(input) {
    const bytes = new Uint8Array(input);
    check(bytes.length >= 16 && bytes.length <= MAX && bytes[0] === 255 && bytes[1] === 216, 'INVALID_IMAGE', 'Ảnh JPEG không hợp lệ.');
    const parts = [bytes.subarray(0, 2)];
    let p = 2, dimensions = false, scan = false;
    while (p < bytes.length) {
        const start = p;
        check(bytes[p++] === 255, 'INVALID_IMAGE', 'Ảnh JPEG lỗi.');
        while (bytes[p] === 255)
            p++;
        const marker = bytes[p++];
        check(marker !== 0 && marker !== 216 && marker !== 217 && p + 2 <= bytes.length, 'INVALID_IMAGE', 'Ảnh JPEG lỗi.');
        const length = (bytes[p] << 8) | bytes[p + 1];
        check(length >= 2 && p + length <= bytes.length, 'INVALID_IMAGE', 'Ảnh JPEG lỗi.');
        if ([192, 193, 194].includes(marker)) {
            check(length >= 8, 'INVALID_IMAGE', 'Ảnh JPEG lỗi.');
            const h = (bytes[p + 3] << 8) | bytes[p + 4], w = (bytes[p + 5] << 8) | bytes[p + 6];
            check(w > 0 && h > 0 && w <= 2400 && h <= 2400 && w * h <= 5000000, 'INVALID_IMAGE', 'Kích thước ảnh quá lớn.');
            dimensions = true;
        }
        if (marker === 218) {
            check(dimensions && bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217, 'INVALID_IMAGE', 'Ảnh JPEG lỗi.');
            // Browser canvas generates baseline JPEG; accept only a single scan so no
            // post-scan application segment or trailing data can smuggle metadata.
            let end = p + length;
            while (end < bytes.length - 2) {
                if (bytes[end++] !== 255)
                    continue;
                const next = bytes[end++];
                check(next === 0 || (next >= 208 && next <= 215), 'INVALID_IMAGE', 'Chỉ hỗ trợ JPEG một lần quét.');
            }
            check(end === bytes.length - 2, 'INVALID_IMAGE', 'Ảnh JPEG lỗi.');
            parts.push(bytes.subarray(start));
            scan = true;
            break;
        }
        if (!(marker >= 224 && marker <= 239) && marker !== 254)
            parts.push(bytes.subarray(start, p + length));
        p += length;
    }
    check(scan, 'INVALID_IMAGE', 'Ảnh JPEG lỗi.');
    const size = parts.reduce((n, b) => n + b.length, 0);
    const out = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}
async function bounded(request) { check(request.headers.get('content-type')?.split(';')[0] === 'image/jpeg', 'INVALID_IMAGE', 'Chỉ chấp nhận ảnh JPEG.', 415); const reader = request.body?.getReader(); check(reader, 'INVALID_IMAGE', 'Thiếu ảnh.'); const chunks = []; let size = 0; try {
    while (true) {
        const { done, value } = await reader.read();
        if (done)
            break;
        size += value.length;
        if (size > MAX) {
            await reader.cancel();
            throw new RescueError('IMAGE_TOO_LARGE', 'Ảnh tối đa 1 MB.', 413);
        }
        chunks.push(value);
    }
}
finally {
    reader.releaseLock();
} const data = new Uint8Array(size); let pos = 0; for (const c of chunks) {
    data.set(c, pos);
    pos += c.length;
} return sanitizeJpeg(data); }
export async function uploadAttachment(db,bucket,request,rescueId,kind,actor,assignmentId=null){
    check(bucket,'STORAGE_UNAVAILABLE','Chưa cấu hình lưu ảnh.',503);
    const data=await bounded(request), hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
    const permitted=()=>db.prepare("SELECT 1 FROM rescue_requests WHERE id=? AND status NOT IN ('completed','cancelled') AND anonymized_at IS NULL AND (?='customer' OR EXISTS(SELECT 1 FROM rescue_assignments a JOIN rescue_staff_roles rr ON rr.user_id=a.accepted_by AND (r(r.role='staff' OR r.can_staff=1) OR rr.can_staff=1) WHERE a.id=? AND a.request_id=? AND a.status='active' AND a.accepted_by=?))").bind(rescueId,kind,assignmentId,rescueId,actor).first();
    check(await permitted(),'FORBIDDEN','Yêu cầu không còn cho phép tải ảnh.',403);
    const existing=()=>db.prepare('SELECT id FROM rescue_attachments WHERE request_id=? AND kind=? AND content_hash=?').bind(rescueId,kind,hash).first();
    const old=await existing();if(old)return old.id;
    const id=crypto.randomUUID(),key=`rescue/${rescueId}/${id}.jpg`;
    await bucket.put(key,data,{httpMetadata:{contentType:'image/jpeg'}});
    try{
        const result=await db.prepare(`INSERT INTO rescue_attachments(id,request_id,object_key,kind,size,created_at,uploaded_by,content_hash) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM rescue_attachments WHERE request_id=? AND kind=?)<3 AND EXISTS(SELECT 1 FROM rescue_requests WHERE id=? AND status NOT IN ('completed','cancelled') AND anonymized_at IS NULL) AND (?='customer' OR EXISTS(SELECT 1 FROM rescue_assignments a JOIN rescue_staff_roles rr ON rr.user_id=a.accepted_by AND (r(r.role='staff' OR r.can_staff=1) OR rr.can_staff=1) WHERE a.id=? AND a.request_id=? AND a.status='active' AND a.accepted_by=?)) ON CONFLICT(request_id,kind,content_hash) DO NOTHING`).bind(id,rescueId,key,kind,data.length,Date.now(),actor,hash,rescueId,kind,rescueId,kind,assignmentId,rescueId,actor).run();
        if(result.meta.changes)return id;
        const previous=await existing();if(previous&&await permitted()){await bucket.delete(key).catch(()=>{});return previous.id;}
        throw new RescueError('IMAGE_LIMIT','Chỉ được lưu tối đa 3 ảnh hoặc yêu cầu đã kết thúc.',409);
    }catch(error){await bucket.delete(key).catch(()=>{});throw error;}
}
export async function getAttachment(db, bucket, id, rescueId) { check(bucket, 'STORAGE_UNAVAILABLE', 'Chưa cấu hình lưu ảnh.', 503); const a = await db.prepare('SELECT a.object_key FROM rescue_attachments a JOIN rescue_requests r ON r.id=a.request_id WHERE a.id=? AND a.request_id=? AND r.anonymized_at IS NULL').bind(id, rescueId).first(); check(a, 'NOT_FOUND', 'Không tìm thấy ảnh.', 404); const file = await bucket.get(a.object_key); check(file, 'NOT_FOUND', 'Không tìm thấy ảnh.', 404); return new Response(file.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-disposition': 'inline' } }); }
