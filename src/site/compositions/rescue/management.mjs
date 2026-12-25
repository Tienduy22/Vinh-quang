import { staffApi, el, p, h, card, row, stack, notice, setNotice, button, link, field, selector, api, action, quoteView, timeline, status, labels, phoneLink, imageList, formatTime, money, isTerminal, poll, table, formValues, guarded, confirmAction, directions, rescueIcon, rescueBrand, emptyState } from './ui.mjs';
const base = '/staff/rescue';
const navItems = [['', 'Tổng quan'], ['requests', 'Yêu cầu cứu hộ'], ['map', 'Bản đồ trực tuyến'], ['teams', 'Đội cứu hộ'], ['history', 'Lịch sử xử lý'], ['reports', 'Báo cáo thống kê'], ['settings', 'Cài đặt'], ['audit', 'Nhật ký']];
const navIcons={'':'home',requests:'list',map:'pin',teams:'people',history:'clock',reports:'chart',settings:'settings',audit:'list'};
const nav = (section, admin) => el('aside', { class: 'rq-sidebar' }, rescueBrand('Trung tâm cứu hộ'),p('Không gian điều phối','rq-nav-label'),el('nav', { 'aria-label': 'Điều hướng cứu hộ' }, navItems.filter(([path]) => admin || !['settings', 'audit'].includes(path)).map(([path, title]) => el('a', { href: base + (path ? '/' + path : ''), 'aria-current': section === path ? 'page' : null }, rescueIcon(navIcons[path]), title))),el('div',{class:'rq-sidebar-footer'},link('Ứng dụng nhân viên', '/staff/rescue-mobile', 'button'),el('a', { href: '/_emdash/admin' }, 'Về quản trị EmDash'),el('small',{},'Vinh Quang Motors')));
const statusOptions = [['', 'Tất cả trạng thái'], ...['new', 'received', 'awaiting_quote', 'awaiting_assignment', 'assigned', 'ready', 'en_route', 'arrived', 'in_service', 'completed', 'cancelled'].map(s => [s, labels[s]])];
function requestList(items, msg, onChange, onSelect) {
    return items.length ? el('div',{class:'rq-list'},items.map(r=>{
        const destination=`${base}/requests/${r.id}`;
        const actions=el('div',{class:'rq-request-actions'});
        if(r.status==='new'&&msg) actions.append(action('Tiếp nhận',msg,async()=>{await api(`${staffApi}/requests/${r.id}/receive`,'POST',{});setNotice(msg,'Đã tiếp nhận yêu cầu.','success');await onChange?.();},'green'));
        else actions.append(link('Xem chi tiết',destination,'button'));
        if(!isTerminal(r.status)){
            if(onSelect)actions.append(button('Theo dõi',()=>onSelect(r.id)));
            actions.append(el('a',{href:directions(r.latitude,r.longitude),target:'_blank',rel:'noopener noreferrer',class:'rq-button'},rescueIcon('pin'),'Chỉ đường'));
            if(r.phone)actions.append(phoneLink(r.phone,'Gọi khách'));
        }
        return el('article',{class:'rq-list-item','data-status':r.status},row(link(r.code,destination),status(r.status),r.outside_area!==0?el('span',{class:'rq-status','data-status':'awaiting_assignment'},r.outside_area===1?'Ngoài vùng':'Chưa phân loại vùng'):null),el('strong',{},r.incident_label||r.incident),row(rescueIcon('pin'),p(r.address||'Chưa có địa chỉ','rq-muted')),row(el('small',{},formatTime(r.created_at)),r.phone?el('small',{},r.phone):null),actions);
    })) : emptyState('Chưa có yêu cầu','Các yêu cầu phù hợp sẽ xuất hiện tại đây');
}
async function makeMap(container, msg) { try {
    return (await import('./map.mjs')).buildMap(container, { onError: () => setNotice(msg, 'Bản đồ tạm thời không khả dụng.', 'error') });
}
catch {
    container.replaceChildren(p('Không thể tải bản đồ.', 'rq-notice'));
    return null;
} }
async function liveMap(section,msg,compact=false){
    const mapNode=el('div',{class:`rq-map ${compact?'':'rq-map-large'}`,'aria-label':'Bản đồ điều phối trực tuyến'}), mapMsg=notice(), detail=el('div',{class:'rq-map-detail rq-stack'});
    const legend=el('div',{class:'rq-legend'},...[["#bf2534","Yêu cầu mới"],["#b45309","Chờ phân công"],["#2563eb","Đang xử lý"],["#15803d","Hoàn thành"],["#64748b","GPS mất tín hiệu / tạm dừng"]].map(([color,text])=>el('span',{},el('i',{style:{background:color}}),text)));
    section.append(mapNode,legend,mapMsg,detail);
    const map=await makeMap(mapNode,mapMsg);if(compact)section.append(p('Bản đồ mặc định chỉ hiển thị yêu cầu đang hoạt động; chọn Hoàn thành để xem hồ sơ còn vị trí.','rq-muted'));
    let fit=true,selected=null,current=[],detailStamp='',selectionVersion=0,refreshVersion=0,page=1,filter='',thresholds={slow:30000,stale:60000};const count=el('small'),prev=button('Trang trước',()=>{if(page>1){page--;fit=true;void refresh();}}),next=button('Trang sau',()=>{page++;fit=true;void refresh();});section.insertBefore(row(prev,count,next),detail);
    async function select(id){
        selected=id;const r=current.find(x=>x.id===id);if(!r)return;
        const age=r.vehicle_recorded_at?Date.now()-r.vehicle_recorded_at:null;const gpsState=r.gps_paused_at?'paused':age===null?'none':age>thresholds.stale?'stale':age>thresholds.slow?'slow':'live';const stamp=JSON.stringify([id,r.status,r.team_name,r.vehicle_recorded_at,r.eta_minutes,gpsState]);if(stamp===detailStamp)return;detailStamp=stamp;
        const version=++selectionVersion;
        const actions=row(link('Chi tiết yêu cầu',`${base}/requests/${id}`,'button'),el('a',{href:directions(r.latitude,r.longitude),target:'_blank',rel:'noopener noreferrer',class:'rq-button'},rescueIcon('pin'),'Google Maps'));
        if(r.status==='new')actions.prepend(action('Tiếp nhận',msg,async()=>{await api(`${staffApi}/requests/${id}/receive`,'POST',{});detailStamp='';await refresh();},'green'));
        detail.replaceChildren(row(link(r.code,`${base}/requests/${id}`),status(r.status)),el('strong',{},r.incident_label||r.incident),p(`${r.latitude.toFixed(6)}, ${r.longitude.toFixed(6)}`,'rq-muted'),p(r.team_name||'Chưa phân công đội','rq-muted'),p(r.gps_paused_at?`GPS đã tạm dừng${r.vehicle_recorded_at?' · '+formatTime(r.vehicle_recorded_at):''}`:r.vehicle_recorded_at?`${gpsState==='stale'?'Mất tín hiệu · vị trí cuối':gpsState==='slow'?'Cập nhật chậm':'GPS cập nhật'} ${formatTime(r.vehicle_recorded_at)}`:'Chưa có GPS xe','rq-muted'),actions);
        try{const d=await api(`${staffApi}/requests/${id}`);if(version!==selectionVersion||selected!==id)return;detail.insertBefore(p(d.request.address||'Chưa có địa chỉ','rq-muted'),actions);if(d.request.phone)actions.append(phoneLink(d.request.phone,'Gọi khách'));if(d.attachments?.length)detail.append(imageList(d.attachments,`${staffApi}/requests/${id}/attachments`));}catch(e){if(version===selectionVersion)setNotice(mapMsg,e.message,'error');}
    }
    async function refresh(){try{
        const revision=++refreshVersion;const result=await api(`${staffApi}/operations-map?${new URLSearchParams({page:String(page),status:filter})}`);if(revision!==refreshVersion)return;current=result.items;thresholds=result.gpsThresholds||thresholds;const pages=Math.max(1,Math.ceil(result.total/result.pageSize));if(page>pages){page=pages;return refresh();}count.textContent=`Trang ${page}/${pages} · ${result.total} yêu cầu`;prev.disabled=page===1;next.disabled=page>=pages;
        const points=current.flatMap(r=>[{id:r.id,latitude:r.latitude,longitude:r.longitude,label:r.code+' '+(labels[r.status]||r.status),color:r.status==='new'?'#bf2534':r.status==='completed'?'#15803d':r.status==='awaiting_assignment'?'#b45309':'#2563eb',click:()=>void select(r.id)},...(r.vehicle_latitude==null?[]:[{id:'vehicle-'+r.assignment_id,latitude:r.vehicle_latitude,longitude:r.vehicle_longitude,label:r.team_name||'Xe cứu hộ',vehicle:true,stale:!!r.gps_paused_at||Date.now()-r.vehicle_recorded_at>thresholds.stale,click:()=>void select(r.id)}])]);
        map?.setMarkers(points,fit);if(points.length)fit=false;
        if(selected&&current.some(x=>x.id===selected)){// Include stale state so the display changes even when the last GPS timestamp does not.
            await select(selected);
        }else if(current.length){selected=null;detailStamp='';await select(current[0].id);}
        else{selected=null;selectionVersion++;detailStamp='';detail.replaceChildren(p('Không có yêu cầu phù hợp.','rq-muted'));}
    }catch(e){setNotice(msg,e.message,'error');}}
    await refresh();poll(refresh);return {filter:async value=>{filter=value;page=1;fit=true;detailStamp='';await refresh();},select:async id=>{const r=current.find(x=>x.id===id);if(!r)return;map?.center(r.latitude,r.longitude);await select(id);}};
}
async function overview(work,msg){
    const kpis=el('div',{class:'rq-kpis'}),list=el('div',{class:'rq-stack rq-overview-list'}),map=card(row(h('Bản đồ điều phối'),link('Mở bản đồ',base+'/map')));map.classList.add('rq-overview-map');
    const filters=el('div',{class:'rq-filterbar','aria-label':'Lọc yêu cầu cứu hộ'});let selected='',last='',mapControl=null;
    for(const [value,label] of [['','Tất cả'],['new','Mới'],['active','Đang xử lý'],['completed','Hoàn thành']]){const b=button(label,()=>{selected=value;last='';for(const n of filters.children)n.setAttribute('aria-pressed',String(n===b));void refresh();void mapControl?.filter(value);});b.setAttribute('aria-pressed',String(value===''));filters.append(b);}
    work.append(kpis,el('div',{class:'rq-split rq-overview'},card(row(h('Yêu cầu mới nhất'),link('Xem tất cả',base+'/requests')),filters,list),map));
    async function refresh(){try{const [a,b]=await Promise.all([api(`${staffApi}/overview`),api(`${staffApi}/requests?status=${encodeURIComponent(selected)}`)]);const counts=Object.fromEntries(a.counts.map(x=>[x.status,x.total]));const active=Object.entries(counts).filter(([key])=>!['new','completed','cancelled'].includes(key)).reduce((sum,[,v])=>sum+v,0);
        for(const [i,value] of ['', 'new','active','completed'].entries()){const n=value===''?Object.values(counts).reduce((a,b)=>a+b,0):value==='active'?active:counts[value]||0;const name=['Tất cả','Mới','Đang xử lý','Hoàn thành'][i];filters.children[i].textContent=`${name} (${n})`;}const k=[['Yêu cầu mới',counts.new||0,'bell','red'],['Đang xử lý',active,'truck','blue'],['Hoàn thành hôm nay',a.completedToday||0,'check','green'],['Phản hồi TB',a.responseMinutes==null?'—':`${a.responseMinutes.toFixed(1)} phút`,'clock','blue'],['Đội khả dụng',a.available,'people','green']];
        kpis.replaceChildren(...k.map(([title,n,icon,tone])=>el('section',{class:'rq-kpi'},el('small',{},title),el('strong',{},n))));
        const stamp=JSON.stringify([selected,b.items]);if(stamp!==last){last=stamp;list.replaceChildren(requestList(b.items.slice(0,8),msg,refresh,id=>mapControl?.select(id)));}
    }catch(e){setNotice(msg,e.message,'error');}}
    await refresh();mapControl=await liveMap(map,msg,true);await mapControl.filter(selected);poll(refresh);
}
async function requests(work, msg, history = false) { let page = 1; const [qLabel, q] = field('Tìm mã, số điện thoại hoặc địa chỉ', { type: 'search', maxlength: 100 }); const select = selector(history ? [['history','Tất cả lịch sử'],['completed', 'Hoàn thành'], ['cancelled', 'Đã hủy']] : statusOptions); const list = el('div'), pageLabel = el('span'); const prev = button('Trang trước', () => { if (page > 1) {
    page--;
    void refresh();
} }), next = button('Trang sau', () => { page++; void refresh(); }); const form = el('form', { class: 'rq-grid' }, qLabel, el('label', {}, 'Trạng thái', select), el('button', { type: 'submit' }, 'Lọc yêu cầu')); form.addEventListener('submit', e => { e.preventDefault(); page = 1; void refresh(); }); work.append(card(form), card(list, row(prev, pageLabel, next))); let last = ''; const refresh = async () => { try {
    const data = await api(`${staffApi}/requests?${new URLSearchParams({ q: q.value, status: select.value, page: String(page) })}`);
    const key = JSON.stringify([page, data.items]);
    if (key !== last) {
        last = key;
        list.replaceChildren(requestList(data.items,msg,refresh));
    }
    pageLabel.textContent = `Trang ${page}/${Math.max(1,Math.ceil(data.total/data.pageSize))} · ${data.total} yêu cầu`;
    prev.disabled = page === 1;
    next.disabled = page*data.pageSize>=data.total;
}
catch (e) {
    setNotice(msg, e.message, 'error');
} }; await refresh(); if (!history)
    poll(refresh); }
