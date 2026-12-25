export const labels = { new: 'Yêu cầu mới', received: 'Đã tiếp nhận', awaiting_quote: 'Chờ báo giá', awaiting_assignment: 'Chờ phân công', assigned: 'Đã phân công', ready: 'Đội đã nhận nhiệm vụ', en_route: 'Đang di chuyển', arrived: 'Đã đến vị trí', in_service: 'Đang xử lý', completed: 'Hoàn thành', cancelled: 'Đã hủy', pending: 'Chờ xác nhận', accepted: 'Đã xác nhận', rejected: 'Đã từ chối', superseded: 'Đã thay thế', active: 'Đang thực hiện', declined: 'Đã từ chối', offline: 'Không hoạt động', available: 'Khả dụng', request_new: 'Có yêu cầu cứu hộ mới', request_overdue: 'Yêu cầu chưa được tiếp nhận', assignment_new: 'Có nhiệm vụ cứu hộ mới', quote_accepted: 'Khách đã xác nhận báo giá', quote_rejected: 'Khách đã từ chối báo giá', location_changed:'Khách đã đổi vị trí', assignment_declined:'Đội từ chối nhiệm vụ', assignment_cancelled:'Nhiệm vụ đã thu hồi', quote_revised:'Báo giá đã thay đổi', gps_stale:'Xe cứu hộ mất tín hiệu GPS',gps_paused:'GPS đã tạm dừng',gps_resumed:'GPS tiếp tục chia sẻ',assignment_completed:'Nhiệm vụ hoàn thành',tracking_reissued:'Cấp lại link theo dõi',tracking_revoked:'Thu hồi link theo dõi',payment_voided:'Điều chỉnh thanh toán',quote_transition:'Thay đổi trạng thái báo giá',request_transition:'Thay đổi tiến trình',assignment_transition:'Thay đổi phân công' };
export const publicApi = '/api/rescue', staffApi = '/api/staff/rescue';
export const money = n => `${Number(n || 0).toLocaleString('vi-VN')} đ`;
export const formatTime = t => t ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(t)) : '—';
export const isTerminal = s => ['completed', 'cancelled'].includes(s);
export function el(tag, attrs = {}, ...children) { const node = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false)
        continue;
    if (k === 'class')
        node.className = v;
    else if (k === 'text')
        node.textContent = String(v);
    else if (k === 'on')
        for (const [event, fn] of Object.entries(v))
            node.addEventListener(event, fn);
    else if (k === 'value')
        node.value = String(v);
    else if (k === 'checked')
        node.checked = !!v;
    else if (k === 'disabled')
        node.disabled = !!v;
    else if (k === 'style')
        Object.assign(node.style, v);
    else
        node.setAttribute(k, v === true ? '' : String(v));
} for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false)
        continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
} return node; }
export const p = (text, cls = '') => el('p', { class: cls }, text);
export const h = (text, level = 2) => el(`h${level}`, {}, text);
export const card = (...children) => el('section', { class: 'rq-card rq-stack' }, children);
export const row = (...children) => el('div', { class: 'rq-row' }, children);
export const stack = (...children) => el('div', { class: 'rq-stack' }, children);
export const notice = (text = '', kind = '') => el('p', { class: `rq-notice ${kind ? 'rq-' + kind : ''}`, role: 'status', 'aria-live': 'polite' }, text);
export function setNotice(node, message, kind = '') { node.textContent = message || ''; node.className = `rq-notice ${kind ? 'rq-' + kind : ''}`; }
export function button(text, fn, kind = '') { return el('button', { type: 'button', class: kind ? 'rq-' + kind : '', on: { click: fn } }, text); }
export function link(text, href, kind = '') { return el('a', { href, class: kind ? `rq-button rq-${kind}` : 'rq-link' }, text); }
export function field(label, attrs = {}, tag = 'input') { const input = el(tag, attrs); return [el('label', {}, label, input), input]; }
export const status = s => el('span', { class: 'rq-status', 'data-status': s }, labels[s] || s);
export function selector(options, value = '') { const node = el('select'); for (const [v, t] of options)
    node.append(el('option', { value: v }, t)); node.value = value; return node; }
