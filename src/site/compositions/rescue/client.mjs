import { el, notice, link, card, h, p, api, publicApi, phoneLink, button } from './ui.mjs';
const root = document.getElementById('vq-rescue-main');
if (root) {
    const mode = document.body.dataset.mode, resource = document.body.dataset.resource;
    const start = async () => { if (mode === 'create') {
        const { createScreen } = await import('./customer.mjs');
        await createScreen(root);
    }
    else if (mode === 'tracking') {
        const { trackingScreen } = await import('./customer.mjs');
        await trackingScreen(root, resource);
    }
    else if (mode === 'management') {
        const [{ managementScreen }, { notifications }] = await Promise.all([import('./management.mjs'), import('./notifications.mjs')]);
        await managementScreen(root, resource, notifications);
    }
    else if (mode === 'staff') {
        const [{ staffScreen }, { notifications }] = await Promise.all([import('./staff.mjs'), import('./notifications.mjs')]);
        await staffScreen(root, notifications);
    } };
    start().catch(async error => { if(mode==='tracking'&&['TRACKING_EXPIRED','TRACKING_INVALID','NOT_FOUND'].includes(error.code)){const config=await api(`${publicApi}/config`).catch(()=>({}));try{sessionStorage.removeItem(`rescue-share-${resource}`);}catch{}history.replaceState(null,'',location.pathname+location.search);root.replaceChildren(el('div',{class:'rq-container'},card(h('Link theo dõi không còn khả dụng',1),p('Link đã hết hạn, bị thu hồi hoặc không hợp lệ. Vui lòng liên hệ để xác minh yêu cầu.'),config.hotline?phoneLink(config.hotline,'Gọi hotline cứu hộ'):link('Trở lại website','/'))));return;}  root.replaceChildren(el('div', { class: 'rq-container' }, card(h('Chưa thể tải thông tin cứu hộ',1),notice(error.message || 'Kết nối tạm thời gián đoạn. Vui lòng thử lại.', 'error'),button('Thử lại',()=>location.reload(),'primary')), mode === 'management' || mode === 'staff' ? link('Về EmDash để đăng nhập', '/_emdash/admin', 'primary') : link('Trở lại website', '/', 'button'))); });
}