function quoteEditor(msg, submitQuote) { const box = el('div', { class: 'rq-stack' }), items = el('div', { class: 'rq-stack' }); const add = (desc = '', amount = '') => { const [dLabel, d] = field('Khoản phí', { required: true, maxlength: 200, value: desc }); const [aLabel, a] = field('VNĐ', { type: 'number', min: 0, max: 1000000000, step: 1, required: true, value: amount }); const line = el('div', { class: 'rq-quote-row' }, dLabel, aLabel, el('button',{type:'button',class:'rq-danger','aria-label':'Xóa khoản phí',on:{click:()=>line.remove()}},'×')); line.getValues = () => ({ description: d.value, amount: Number(a.value) }); line.valid = () => d.reportValidity() && a.reportValidity(); items.append(line); }; add(); const [noteLabel, note] = field('Ghi chú báo giá', { maxlength: 1000 }, 'textarea'); box.append(items, button('Thêm khoản phí', () => { if (items.children.length < 30)
    add(); }), noteLabel, action('Gửi báo giá', msg, async () => { if (!items.children.length || ![...items.children].every(x => x.valid()))
    throw new Error('Nhập ít nhất một khoản phí hợp lệ.'); const rows = [...items.children].map(x => x.getValues()); if (!confirmAction(`Gửi báo giá tổng ${money(rows.reduce((n, x) => n + x.amount, 0))}?`))
    return; await submitQuote({ items: rows, note: note.value }); }, 'primary')); return box; }