export function formValues(form) { return Object.fromEntries(new FormData(form)); }
export async function api(path, method = 'GET', data, signal) { const headers = { 'x-vq-rescue': '1' }; let body; if (data instanceof Blob) {
    headers['content-type'] = data.type;
    body = data;
}
else if (data !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(data);
} const response = await fetch(path, { method, headers, body, credentials: 'same-origin', cache: 'no-store', signal }); let result; try {
    result = await response.json();
}
catch {
    throw new Error('Không thể tải dữ liệu cứu hộ.');
} if (!response.ok || !result.ok) {
    const error = new Error(result.message || 'Không thể thực hiện thao tác.');
    error.code = result.code;
    throw error;
} return result; }
export function guarded(btn, msg, fn) { return async (event) => { event?.preventDefault(); if (btn.disabled)
    return; btn.disabled = true; setNotice(msg, 'Đang xử lý…'); try {
    await fn();
}
catch (error) {
    setNotice(msg, error.message || 'Thao tác không thành công.', 'error');
}
finally {
    btn.disabled = false;
} }; }
export function action(text, msg, fn, kind = '') { const btn = button(text, () => { }, kind); btn.addEventListener('click', guarded(btn, msg, fn)); return btn; }
export function table(headers, rows) { return el('div', { class: 'rq-table', tabindex: '0', role:'region', 'aria-label':'Bảng dữ liệu: '+headers.join(', ') }, el('table', {}, el('thead', {}, el('tr', {}, headers.map(t => el('th', { scope: 'col' }, t)))), el('tbody', {}, rows.map(r => el('tr', {}, r.map((c,i) => el('td', { 'data-label': headers[i] }, c))))))); }
export function directions(lat, lon) { return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lon}`)}&travelmode=driving`; }
export function telephone(phone) { return /^[+0-9][0-9 .()-]{7,23}$/.test(phone || '') ? 'tel:' + phone.replace(/[^+\d]/g, '') : null; }
export function phoneLink(phone, text = 'Gọi điện') { const url = telephone(phone); return url ? el('a', {href:url,class:'rq-button rq-call'},rescueIcon('phone'),text) : p('Chưa có số liên hệ.', 'rq-muted'); }
export function header(title, subtitle) { return el('header', { class: 'rq-header' }, stack(h(title, 1), el('small', {}, subtitle))); }
export function imageList(items, base) { return items?.length ? el('div', { class: 'rq-images' }, items.map(a => el('a', { href: `${base}/${encodeURIComponent(a.id)}`, target: '_blank', rel: 'noopener noreferrer' }, el('img', { src: `${base}/${encodeURIComponent(a.id)}`, alt: a.kind === 'staff' ? 'Ảnh kết quả cứu hộ' : 'Ảnh hiện trường', loading: 'lazy' })))) : p('Chưa có ảnh.', 'rq-muted'); }
export function quoteView(quote) { if (!quote)
    return p('Chưa có báo giá.', 'rq-muted'); return stack(row(h(`Báo giá #${quote.version}`), status(quote.status)), table(['Khoản phí', 'Số tiền'], quote.items.map(i => [i.description, money(i.amount)])), h(`Tổng: ${money(quote.total)}`), quote.note ? p(quote.note) : null); }
export function timeline(history, current) { const events=history||[];const order=['new','received','awaiting_quote','awaiting_assignment','assigned','ready','en_route','arrived','in_service','completed'];const entries=events.map((s,i)=>el('li',{'data-step':current&&i===events.length-1&&!isTerminal(current)?'current':'done'},el('strong',{},labels[s.to_status]||s.to_status),el('small',{},formatTime(s.created_at))));if(current&&!isTerminal(current)){const index=order.indexOf(current);for(const state of order.slice(index+1)){entries.push(el('li',{'data-step':'pending'},el('strong',{},labels[state]||state),el('small',{},'Chưa thực hiện')));}}return el('ol',{class:'rq-timeline'},entries); }
export function poll(task, interval = 10000) { let stopped = false, timer, busy = false; const tick = async () => { if (stopped || busy || document.hidden)
    return; busy = true; try {
    await task();
}
catch { }
finally {
    busy = false;
    if (!stopped && !document.hidden)
        timer = setTimeout(tick, typeof interval === 'function' ? interval() : interval);
} }; const visibility = () => { clearTimeout(timer); if (!document.hidden)
    void tick(); }; document.addEventListener('visibilitychange', visibility); window.addEventListener('pagehide', () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', visibility); }, { once: true }); void tick(); return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', visibility); }; }
