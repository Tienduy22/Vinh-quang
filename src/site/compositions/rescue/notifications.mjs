import { staffApi, el, p, button, link, card, row, stack, notice, setNotice, action, api, formatTime, labels, poll } from './ui.mjs';
const decode = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));
export async function notifications(head, me, msg) {
    const container = el('details', {class:'rq-notifications'}, el('summary', {}, 'Thông báo'), el('div', { class: 'rq-stack' }));
    const content = container.lastElementChild;
    const local = notice(), list = el('div', { class: 'rq-list' }), buttons = row();
    const pages=row(),pageCount=el('small'),older=button('Thông báo cũ hơn',()=>{if(nextCursor){cursors.push(cursor);cursor=nextCursor;void refresh();}}),newer=button('Thông báo mới hơn',()=>{if(cursors.length){cursor=cursors.pop();void refresh();}});pages.append(newer,pageCount,older);content.append(local, buttons, list,pages);
    head.append(container);
    container.style.color = 'var(--rq-text)';
    container.style.background = 'white';
    let highest = 0, currentMax = 0, audio = null, sound = false, initialized = false, reg = null,cursor=null,nextCursor=null,cursors=[];
    function play() { if (!sound || !audio || audio.state !== 'running')
        return; const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 660; g.gain.setValueAtTime(.08, audio.currentTime); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .25); o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + .3); }
    if (me.sound) {
        const soundBtn = button('Bật âm thanh', async () => { try {
            if (!sound) {
                audio ??= new (window.AudioContext || window.webkitAudioContext)();
                await audio.resume();
                sound = true;
                soundBtn.textContent = 'Tắt âm thanh';
                play();
            }
            else {
                sound = false;
                soundBtn.textContent = 'Bật âm thanh';
            }
        }
        catch {
            setNotice(local, 'Thiết bị không hỗ trợ cảnh báo âm thanh.', 'error');
        } });
        buttons.append(soundBtn);
    }
    if (me.pushKey && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
        const pushBtn = action('Bật Web Push', local, async () => { const scope = me.actor.role === 'staff' ? '/staff/rescue-mobile/' : '/staff/rescue/'; const script = scope + 'push-sw.js'; reg ??= await navigator.serviceWorker.register(script, { scope }); if (!reg.active) {
            const pending = reg.installing || reg.waiting;
            if (pending)
                await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Service Worker chưa sẵn sàng.')), 10000); pending.addEventListener('statechange', () => { if (pending.state === 'activated') {
                    clearTimeout(timer);
                    resolve();
                }
                else if (pending.state === 'redundant') {
                    clearTimeout(timer);
                    reject(new Error('Không thể kích hoạt thông báo.'));
                } }); });
        } const existing = await reg.pushManager.getSubscription(); if (existing) {
            await api(`${staffApi}/push-subscriptions`, 'DELETE', { endpoint: existing.endpoint });
            await existing.unsubscribe();
            pushBtn.textContent = 'Bật Web Push';
            setNotice(local, 'Đã tắt thông báo trên thiết bị.', 'success');
            return;
        } const permission = await Notification.requestPermission(); if (permission !== 'granted')
            throw new Error('Bạn chưa cấp quyền thông báo. Trên iOS cần thêm web app vào màn hình chính.'); const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decode(me.pushKey) }); await api(`${staffApi}/push-subscriptions`, 'POST', sub.toJSON()); pushBtn.textContent = 'Tắt Web Push'; setNotice(local, 'Đã đăng ký thông báo.', 'success'); });
        buttons.append(pushBtn);
        const scope = me.actor.role === 'staff' ? '/staff/rescue-mobile/' : '/staff/rescue/';
        navigator.serviceWorker.getRegistration(scope).then(async (r) => { if (r) {
            reg = r;
            if (await r.pushManager.getSubscription())
                pushBtn.textContent = 'Tắt Web Push';
        } }).catch(() => { });
    }
    else
        buttons.append(p('Web Push chưa cấu hình hoặc trình duyệt không hỗ trợ.', 'rq-muted'));
    const read = action('Đánh dấu tất cả đã đọc', local, async () => { await api(`${staffApi}/notifications/read`, 'POST', { id: currentMax }); await refresh(); });
    buttons.append(read);
    async function refresh() { try {
        const d = await api(`${staffApi}/notifications${cursor?'?before='+encodeURIComponent(cursor):''}`);
        const max = Math.max(d.latest||0, ...d.items.map(x => x.id),0);
        currentMax = max;
        if (initialized && max > highest)
            play();
        highest = Math.max(highest, max);
        initialized = true;
        const unread = d.unread??d.items.filter(x => !x.is_read).length;nextCursor=d.nextCursor;older.disabled=!nextCursor;newer.disabled=!cursors.length;pageCount.textContent=`Trang ${cursors.length+1}`;
        container.firstElementChild.textContent = `Thông báo${unread ? ` (${unread})` : ''}`;
        list.replaceChildren(...(d.items.length ? d.items.map(n => el('article', { class: 'rq-list-item','data-unread':String(!n.is_read) }, el('strong', {}, labels[n.kind] || 'Cập nhật cứu hộ'), el('small', {}, `${n.is_read?'Đã đọc':'Chưa đọc'} · ${formatTime(n.created_at)}`), me.actor.role !== 'staff' && n.request_id ? link('Xem yêu cầu', `/staff/rescue/requests/${n.request_id}`) : null)) : [p('Chưa có thông báo.', 'rq-muted')]));
    }
    catch (e) {
        setNotice(local, e.message, 'error');
    } }
    await api(`${staffApi}/presence`,'POST',{}).catch(()=>{});
    poll(()=>api(`${staffApi}/presence`,'POST',{}),60000);
    await refresh();
    poll(refresh);
}