async function detail(work, msg, id, actor) {
    const container = el('div', { class: 'rq-stack' });
    work.append(link('← Danh sách yêu cầu', base + '/requests'), container);
    let data;
    let last = '', issuedLink='';
    const path = `${staffApi}/requests/${encodeURIComponent(id)}`;
    async function act(endpoint, body) { await api(`${path}/${endpoint}`, 'POST', body); setNotice(msg, 'Đã cập nhật thành công.', 'success'); last = ''; await refresh(); }
    async function render(d) {
        data = d;
        const r = d.request;
        const historyParts=await Promise.all(['quotations','assignments','payments'].map(name=>api(`${path}/${name}`)));const [quotes,assignHistory,payments]=historyParts.map(x=>x.items);
        const details = card(row(h(r.code, 1), status(r.status), r.outside_area !== 0 ? p(r.outside_area === 1 ? 'Ngoài vùng phục vụ' : 'Chưa cấu hình vùng phục vụ', 'rq-safe') : null), h(r.incident_label || r.incident), p(r.address || `${r.latitude}, ${r.longitude}`), p(`Khách: ${r.phone || 'Đã ẩn danh'}`), p(`Xe: ${r.vehicle || '—'} · Biển số: ${r.plate || '—'}`), r.description ? p(r.description) : null, row(phoneLink(r.phone, 'Gọi khách'), el('a', { href: directions(r.latitude, r.longitude), target: '_blank', rel: 'noopener noreferrer', class: 'rq-button' }, 'Chỉ đường')), p(`Tạo: ${formatTime(r.created_at)}`, 'rq-muted'), r.result ? p(`Kết quả: ${r.result}`) : null);
        if (r.status === 'new')
            details.append(action('Tiếp nhận yêu cầu', msg, () => act('receive', {}), 'green'));
        if (!isTerminal(r.status))
            details.append(action('Hủy yêu cầu', msg, async () => { if (confirmAction('Xác nhận hủy yêu cầu?'))
                await act('transitions', { status: 'cancelled' }); }, 'danger'));
        const q = card(h('Báo giá cứu hộ'), quoteView(d.quote));
        if (r.status !== 'new' && !isTerminal(r.status)) {
            const edit = el('details', {}, el('summary', {}, d.quote ? 'Tạo phiên bản báo giá mới' : 'Tạo báo giá'));
            edit.append(quoteEditor(msg, b => act('quotations', b)));
            q.append(edit);
        }
        const assignments = card(h('Điều phối đội cứu hộ'));
        if (d.assignment)
            assignments.append(p(`${d.assignment.team_name} · ${labels[d.assignment.status] || d.assignment.status}`), phoneLink(d.assignment.team_phone, 'Gọi đội'));
        if (r.status === 'awaiting_assignment') {
            const candidates = el('div', { class: 'rq-list' }, p('Đang tìm đội khả dụng…'));
            assignments.append(candidates);
            try {
                const teams = (await api(`${path}/team-suggestions`)).items;
                candidates.replaceChildren(...(teams.length ? teams.map((t,i) => card(row(h(`${i+1}. ${t.name}`, 3), p(`${t.distance.toFixed(1)} km đường chim bay`, 'rq-muted')), p(t.origin==='returning'?`Đang về gara · GPS ${formatTime(t.locationRecordedAt)}`:t.origin==='garage'?'Xuất phát từ gara':'Tọa độ chờ của đội · cần cấu hình gara','rq-muted'),p(t.vehicle || 'Chưa nhập phương tiện', 'rq-muted'), action('Phân công đội này', msg, async () => { if (confirmAction(`Phân công ${t.name}?`))
                    await act('assignments', { teamId: t.id }); }, 'green'))) : [p('Chưa có đội khả dụng. Yêu cầu đang chờ.', 'rq-safe')]));
            }
            catch (e) {
                candidates.replaceChildren(notice(e.message, 'error'));
            }
        }
        if (d.assignment && !isTerminal(r.status)) {
            const [reasonLabel, reason] = field('Lý do điều phối lại', { maxlength: 500 });
            assignments.append(el('details', {}, el('summary', {}, 'Thay đổi đội cứu hộ'), stack(reasonLabel, action('Điều phối lại', msg, async () => { if (!reason.value.trim())
                throw new Error('Nhập lý do.'); if (confirmAction('Thu hồi nhiệm vụ của đội hiện tại?'))
                await act('reassign', { reason: reason.value }); }, 'danger'))));
        }
        const payment = card(h('Ghi nhận thanh toán'), p(`Đã ghi nhận: ${money(d.payment)}`),p(d.paymentStatus==='paid'?'Đã thanh toán đủ':d.paymentStatus==='partially_paid'?'Đã thanh toán một phần':'Chưa thanh toán','rq-muted'));
        if (d.quote?.status === 'accepted' && d.payment < d.quote.total && r.status !== 'cancelled') {
            const [amtLabel, amt] = field('Số tiền VNĐ', { type: 'number', min: 1, max: d.quote.total - d.payment, step: 1, value: d.quote.total - d.payment });
            const method = selector([['cash', 'Tiền mặt'], ['transfer', 'Chuyển khoản']]);
            let paymentKey = crypto.randomUUID();
            payment.append(amtLabel, el('label', {}, 'Phương thức', method), action('Ghi nhận thanh toán', msg, async () => { if (!amt.reportValidity())
                return; if (confirmAction(`Ghi nhận ${money(amt.value)}?`)) {
                await act('payments', { amount: Number(amt.value), method: method.value, key: paymentKey });
                paymentKey = crypto.randomUUID();
            } }, 'green'));
        }
        const paymentHistory=card(h('Lịch sử thanh toán'), payments.length?table(['Thời gian','Số tiền','Phương thức','Trạng thái','Thao tác'],payments.map(item=>[formatTime(item.created_at),money(item.amount),item.method==='cash'?'Tiền mặt':'Chuyển khoản',item.voided_at?stack(p('Đã điều chỉnh'),p(item.void_reason||'—','rq-muted')):'Có hiệu lực',actor.role==='admin'&&!item.voided_at&&!r.anonymized_at?action('Điều chỉnh',msg,async()=>{const reason=window.prompt('Lý do hủy khoản ghi nhận sai');if(reason?.trim()&&confirmAction('Hủy hiệu lực khoản ghi nhận này? Không thực hiện hoàn tiền tự động.'))await act('void-payment',{paymentId:item.id,reason});},'danger'):'—'])):p('Chưa ghi nhận thanh toán.','rq-muted'));const quoteHistory=card(h('Lịch sử báo giá'),...(quotes.length?quotes.map(q=>el('details',{},el('summary',{},`Phiên bản ${q.version} · ${labels[q.status]||q.status} · ${money(q.total)}`),quoteView(q))):[p('Chưa có báo giá.','rq-muted')]));const assignmentHistory=card(h('Lịch sử phân công'),assignHistory.length?table(['Đội','Trạng thái','Thời gian','Lý do'],assignHistory.map(a=>[a.team_name,labels[a.status]||a.status,formatTime(a.created_at),a.reason||'—'])):p('Chưa có phân công.','rq-muted'));
        const policy = actor.role === 'admin' ? card(h('Quản trị dữ liệu'), action('Cấp lại link theo dõi',msg,async()=>{if(!confirmAction('Đã xác minh khách hàng qua số điện thoại liên hệ đã lưu? Link cũ sẽ bị thu hồi.'))return;const result=await api(`${path}/reissue-tracking`,'POST',{verified:true});issuedLink=new URL(result.link,location.origin).href;last='';await refresh();setNotice(msg,'Đã cấp lại link. Chỉ gửi cho khách đã xác minh.','success');},'primary'), action('Thu hồi link theo dõi', msg, async () => { if (confirmAction('Khách hàng sẽ không thể dùng link hiện tại. Tiếp tục?'))
            {issuedLink='';await act('revoke-tracking', {});} }, 'danger'), action(r.legal_hold ? 'Bỏ giữ hồ sơ' : 'Giữ hồ sơ theo nghĩa vụ lưu trữ', msg, () => act('legal-hold', { hold: !r.legal_hold }))) : null;
        if(policy&&issuedLink)policy.append(el('input',{type:'text',value:issuedLink,readonly:true,'aria-label':'Link theo dõi mới'}),action('Sao chép link mới',msg,async()=>{await navigator.clipboard.writeText(issuedLink);setNotice(msg,'Đã sao chép link.','success');}));
        container.replaceChildren(el('div', { class: 'rq-split' }, stack(details, q, quoteHistory, payment, paymentHistory, policy), stack(assignments, assignmentHistory, card(h('Ảnh hiện trường'), imageList(d.attachments, `${path}/attachments`)), card(h('Lịch sử xử lý'), timeline(d.history)))));
    }
    async function refresh() { try {
        const d = await api(path);
        const stamp = JSON.stringify([d.request.version, d.quote, d.assignment, d.payment, d.attachments, d.request.legal_hold]);
        if (stamp !== last) {
            if (document.activeElement?.matches('input,textarea,select') && last)
                return;
            last = stamp;
            await render(d);
        }
    }
    catch (e) {
        setNotice(msg, e.message, 'error');
    } }
    await refresh();
    poll(refresh);
}
async function teamsScreen(work, msg, actor) {
    const list = el('div', { class: 'rq-stack' }), editor = el('div', { class: 'rq-stack' });
    work.append(el('div',{class:'rq-team-layout'},card(h('Thông tin đội cứu hộ'),p('Tạo đội mới hoặc chọn một đội để chỉnh sửa','rq-muted'),editor),card(h('Danh sách đội'),list)));
    let selected = null, garage = {};
    function edit(team) { selected = team; const [nameLabel, name] = field('Tên đội', { required: true, maxlength: 100, value: team?.name || '' }); const [vehicleLabel, vehicle] = field('Phương tiện', { maxlength: 100, value: team?.vehicle || '' }); const [phoneLabel, phone] = field('Điện thoại', { type: 'tel', maxlength: 24, value: team?.phone || '' }); const [latLabel, lat] = field('Vĩ độ vị trí chờ', { type: 'number', min: -90, max: 90, step: 'any', required: true, value: team?.latitude ?? garage.latitude ?? '' }); const [lonLabel, lon] = field('Kinh độ vị trí chờ', { type: 'number', min: -180, max: 180, step: 'any', required: true, value: team?.longitude ?? garage.longitude ?? '' }); const available = el('input', { type: 'checkbox', checked: team ? !!team.available : true, id:'rq-team-available' }); editor.replaceChildren(nameLabel, el('div', { class: 'rq-grid' }, vehicleLabel, phoneLabel, latLabel, lonLabel), row(available, el('label', {for:'rq-team-available'}, 'Đội đang khả dụng')), row(action(team ? 'Lưu đội' : 'Tạo đội', msg, async () => { if (![name, lat, lon].every(x => x.reportValidity()))
        return; await api(`${staffApi}/teams${team ? '/' + team.id : ''}`, team ? 'PATCH' : 'POST', { name: name.value, vehicle: vehicle.value, phone: phone.value, latitude: Number(lat.value), longitude: Number(lon.value), available: available.checked }); setNotice(msg, 'Đã lưu đội.', 'success'); edit(null); await refresh(); }, 'primary'), team ? button('Tạo đội mới', () => edit(null)) : null)); if (team && ['admin','dispatcher'].includes(actor.role)) {
        const memberBox = el('div', { class: 'rq-stack' });
        const [memberLabel, member] = field('ID tài khoản EmDash đã cấp quyền cứu hộ', { maxlength: 100 });
        editor.append(card(h('Thành viên đội'), memberBox, memberLabel, action('Thêm thành viên', msg, async () => { await api(`${staffApi}/teams/${team.id}/members`, 'POST', { userId: member.value.trim() }); member.value = ''; await getMembers(); }, 'green')));
        async function getMembers() { const r = await api(`${staffApi}/teams/${team.id}/members`); memberBox.replaceChildren(...(r.items.length ? r.items.map(m => row(p(`${m.user_id} · ${m.role}${m.can_staff ? ' + nhân viên' : ''}`), action('Gỡ', msg, async () => { if (confirmAction('Gỡ thành viên khỏi đội?')) {
            await api(`${staffApi}/teams/${team.id}/members`, 'DELETE', { userId: m.user_id });
            await getMembers();
        } }, 'danger'))) : [p('Chưa có thành viên.', 'rq-muted')])); }
        void getMembers().catch(e => setNotice(msg, e.message, 'error'));
    } }
    async function refresh() { const data = await api(`${staffApi}/teams`); garage = data.garage || {}; list.replaceChildren(...(data.items.length ? data.items.map(t => card(row(h(t.name), status(t.busy ? 'active' : t.available ? 'available' : 'offline')), p(`${t.vehicle || '—'} · ${t.phone || '—'}`, 'rq-muted'), p(`${t.latitude}, ${t.longitude}`, 'rq-muted'), button('Chỉnh sửa đội', () => edit(t)))) : [p('Chưa có đội cứu hộ.', 'rq-muted')])); }
    await refresh();
    edit(null);
}
async function reportsScreen(work, msg) {
    const [fromLabel, from] = field('Từ ngày', { type: 'date' }), [toLabel, to] = field('Đến ngày', { type: 'date' });
    const teams = (await api(`${staffApi}/teams`)).items, config = await api('/api/rescue/config').catch(() => ({ incidents: {} }));
    const team = selector([['', 'Tất cả đội'], ...teams.map(t => [t.id, t.name])]), incident = selector([['', 'Tất cả sự cố'], ...Object.entries(config.incidents)]), st = selector(statusOptions);
    const data = el('div', { class: 'rq-stack' });
    function query() { return new URLSearchParams({ from: from.value, to: to.value, team: team.value, incident: incident.value, status: st.value }).toString(); }
    const form = el('form', { class: 'rq-grid' }, fromLabel, toLabel, el('label', {}, 'Đội', team), el('label', {}, 'Sự cố', incident), el('label', {}, 'Trạng thái', st), el('button', { type: 'submit', class: 'rq-primary' }, 'Xem báo cáo'));
    form.addEventListener('submit', e => { e.preventDefault(); void refresh(); });
    work.append(card(form, button('Xuất CSV', () => { location.assign(`${staffApi}/reports/export?${query()}`); })), data);
    async function refresh() { try {
        const r = await api(`${staffApi}/reports?${query()}`);
        const s = r.summary, kpis = [['Tổng yêu cầu', s.total], ['Hoàn thành', `${(r.completionRate * 100).toFixed(1)}%`], ['Hủy', `${(r.cancellationRate * 100).toFixed(1)}%`], ['Phản hồi TB', s.response_minutes == null ? '—' : s.response_minutes.toFixed(1) + ' phút'], ['Doanh thu', money(r.revenue)]];
        const max = Math.max(1, ...r.breakdown.map(x => x.total));
        data.replaceChildren(el('div', { class: 'rq-kpis' }, kpis.map(([t, n]) => el('div', { class: 'rq-kpi' }, el('small', {}, t), el('strong', {}, n)))), card(h('Thống kê loại sự cố'), p(`Thời gian xử lý trung bình: ${s.duration_minutes == null ? '—' : s.duration_minutes.toFixed(1) + ' phút'}`, 'rq-muted'), ...r.breakdown.map(x => el('div', { class: 'rq-chart-row' }, p(x.label), el('div', { class: 'rq-chart-track' }, el('div', { class: 'rq-chart-fill', style: { width: `${x.total / max * 100}%` } })), el('strong', {}, x.total)))), card(h('Xu hướng yêu cầu theo ngày'),...(r.trend?.length?r.trend.map(x=>el('div',{class:'rq-chart-row'},p(x.day),el('div',{class:'rq-chart-track'},el('div',{class:'rq-chart-fill',style:{width:`${x.total/Math.max(1,...r.trend.map(y=>y.total))*100}%`}})),el('strong',{},x.total))):[p('Chưa có dữ liệu.','rq-muted')])),card(h('Hiệu suất đội'),p('Hiệu suất theo ngày tạo yêu cầu, doanh thu theo ngày ghi nhận khoản thu. Khoản đã điều chỉnh không tính vào doanh thu.','rq-muted'),p(`Doanh thu chưa quy về đội: ${money(r.unassignedRevenue)}`,'rq-muted'),table(['Đội', 'Tổng nhiệm vụ', 'Hoàn thành', 'Xử lý TB','Doanh thu'], r.teams.map(t => [t.name, t.total, t.completed, t.duration_minutes == null ? '—' : t.duration_minutes.toFixed(1) + ' phút',money(t.revenue)]))));
        setNotice(msg, '');
    }
    catch (e) {
        setNotice(msg, e.message, 'error');
    } }
    await refresh();
}
async function settingsScreen(work, msg) {
    const initial = await api(`${staffApi}/settings`), config = initial.settings;
    const settingsFields = {};
    const fields = [];
    for (const [key, label] of Object.entries({ hotline: 'Hotline cứu hộ', alert_minutes: 'Cảnh báo sau (phút)', repeat_minutes: 'Nhắc lại (phút)', gps_retention_days: 'Lưu GPS (ngày)', tracking_retention_days: 'Hiệu lực link sau kết thúc (ngày)', pii_retention_months: 'Lưu dữ liệu cá nhân (tháng)', garage_latitude: 'Vĩ độ gara', garage_longitude: 'Kinh độ gara',gps_slow_seconds:'GPS cập nhật chậm (giây)',gps_stale_seconds:'GPS mất tín hiệu (giây)' })) {
        const [l, input] = field(label, { type: key === 'hotline' ? 'tel' : 'number', step: key.startsWith('garage_') ? 'any' : 1, value: config[key] });
        settingsFields[key] = input;
        fields.push(l);
    }
    for (const [k, label] of Object.entries({ accepting: 'Bật tiếp nhận cứu hộ', sound: 'Bật cảnh báo âm thanh', push: 'Bật Web Push' })) {
        const input = el('input', { type: 'checkbox', checked: config[k] === 'true' });
        settingsFields[k] = input;
        fields.push(el('label', { class: 'rq-row' }, input, label));
    }
    work.append(card(h('Vận hành và chính sách dữ liệu'), el('div', { class: 'rq-grid' }, fields), action('Lưu cấu hình', msg, async () => { const data = Object.fromEntries(Object.entries(settingsFields).map(([k, x]) => [k, x.type === 'checkbox' ? x.checked : x.type === 'number' ? (k.startsWith('garage_')&&x.value.trim()===''?null:Number(x.value)) : x.value])); await api(`${staffApi}/settings`, 'PATCH', data); setNotice(msg, 'Đã lưu cấu hình.', 'success'); }, 'primary')));
    const incidents = el('div', { class: 'rq-stack' }), [codeLabel, code] = field('Mã loại sự cố', { maxlength: 40 }), [labelLabel, label] = field('Tên hiển thị', { maxlength: 100 }), [orderLabel, order] = field('Thứ tự', { type: 'number', step: 1, value: 0 }), enabled = el('input', { type: 'checkbox', checked: true });
    work.append(card(h('Danh mục sự cố'), incidents, el('div', { class: 'rq-grid' }, codeLabel, labelLabel, orderLabel), el('label', { class: 'rq-row' }, enabled, 'Đang sử dụng'), action('Lưu loại sự cố', msg, async () => { await api(`${staffApi}/settings/incidents`, 'POST', { code: code.value, label: label.value, sortOrder: Number(order.value), enabled: enabled.checked }); await refresh(); }, 'primary')));
    const areas = el('div', { class: 'rq-stack' }), [areaLabel, area] = field('Tên khu vực', { maxlength: 100 }), bounds = {};
    const labelsArea = { minLat: 'Vĩ độ nhỏ nhất', maxLat: 'Vĩ độ lớn nhất', minLon: 'Kinh độ nhỏ nhất', maxLon: 'Kinh độ lớn nhất' };
    const areaFields = Object.entries(labelsArea).map(([key, title]) => { const [l, input] = field(title, { type: 'number', step: 'any' }); bounds[key] = input; return l; });
    let areaId = null;const [polygonLabel,polygon]=field('Đa giác tùy chọn (JSON [kinh độ,vĩ độ])',{rows:4,placeholder:'[[105.8,21.0],[105.9,21.0],[105.9,21.1]]'},'textarea');
    work.append(card(h('Khu vực phục vụ'), p('Khai báo vùng hình chữ nhật hoặc đa giác với các đỉnh nằm trong giới hạn tọa độ; yêu cầu ngoài vùng vẫn được tiếp nhận và gắn cảnh báo. Nếu chưa khai báo vùng, hệ thống không thể phân loại ngoài vùng.', 'rq-muted'), areas, areaLabel, el('div', { class: 'rq-grid' }, areaFields),polygonLabel,row(action('Lưu khu vực', msg, async () => { const v = Object.fromEntries(Object.entries(bounds).map(([k, x]) => [k, x.value === '' ? NaN : Number(x.value)])); if (Object.values(v).some(x => !Number.isFinite(x)))
        throw new Error('Nhập đủ giới hạn tọa độ.'); await api(`${staffApi}/settings/areas`, 'POST', { id: areaId, name: area.value, ...v,polygon:polygon.value.trim()?JSON.parse(polygon.value):null }); areaId = null; area.value = '';polygon.value=''; await refresh(); }, 'primary'), button('Tạo khu vực mới', () => { areaId = null; area.value = '';polygon.value=''; Object.values(bounds).forEach(x => x.value = ''); }))));
    const roles = el('div', { class: 'rq-list' }), [userLabel, user] = field('ID tài khoản EmDash', { maxlength: 100 }), role = selector([['staff', 'Nhân viên cứu hộ'], ['dispatcher', 'Điều phối viên'], ['admin', 'Quản trị viên']]);
    const canStaff = el('input', {type:'checkbox'});
    work.append(card(h('Phân quyền cứu hộ'), p('Sử dụng ID của tài khoản đã tồn tại trong EmDash; quyền cứu hộ không thay đổi quyền CMS.', 'rq-muted'), roles, userLabel, el('label', {}, 'Vai trò chính', role), el('label', {}, canStaff, ' Kiêm nhân viên cứu hộ (quản trị / điều phối)'), action('Lưu vai trò', msg, async () => { await api(`${staffApi}/roles`, 'POST', { userId: user.value.trim(), role: role.value, canStaff: canStaff.checked }); await refresh(); }, 'primary')));
    async function refresh() { const [d, r] = await Promise.all([api(`${staffApi}/settings`), api(`${staffApi}/roles`)]); incidents.replaceChildren(...d.incidents.map(x => row(p(`${x.label} (${x.code}) · ${x.enabled ? 'Bật' : 'Tắt'}`), button('Sửa', () => { code.value = x.code; label.value = x.label; order.value = x.sort_order; enabled.checked = !!x.enabled; })))); areas.replaceChildren(...d.areas.map(x => row(p(x.name), button('Sửa', () => { areaId = x.id; area.value = x.name; bounds.minLat.value = x.min_lat; bounds.maxLat.value = x.max_lat; bounds.minLon.value = x.min_lon; bounds.maxLon.value = x.max_lon;polygon.value=x.polygon_json||''; }), action('Xóa vùng', msg, async () => { if (confirmAction('Xóa cấu hình khu vực này?')) {
        await api(`${staffApi}/settings/areas/${x.id}`, 'DELETE', {});
        await refresh();
    } }, 'danger')))); roles.replaceChildren(...r.items.map(x => row(p(`${x.user_id} · ${x.role}${x.can_staff ? ' + nhân viên' : ''}`), button('Sửa', () => { user.value = x.user_id; role.value = x.role; canStaff.checked = !!x.can_staff; }), action('Thu hồi', msg, async () => { if (confirmAction('Thu hồi quyền cứu hộ và quyền nhiệm vụ của tài khoản này?')) {
        await api(`${staffApi}/roles`, 'DELETE', { userId: x.user_id });
        await refresh();
    } }, 'danger')))); }
    await refresh();
}
async function auditScreen(work){
    let page=1;const msg=notice(),[label,q]=field('Tìm thao tác, người thực hiện hoặc ID yêu cầu',{type:'search',maxlength:100}),content=el('div'),count=el('span');
    const prev=button('Trang trước',()=>{if(page>1){page--;void refresh();}}),next=button('Trang sau',()=>{page++;void refresh();});
    const form=el('form',{class:'rq-grid'},label,el('button',{type:'submit'},'Tìm kiếm'));form.addEventListener('submit',e=>{e.preventDefault();page=1;void refresh();});work.append(card(form,msg,content,row(prev,count,next)));
    async function refresh(){try{const data=await api(`${staffApi}/audit-logs?${new URLSearchParams({q:q.value,page:String(page)})}`);content.replaceChildren(table(['Thời gian','Yêu cầu','Thao tác','Người thực hiện','Thay đổi'],data.items.map(x=>[formatTime(x.created_at),x.request_id?link(x.request_id.slice(0,8),`${base}/requests/${x.request_id}`):'—',labels[x.action]||x.action,x.actor,x.before_json||x.after_json?el('details',{},el('summary',{},'Trước / sau'),el('pre',{},x.before_json||'—'),el('pre',{},x.after_json||'—')):'—'])));count.textContent=`Trang ${page}/${Math.max(1,Math.ceil(data.total/data.pageSize))} · ${data.total} sự kiện`;prev.disabled=page===1;next.disabled=page*data.pageSize>=data.total;setNotice(msg,'');}catch(e){setNotice(msg,e.message,'error');}}
    await refresh();
}
export async function managementScreen(root, resource, notifications) { const me = await api(`${staffApi}/me`); if (!['admin', 'dispatcher'].includes(me.actor.role)) {
    root.replaceChildren(el('div', { class: 'rq-container' }, notice('Bạn không có quyền quản lý cứu hộ.', 'error'), link('Mở nhiệm vụ cá nhân', '/staff/rescue-mobile', 'primary')));
    return;
} const section = resource?.split('/')[0] || '', id = resource?.split('/')[1]; const allowed = navItems.find(x => x[0] === section); if (!allowed)
    throw new Error('Không tìm thấy màn hình.'); const msg = notice(), work = el('section', { class: 'rq-workspace', id:'rq-workspace', 'data-section':section||'overview' }); root.replaceChildren(el('div', { class: 'rq-dashboard' }, nav(section, me.actor.role === 'admin'), work)); const head = el('header', { class: 'rq-page-header' }, stack(p('Cứu hộ / '+(id?'Chi tiết yêu cầu':allowed[1]),'rq-eyebrow'),h(id?'Chi tiết yêu cầu':allowed[1], 1), p(({'':'Tiếp nhận, phân công và theo dõi cứu hộ tại một nơi',requests:'Quản lý yêu cầu từ lúc tiếp nhận đến khi hoàn thành',map:'Theo dõi vị trí khách hàng và đội cứu hộ',teams:'Quản lý phương tiện, thành viên và trạng thái sẵn sàng',history:'Tra cứu những yêu cầu đã kết thúc',reports:'Theo dõi khối lượng công việc và hiệu suất đội',settings:'Thiết lập tiếp nhận, khu vực phục vụ và phân quyền',audit:'Theo dõi các thay đổi trong hệ thống cứu hộ'})[section], 'rq-muted'))); if (me.actor.canStaff) head.append(link('Nhiệm vụ của tôi', '/staff/rescue-mobile/', 'button')); work.append(head, msg);const menu=button('Điều hướng',()=>{const side=root.querySelector('.rq-sidebar');const open=side.classList.toggle('rq-nav-open');menu.setAttribute('aria-expanded',String(open));});menu.classList.add('rq-mobile-menu');menu.setAttribute('aria-expanded','false');menu.setAttribute('aria-controls','rq-management-sidebar');root.querySelector('.rq-sidebar').id='rq-management-sidebar';head.prepend(menu); await notifications(head, me, msg); if (section === '')
    await overview(work, msg);
else if (section === 'requests' && id)
    await detail(work, msg, id, me.actor);
else if (section === 'requests')
    await requests(work, msg);
else if (section === 'history')
    await requests(work, msg, true);
else if (section === 'map') {
    const map = card(h('Vị trí yêu cầu và xe cứu hộ'));const filter=selector([['','Đang hoạt động'],['new','Yêu cầu mới'],['active','Đang xử lý'],['completed','Hoàn thành']]);work.append(card(el('label',{},'Trạng thái yêu cầu',filter)),map);const controller=await liveMap(map,msg);filter.addEventListener('change',()=>void controller.filter(filter.value));
}
else if (section === 'teams')
    await teamsScreen(work, msg, me.actor);
else if (section === 'reports')
    await reportsScreen(work, msg);
else if (section === 'settings' && me.actor.role === 'admin')
    await settingsScreen(work, msg);
else if (section === 'audit' && me.actor.role === 'admin')
    await auditScreen(work);
else
    setNotice(msg, 'Bạn không có quyền truy cập màn hình này.', 'error'); }