export async function compress(file) { if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024)
    throw new Error('Chọn ảnh có kích thước tối đa 20 MB.'); const image = await createImageBitmap(file); try {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx)
        throw new Error('Không thể xử lý ảnh.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [.82, .7, .55, .4]) {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= 1048576)
            return blob;
    }
    throw new Error('Ảnh quá lớn sau khi nén.');
}
finally {
    image.close();
} }
export function confirmAction(text) { return window.confirm(text); }

// Small, decorative SVGs keep the rescue interface consistent without loading an icon font.
const iconPaths={
 car:'M5 17H3v-5l2-5h14l2 5v5h-2 M5 17h14 M5 17v2 M19 17v2 M3 12h18 M7 14h2 M15 14h2',
 tyre:'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18 M12 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10 M12 3v4 M12 17v4 M3 12h4 M17 12h4',
 engine:'M4 8h3l2-2h6l2 2h3v10H7l-3-3z M1 9v7 M4 12H1 M11 3h5 M13 3v3',
 accident:'M3 17l2-5h5l2 5v3H3z M12 17l2-5h5l2 5v3h-9z M12 2v5 M7 4l2 3 M17 4l-2 3',
 fuel:'M4 21V4h10v17 M2 21h14 M6 6h6v6H6z M14 15h2v3a2 2 0 0 0 4 0V9l-3-3',
 battery:'M3 7h18v13H3z M6 4h3v3 M15 4h3v3 M6 13h4 M8 11v4 M15 13h4',
 more:'M5 12h1 M11.5 12h1 M18 12h1',
 pin:'M12 22s8-7 8-13a8 8 0 0 0-16 0c0 6 8 13 8 13z M12 6a3 3 0 1 0 0 6a3 3 0 0 0 0-6',
 truck:'M2 5h13v13H2z M15 9h4l3 4v5h-7 M6 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M17 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
 clock:'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18 M12 6v6l4 2',
 check:'M4 12l5 5L20 6', bell:'M4 17h16l-2-3V9a6 6 0 0 0-12 0v5z M10 20h4',
 home:'M3 10l9-7l9 7 M5 9v12h5v-7h4v7h5V9',
 list:'M9 5h12 M9 12h12 M9 19h12 M3 5h1 M3 12h1 M3 19h1',
 people:'M9 3a4 4 0 1 0 0 8a4 4 0 0 0 0-8 M2 21v-3a7 7 0 0 1 14 0v3 M16 4a4 4 0 0 1 0 7 M18 14a6 6 0 0 1 4 7',
 chart:'M3 3v18h18 M7 17v-6 M12 17V6 M17 17v-9',
 settings:'M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.5 5.5l2 2 M16.5 16.5l2 2 M18.5 5.5l-2 2 M7.5 16.5l-2 2 M12 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10',
 phone:'M5 3l4 4l-2 3a15 15 0 0 0 7 7l3-2l4 4l-2 2C10 22 2 14 3 5z',
 camera:'M3 6h5l2-3h4l2 3h5v15H3z M12 9a4 4 0 1 0 0 8a4 4 0 0 0 0-8',
};
export function rescueIcon(name){ const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path'); for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'22',height:'22',fill:'none',stroke:'currentColor','stroke-width':'1.5','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(key,value);path.setAttribute('d',iconPaths[name]||iconPaths.more);svg.append(path);return svg; }

export function rescueBrand(subtitle = 'Cứu hộ ô tô') {
    return el('div', {class:'rq-brand'}, el('span',{class:'rq-brand-mark'},rescueIcon('truck')),stack(el('strong',{},'Vinh Quang'),el('small',{},subtitle)));
}
export function sectionTitle(number,title,description) {
    return el('div',{class:'rq-section-title'},el('span',{class:'rq-step-number'},number),stack(h(title),description?p(description,'rq-muted'):null));
}
export function emptyState(title,description,icon='list') {
    return el('div',{class:'rq-empty'},rescueIcon(icon),h(title,3),p(description,'rq-muted'));
}
