import { staffApi, el, p, h, card, row, stack, notice, setNotice, button, link, field, api, action, status, labels, phoneLink, imageList, formatTime, poll, compress, confirmAction, directions, money, rescueIcon, rescueBrand, emptyState } from './ui.mjs';
export async function staffScreen(root, notifications) {
    const me = await api(`${staffApi}/me`);
    if (!me.actor.canStaff) {
        root.replaceChildren(el('div', { class: 'rq-container' }, notice('Web Mobile dành cho tài khoản có vai trò nhân viên cứu hộ.'), link('Mở Dashboard quản lý', '/staff/rescue', 'primary')));
        return;
    }
    const base = el('div', { class: 'rq-container rq-staff-content' }), head = el('header', { class: 'rq-header' }, rescueBrand('Dành cho đội cứu hộ'),h('Nhiệm vụ cứu hộ',1)), msg = notice(), list = el('div', { class: 'rq-stack' }), detail = el('div', { class: 'rq-stack' });
    root.replaceChildren(head, base);
    const taskPanel=el('div',{class:'rq-staff-tasks'},card(h('Nhiệm vụ được giao'),list),detail),historyPanel=stack(),accountPanel=stack(),mapPanel=stack();
    const mapNode=el('div',{class:'rq-map rq-map-large','aria-label':'Bản đồ nhiệm vụ'}),mapMsg=notice(),mapInfo=el('div',{class:'rq-stack'});mapPanel.append(card(h('Vị trí cứu hộ'),mapNode,mapMsg,mapInfo));
    const historyList=el('div',{class:'rq-list'}),historyPage=el('small');historyPanel.append(card(h('Lịch sử nhiệm vụ'),historyList,historyPage));
    accountPanel.append(card(h('Tài khoản cứu hộ'),p(me.actor.role === 'staff' ? 'Vai trò: Nhân viên cứu hộ' : 'Vai trò: Quản lý kiêm nhân viên cứu hộ'),p(`Tài khoản EmDash: ${me.actor.id}`,'rq-muted'),p('Quản lý hồ sơ và mật khẩu tại EmDash. Cài đặt thông báo ở mục Thông báo phía trên.','rq-muted'),link('Mở tài khoản EmDash','/_emdash/admin','button')));
    const panels={tasks:taskPanel,map:mapPanel,history:historyPanel,account:accountPanel};
    const nav=el('nav',{class:'rq-staff-nav','aria-label':'Điều hướng nhân viên cứu hộ'});let tab='tasks',staffMap=null,taskData=null,historyCursor=1,historyTotal=0;
    async function show(name){tab=name;for(const [key,panel] of Object.entries(panels))panel.hidden=key!==name;for(const n of nav.children)n.setAttribute('aria-current',n.dataset.tab===name?'page':'false');if(name==='map'){if(!staffMap){try{staffMap=(await import('./map.mjs')).buildMap(mapNode,{onError:()=>setNotice(mapMsg,'Bản đồ chưa khả dụng.','error')});}catch(e){setNotice(mapMsg,'Bản đồ chưa tải được.','error');}}staffMap?.resize();refreshMap(true);}if(name==='history')await refreshHistory();}
    for(const [name,label,icon] of [['tasks','Nhiệm vụ','list'],['map','Bản đồ','pin'],['history','Lịch sử','clock'],['account','Tài khoản','people']]){const b=button(label,()=>void show(name));b.prepend(rescueIcon(icon));b.dataset.tab=name;b.setAttribute('aria-current',name==='tasks'?'page':'false');nav.append(b);}
    base.append(msg,taskPanel,mapPanel,historyPanel,accountPanel,nav);for(const panel of [mapPanel,historyPanel,accountPanel])panel.hidden=true;
    function refreshMap(fit=false){if(!taskData||taskData.request.anonymized_at){mapInfo.replaceChildren(p('Chọn nhiệm vụ có thông tin vị trí còn hiệu lực.','rq-muted'));staffMap?.setMarkers([]);return;}const {request:r,gps}=taskData;const pts=[{id:r.id,label:'Khách hàng',latitude:r.latitude,longitude:r.longitude}];if(gps)pts.push({id:'vehicle',label:'Xe cứu hộ',latitude:gps.latitude,longitude:gps.longitude,vehicle:true,stale:!!taskData.assignment?.gps_paused_at||Date.now()-gps.recorded_at>60000});staffMap?.setMarkers(pts,fit);mapInfo.replaceChildren(row(el('strong',{},r.code),status(r.status)),p(r.address||'Chưa có địa chỉ'),p(taskData.assignment?.gps_paused_at?'GPS đã tạm dừng':gps?`Vị trí xe cập nhật ${formatTime(gps.recorded_at)}`:'Chưa nhận vị trí xe','rq-muted'),el('a',{href:directions(r.latitude,r.longitude),class:'rq-button rq-primary',target:'_blank',rel:'noopener noreferrer'},'Chỉ đường Google Maps'));}
    const histPrev=button('Trang trước',()=>{if(historyCursor>1){historyCursor--;void refreshHistory();}}),histNext=button('Trang sau',()=>{historyCursor++;void refreshHistory();});historyPanel.append(row(histPrev,histNext));
    async function refreshHistory(){try{const data=await api(`${staffApi}/my-tasks?history=1&page=${historyCursor}`);historyTotal=data.total||0;historyList.replaceChildren(...(data.items.length?data.items.map(r=>card(row(el('strong',{},r.code),status(r.status)),p(r.incident_label||r.incident),p(`Kết thúc: ${formatTime(r.ended_at)}`,'rq-muted'),button('Xem chi tiết',()=>{if(activeGps&&activeGps!==r.assignment_id){setNotice(msg,'Hãy kết thúc hoặc tạm dừng chia sẻ nhiệm vụ hiện tại trước khi mở lịch sử.','error');return;}selected=r.assignment_id;lastDetail='';void show('tasks');void refreshDetail();}))):[emptyState('Chưa có lịch sử','Nhiệm vụ đã kết thúc sẽ được lưu tại đây','clock')]));const pages=Math.max(1,Math.ceil(historyTotal/(data.pageSize||30)));historyPage.textContent=`Trang ${historyCursor}/${pages} · ${historyTotal} nhiệm vụ`;histPrev.disabled=historyCursor<=1;histNext.disabled=historyCursor>=pages;}catch(e){setNotice(msg,e.message,'error');}}

    if (me.actor.role !== 'staff')
        base.append(link('Dashboard điều phối', '/staff/rescue', 'button'));
    await notifications(head, me, msg);
    let selected = null, lastList = '', lastDetail = '', activeGps = null, watch = null, timer = null, latestPosition = null, sending = false, gpsStatus = null;
    const stopGps = () => { clearInterval(timer); timer = null; activeGps = null; latestPosition = null; };
    window.addEventListener('pagehide', stopGps, { once: true });
    let acquiring = false, pausedAssignment=null;
    async function sendGps(assignment, pos) { if (activeGps !== assignment || document.hidden || sending)
        return; sending = true; try {
        await api(`${staffApi}/my-tasks/${assignment}/location`, 'POST', { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy, recordedAt: pos.timestamp });
        if (gpsStatus && activeGps === assignment)
            setNotice(gpsStatus, `GPS đã đồng bộ · ${formatTime(pos.timestamp)} · sai số ${Math.round(pos.coords.accuracy)} m`, 'success');
    }
    catch (e) {
        if (gpsStatus)
            setNotice(gpsStatus, `${e.message} · Hệ thống sẽ thử lại.`, 'error');
        if (['GPS_NOT_ALLOWED', 'ASSIGNMENT_INACTIVE', 'NOT_FOUND', 'FORBIDDEN'].includes(e.code))
            stopGps();
    }
    finally {
        sending = false;
    } }
    function sample() { if (!activeGps || document.hidden || acquiring || sending)
        return; const assignment = activeGps; acquiring = true; navigator.geolocation.getCurrentPosition(pos => { acquiring = false; if (activeGps === assignment && !document.hidden)
        void sendGps(assignment, pos); }, () => { acquiring = false; if (activeGps === assignment && gpsStatus)
        setNotice(gpsStatus, 'Mất tín hiệu GPS hoặc chưa cấp quyền. Hãy bật định vị khi xe dừng an toàn.', 'error'); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 9000 }); }
    function startGps(assignment) { if(!assignment)return; if (activeGps === assignment && timer != null)
        return; stopGps(); if (!navigator.geolocation) {
        setNotice(gpsStatus, 'Thiết bị không hỗ trợ GPS.', 'error');
        return;
    } activeGps = assignment; setNotice(gpsStatus, 'Đang chờ tín hiệu GPS…'); sample(); timer = setInterval(sample, 10000); }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && activeGps)
        sample(); });
    function renderList(data) { const stamp = JSON.stringify(data.items); if (stamp === lastList)
        return; lastList = stamp; list.replaceChildren(...(data.items.length ? data.items.map(r => el('article', { class: 'rq-list-item' }, row(el('strong', {}, r.code), status(r.assignment_status === 'completed' ? 'completed' : r.status)), p(r.incident_label || r.incident), p(r.address || 'Chưa có địa chỉ', 'rq-muted'), button('Xem nhiệm vụ', () => { if(activeGps&&activeGps!==r.assignment_id){setNotice(msg,'Đang chia sẻ GPS cho nhiệm vụ khác.','error');return;}selected = r.assignment_id; lastDetail = ''; void refreshDetail(); }))) : [emptyState('Bạn chưa có nhiệm vụ','Yêu cầu mới được phân công sẽ xuất hiện ở đây','truck')])); if (!selected) {
        const active = data.items.find(r => ['pending', 'accepted', 'active'].includes(r.assignment_status));
        if (active) {
            selected = active.assignment_id;
            void refreshDetail();
        }
    }
    else if (activeGps && !data.items.some(r => r.assignment_id === selected)) {
        selected = null;
        lastDetail = '';
        taskData=null;if(tab==='map')refreshMap();detail.replaceChildren(notice('Nhiệm vụ không còn được phân công cho bạn.', 'error'));
        stopGps();
    } }
    async function refreshList() { try {
        renderList(await api(`${staffApi}/my-tasks`));
    }
    catch (e) {
        setNotice(msg, e.message, 'error');
    } }
    async function act(name, body = {}) { await api(`${staffApi}/my-tasks/${selected}/${name}`, 'POST', body); setNotice(msg, 'Đã cập nhật nhiệm vụ.', 'success'); lastDetail = ''; await Promise.all([refreshDetail(), refreshList()]); }
    function render(d) {
        taskData=d; if(tab==='map')refreshMap();const r = d.request, a = d.assignment;
        const path = `${staffApi}/my-tasks/${selected}`;
        const content = card(row(h(r.code), status(r.status)), h(r.incident_label || r.incident), p(r.address || `${r.latitude}, ${r.longitude}`), p(`Xe: ${r.vehicle || '—'} · Biển số: ${r.plate || '—'}`), p(r.description || 'Không có mô tả thêm.', 'rq-muted'), row(phoneLink(r.phone, 'Gọi khách hàng'), el('a', { href: directions(r.latitude, r.longitude), target: '_blank', rel: 'noopener noreferrer', class: 'rq-button rq-primary' }, 'Chỉ đường Google Maps')), p(`Báo giá: ${d.quote ? money(d.quote.total) : 'Chưa có'} · ${d.quote ? labels[d.quote.status] || d.quote.status : ''}`, 'rq-muted'), p('Chỉ thao tác điện thoại khi xe đã dừng an toàn.', 'rq-safe'));
        const actions = card(h('Tiến trình nhiệm vụ'));
        if(d.quote)actions.append(row(rescueIcon('check'),p(`Thanh toán: ${d.paymentStatus==='paid'?'Đã thanh toán đủ':d.paymentStatus==='partially_paid'?'Đã thanh toán một phần':'Chưa thanh toán'} · ${money(d.payment)}`,'rq-muted')));
        if (a?.status === 'pending' && r.status === 'assigned') {
            const [reasonLabel, reason] = field('Lý do từ chối (nếu không thể nhận)', { maxlength: 500 });
            actions.append(action('Nhận nhiệm vụ', msg, () => act('accept'), 'green'), reasonLabel, action('Từ chối nhiệm vụ', msg, async () => { if (!reason.value.trim())
                throw new Error('Vui lòng nhập lý do.'); if (confirmAction('Từ chối nhiệm vụ này?'))
                await act('decline', { reason: reason.value }); }, 'danger'));
        }
        if (a?.status === 'accepted' && a.accepted_by === me.actor.id && r.status === 'ready') {
            const [etaLabel, eta] = field('Dự kiến có mặt (phút)', { type: 'number', min: 1, max: 1440, step: 1, required: true, placeholder:'Nhập thời gian dự kiến' });
            actions.append(etaLabel, action('Xác nhận xuất phát', msg, async () => { if (!eta.reportValidity())
                return; if (confirmAction('Xuất phát thực hiện cứu hộ?')) {
                await act('depart', { eta: Number(eta.value) });
                startGps(selected);
            } }, 'green'));
        }
        const shouldTrack = a?.status === 'active' && a.accepted_by === me.actor.id && ['en_route', 'arrived', 'in_service'].includes(r.status);
        if (shouldTrack) {
            if(a.gps_paused_at){pausedAssignment=selected;if(activeGps===selected)stopGps();}gpsStatus = notice(a.gps_paused_at?'Đã tạm dừng chia sẻ GPS.':activeGps === selected ? 'Đang chia sẻ GPS.' : 'Chưa bắt đầu chia sẻ GPS.', '');
            actions.append(gpsStatus, p('GPS cập nhật mỗi 10 giây khi trang đang hoạt động. Khi khóa màn hình hoặc mở ứng dụng chỉ đường, vị trí có thể bị gián đoạn.', 'rq-muted'), action('Bật / kết nối lại GPS',msg,async()=>{await act('gps-sharing',{paused:false});pausedAssignment=null;startGps(selected);}), action('Tạm dừng chia sẻ GPS',msg,async()=>{pausedAssignment=selected;stopGps();await act('gps-sharing',{paused:true});setNotice(gpsStatus,'Đã tạm dừng chia sẻ GPS.','error');}));
            if (r.status === 'en_route')
                actions.append(action('Đã đến vị trí khách hàng', msg, () => act('arrive'), 'green'));
            if (r.status === 'arrived')
                actions.append(action('Bắt đầu xử lý sự cố', msg, () => act('start'), 'green'));
            if (['en_route', 'arrived', 'in_service'].includes(r.status)) {
                const [etaLabel, eta] = field('Cập nhật ETA (phút)', { type: 'number', min: 1, max: 1440, step: 1, value: r.eta_minutes ?? '', required:true });
                actions.append(etaLabel, action('Cập nhật ETA', msg, async () => { if (!eta.reportValidity())
                    return; await act('eta', { eta: Number(eta.value) }); }));
            }
        }
        else if (activeGps === selected)
            stopGps();
        if (a?.accepted_by && a.accepted_by !== me.actor.id)
            actions.append(p('Một thành viên khác đang phụ trách thực hiện nhiệm vụ.', 'rq-muted'));
        if (r.status === 'in_service' && a?.status === 'active' && a.accepted_by === me.actor.id) {
            const [resultLabel, result] = field('Kết quả xử lý *', { maxlength: 2000, required: true, rows: 4 }, 'textarea');
            const [fileLabel, file] = field('Ảnh kết quả (tối đa 3 ảnh)', { type: 'file', accept: 'image/*', multiple: true });
            let uploaded = new Set();
            file.addEventListener('change', () => uploaded.clear());
            actions.append(resultLabel, fileLabel, action('Tải ảnh kết quả', msg, async () => { if (file.files.length > 3)
                throw new Error('Chỉ chọn tối đa 3 ảnh.'); for (let i = 0; i < file.files.length; i++)
                if (!uploaded.has(i)) {
                    await api(`${path}/attachments`, 'POST', await compress(file.files[i]));
                    uploaded.add(i);
                } setNotice(msg, 'Đã tải ảnh kết quả.', 'success'); }));
            if (d.quote?.status === 'accepted' && d.payment < d.quote.total) {
                const [amountLabel, amount] = field('Số tiền đã thu', { type: 'number', min: 1, max: d.quote.total - d.payment, step: 1, value: d.quote.total - d.payment });
                const method = el('select', {}, el('option', { value: 'cash' }, 'Tiền mặt'), el('option', { value: 'transfer' }, 'Chuyển khoản'));
                const key = crypto.randomUUID();
                actions.append(amountLabel, el('label', {}, 'Phương thức', method), action('Ghi nhận tiền đã thu', msg, async () => { if (!amount.reportValidity())
                    return; if (confirmAction(`Xác nhận đã thu ${money(amount.value)}?`))
                    await act('payment', { amount: Number(amount.value), method: method.value, key }); }));
            }
            actions.append(action('Hoàn thành cứu hộ', msg, async () => { if (!result.value.trim())
                throw new Error('Nhập kết quả xử lý.'); if (!confirmAction('Xác nhận kết thúc nhiệm vụ?'))
                return; for (let i = 0; i < file.files.length; i++)
                if (!uploaded.has(i)) {
                    if (file.files.length > 3)
                        throw new Error('Chỉ chọn tối đa 3 ảnh.');
                    await api(`${path}/attachments`, 'POST', await compress(file.files[i]));
                    uploaded.add(i);
                } await act('complete', { result: result.value.trim() }); stopGps(); void refreshReturnShift(); }, 'primary'));
        }
        if (r.status === 'completed')
            actions.append(p(`Kết quả: ${r.result || 'Đã hoàn thành'}`, 'rq-success'));
        if (!a && !['completed', 'cancelled'].includes(r.status))
            actions.append(p('Nhiệm vụ không còn hoạt động.', 'rq-muted'));
        detail.replaceChildren(content, actions, card(h('Ảnh hiện trường'), imageList(d.attachments, `${path}/attachments`)));
        if (shouldTrack && !a.gps_paused_at && activeGps !== selected && pausedAssignment!==selected)
            startGps(selected);
    }
    async function refreshDetail() { if (!selected)
        return; const id = selected; try {
        const d = await api(`${staffApi}/my-tasks/${id}`);
        if (id !== selected)
            return;
        taskData=d;if(tab==='map')refreshMap();const stamp = JSON.stringify([id, d.request.version, d.quote, d.assignment, d.payment, d.attachments]);
        if (lastDetail !== stamp) {
            if (lastDetail && document.activeElement?.matches('input,textarea,select'))
                return;
            lastDetail = stamp;
            render(d);
        }
    }
    catch (e) {
        setNotice(msg, e.message, 'error');
        if (e.code === 'NOT_FOUND' || e.code === 'FORBIDDEN') {
            stopGps();
            detail.replaceChildren(notice('Bạn không còn quyền với nhiệm vụ này.', 'error'));
            selected = null;taskData=null;if(tab==='map')refreshMap();
            lastDetail = '';
        }
    } }
    const shiftStatus=notice(),shiftPanel=card(h('Ca làm của đội'),p('Đội đang về được xếp ưu tiên khi GPS còn mới. Trang cần đang mở để gửi vị trí; ứng dụng Android sẽ đảm nhiệm cập nhật khi khóa máy.','rq-muted'),shiftStatus);
    accountPanel.append(shiftPanel);
    let returnTimer=null,returnTeam=null,returnSending=false;
    function stopReturnGps(){clearInterval(returnTimer);returnTimer=null;returnTeam=null;}
    window.addEventListener('pagehide',stopReturnGps,{once:true});
    async function sendReturnGps(){if(!returnTeam||document.hidden||returnSending||!navigator.geolocation)return;const id=returnTeam;returnSending=true;
        try{const pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,maximumAge:0,timeout:9000}));
            if(id!==returnTeam)return;
            await api(`${staffApi}/my-team/location`,'POST',{teamId:id,latitude:pos.coords.latitude,longitude:pos.coords.longitude,accuracy:pos.coords.accuracy,recordedAt:pos.timestamp});
            setNotice(shiftStatus,`Đang về gara · GPS cập nhật ${formatTime(pos.timestamp)}`,'success');
        }catch(e){setNotice(shiftStatus,e.message||'Không lấy được GPS. Kiểm tra quyền vị trí.','error');if(['SHIFT_INACTIVE','FORBIDDEN'].includes(e.code))stopReturnGps();}
        finally{returnSending=false;}
    }
    function startReturnGps(teamId){if(navigator.userAgent.includes('VQRescueAndroid'))return;if(returnTeam===teamId)return;stopReturnGps();returnTeam=teamId;void sendReturnGps();returnTimer=setInterval(()=>void sendReturnGps(),10000);}
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)void sendReturnGps();});
    async function refreshReturnShift(){const data=await api(`${staffApi}/my-team`);const returning=data.items.find(t=>t.shift_state==='returning'&&t.can_publish);if(returning)startReturnGps(returning.id);else stopReturnGps();return data;}
    const standby = card(h('Vị trí chờ'), p('Có thể khai báo vị trí khi đội rảnh. Vị trí GPS trong ca được quản lý riêng.', 'rq-muted'));
    accountPanel.append(standby);
    const teams = await refreshReturnShift();
    if (teams.items.length) {
        const shiftTeam=el('select',{},teams.items.map(t=>el('option',{value:t.id},t.name)));
        const updateShift=async state=>{let location={};if(state==='returning'){
            const pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,maximumAge:0,timeout:9000}));
            location={latitude:pos.coords.latitude,longitude:pos.coords.longitude,accuracy:pos.coords.accuracy,recordedAt:pos.timestamp};
        }
            await api(`${staffApi}/my-team/shift`,'POST',{teamId:shiftTeam.value,state,...location});
            if(state==='returning')startReturnGps(shiftTeam.value);else stopReturnGps();
            setNotice(shiftStatus,state==='returning'?'Đang về gara · chia sẻ GPS.':state==='garage'?'Đã về gara · sẵn sàng nhận nhiệm vụ.':'Đã kết thúc ca.','success');
        };
        shiftPanel.append(el('label',{},'Đội cứu hộ',shiftTeam),row(action('Bắt đầu ca / tại gara',msg,()=>updateShift('garage'),'primary'),action('Đang về gara',msg,()=>updateShift('returning')),action('Đã về gara',msg,()=>updateShift('garage')),action('Kết thúc ca',msg,()=>updateShift('off_duty'))));
        const current=teams.items.find(t=>t.shift_state==='returning');
        setNotice(shiftStatus,current?`${current.name} đang về gara · GPS ${current.shift_recorded_at?formatTime(current.shift_recorded_at):'chưa cập nhật'}`:'Chọn đội và bắt đầu ca tại gara.');
        const team = el('select', {}, teams.items.map(t => el('option', { value: t.id }, t.name)));
        const [latLabel, lat] = field('Vĩ độ', { type: 'number', step: 'any', min: -90, max: 90, value: teams.items[0].latitude });
        const [lonLabel, lon] = field('Kinh độ', { type: 'number', step: 'any', min: -180, max: 180, value: teams.items[0].longitude });
        team.addEventListener('change', () => { const t = teams.items.find(x => x.id === team.value); lat.value = t.latitude; lon.value = t.longitude; });
        standby.append(el('label', {}, 'Đội cứu hộ', team), el('div', { class: 'rq-grid' }, latLabel, lonLabel), button('Lấy GPS một lần', () => navigator.geolocation?.getCurrentPosition(pos => { lat.value = pos.coords.latitude; lon.value = pos.coords.longitude; }, () => setNotice(msg, 'Không lấy được GPS. Nhập vị trí thủ công.', 'error'))), action('Lưu vị trí chờ', msg, async () => { if (!lat.reportValidity() || !lon.reportValidity() || lat.value === '' || lon.value === '')
            throw new Error('Nhập vị trí hợp lệ.'); await api(`${staffApi}/my-team/standby-location`, 'POST', { teamId: team.value, latitude: Number(lat.value), longitude: Number(lon.value) }); setNotice(msg, 'Đã lưu vị trí chờ.', 'success'); }, 'primary'));
    }
    else
        standby.append(p('Chưa được phân vào đội cứu hộ.', 'rq-muted'));
    await refreshList();
    poll(async () => { await refreshList(); await refreshDetail(); if(tab==='history')await refreshHistory(); });
}
