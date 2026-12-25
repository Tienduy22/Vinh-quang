import { publicApi, el, p, h, card, row, stack, notice, setNotice, button, link, field, selector, api, guarded, action, quoteView, timeline, status, labels, phoneLink, imageList, formatTime, money, isTerminal, poll, compress, confirmAction, directions, rescueIcon, rescueBrand, sectionTitle } from './ui.mjs';
let mapLoader;
const loadMap = () => mapLoader ??= import('./map.mjs');
async function mapFor(container, options, msg) { try {
    return (await loadMap()).buildMap(container, { ...options, onError: () => setNotice(msg, 'Bản đồ chưa tải được. Bạn vẫn có thể dùng tọa độ và địa chỉ.', 'error') });
}
catch {
    container.replaceChildren(p('Bản đồ tạm thời không khả dụng.', 'rq-notice'));
    return null;
} }
function positionInputs(initial = {}) {
    const [latLabel, lat] = field('Vĩ độ', { type: 'number', step: 'any', min: -90, max: 90, required: true, value: initial.latitude ?? '' });
    const [lonLabel, lon] = field('Kinh độ', { type: 'number', step: 'any', min: -180, max: 180, required: true, value: initial.longitude ?? '' });
    const [addrLabel, address] = field('Địa chỉ / mô tả vị trí', { maxlength: 500, placeholder: 'Tên đường, mốc nhận biết', value: initial.address || '' });
    const mapNode = el('div', { class: 'rq-map', 'aria-label': 'Bản đồ chọn vị trí' }), msg = notice(), results = el('div', { class: 'rq-search-results' });
    const [searchLabel, search] = field('Tìm địa chỉ', { type: 'search', placeholder: 'Nhập địa chỉ tại Việt Nam', maxlength: 180 });
    let map = null;
    let selectedByUser = false;
    let selectionRevision=0;
    async function reverse(a, b, revision) { try {
        const r = await api(`${publicApi}/reverse-geocode?lat=${a}&lon=${b}`);
        if (revision===selectionRevision && !address.value && r.items[0]?.address)
            address.value = r.items[0].address;
    }
    catch { } }
    let gpsFix = null;
    function renderPosition(move=false){
        if(lat.value===''||lon.value==='')return;
        const a=Number(lat.value), b=Number(lon.value);
        const points=[{id:'customer',label:'Vị trí cứu hộ (kéo ghim để điều chỉnh)',latitude:a,longitude:b,draggable:true}];
        if(gpsFix){
            points.push({id:'gps',kind:'gps',label:`Vị trí GPS · sai số ${Math.round(gpsFix.accuracy)} m`,...gpsFix});
        }
        map?.setMarkers(points,false);
        if(move)map?.center(a,b,gpsFix&&a===gpsFix.selectedLat&&b===gpsFix.selectedLon?gpsFix.accuracy:undefined);
    }
    const choose=(a,b,move=true,reverseLookup=false,fix=null)=>{
        const revision=++selectionRevision;
        lat.value=String(Number(a.toFixed(6)));lon.value=String(Number(b.toFixed(6)));selectedByUser=true;
        if(fix)gpsFix={latitude:a,longitude:b,accuracy:fix.accuracy,selectedLat:Number(lat.value),selectedLon:Number(lon.value)};
        renderPosition(move);
        if(reverseLookup)void reverse(a,b,revision);
    };
    void mapFor(mapNode,{center:Number.isFinite(initial.latitude)?[initial.longitude,initial.latitude]:undefined,select:(a,b)=>{address.value='';choose(a,b,false,true);setNotice(msg,'Đã điều chỉnh vị trí cứu hộ.','success');}},msg).then(m=>{map=m;renderPosition(!!gpsFix);});
    const locate = button('Dùng vị trí hiện tại', () => { }, 'primary');
    locate.prepend(rescueIcon('pin'));
    locate.addEventListener('click', () => { if (!navigator.geolocation) {
        setNotice(msg, 'Thiết bị không hỗ trợ GPS. Hãy tìm hoặc ghim địa chỉ.', 'error');
        return;
    } const gpsRevision=selectionRevision; locate.disabled = true; setNotice(msg, 'Đang xác định vị trí…'); navigator.geolocation.getCurrentPosition(pos => { locate.disabled = false; if(gpsRevision!==selectionRevision)return; address.value = ''; choose(pos.coords.latitude, pos.coords.longitude, true, true, pos.coords); setNotice(msg, `Vị trí GPS đã chọn · sai số khoảng ${Math.round(pos.coords.accuracy)} m. Hãy kiểm tra lại.`, pos.coords.accuracy > 100 ? 'error' : 'success'); }, () => { locate.disabled = false; if(gpsRevision!==selectionRevision)return; setNotice(msg, 'Không lấy được GPS. Hãy chọn vị trí thủ công.', 'error'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }); });
    let searchTimer, searchController, activeResult = -1, found = [], pendingQuery = '';
    const searchCache = Object.create(null);
    function showResults(items) {
        found=items.filter(x=>Number.isFinite(Number(x.latitude))&&Number.isFinite(Number(x.longitude))); activeResult=-1;
        results.replaceChildren(...found.map((x,i)=>{const item=button(x.address,()=>selectResult(i));item.setAttribute('role','option');return item;}));
        setNotice(msg, found.length ? 'Chọn đúng địa chỉ trong danh sách.' : 'Không tìm thấy địa chỉ. Thử thêm phường, quận hoặc tỉnh.');
    }
    async function findAddress() {
        const q = search.value.trim();
        clearTimeout(searchTimer);
        if (q.length < 3) { found=[]; results.replaceChildren(); setNotice(msg, q ? 'Nhập ít nhất 3 ký tự.' : ''); return; }
        if (Object.hasOwn(searchCache,q)) { showResults(searchCache[q]); return; }
        if (q===pendingQuery) return;
        searchController?.abort();
        const controller = new AbortController(); searchController=controller;
        pendingQuery=q;
        setNotice(msg, 'Đang tìm địa chỉ…');
        try {
            const res = await api(`${publicApi}/geocode?q=${encodeURIComponent(q)}`, 'GET', undefined, controller.signal);
            searchCache[q]=res.items||[];
            if (controller!==searchController || q!==search.value.trim()) return;
            showResults(searchCache[q]);
        } catch(error) { if(error.name!=='AbortError'&&controller===searchController)setNotice(msg,error.message||'Tìm địa chỉ tạm thời không khả dụng.','error'); }
        finally { if(controller===searchController)pendingQuery=''; }
    }
    function selectResult(i) { const x=found[i]; if(!x)return; address.value=x.address; choose(Number(x.latitude),Number(x.longitude),true); results.replaceChildren(); search.value=x.address; setNotice(msg,'Đã chọn vị trí trên bản đồ.','success'); }
    const searchButton = action('Tìm địa chỉ', msg, findAddress);
    search.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>void findAddress(),600);});
    search.addEventListener('keydown',e=>{if(!found.length)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();activeResult=(activeResult+(e.key==='ArrowDown'?1:-1)+found.length)%found.length;[...results.children].forEach((n,i)=>n.setAttribute('aria-selected',String(i===activeResult)));results.children[activeResult]?.scrollIntoView({block:'nearest'});}else if(e.key==='Enter'&&activeResult>=0){e.preventDefault();selectResult(activeResult);}else if(e.key==='Escape'){results.replaceChildren();found=[];}});
    for (const input of [lat, lon])
        input.addEventListener('change', () => { if (lat.value !== '' && lon.value !== '' && lat.checkValidity() && lon.checkValidity())
            choose(Number(lat.value), Number(lon.value), false); });
    const searchRow=el('div',{class:'rq-address-search'},searchLabel,searchButton);
    return { node: el('div',{class:'rq-stack rq-position'},row(locate, p('Có thể kéo ghim để chỉnh vị trí', 'rq-muted')), mapNode, msg, searchRow, results, addrLabel, el('details', {}, el('summary', {}, 'Tọa độ thủ công'), el('div', { class: 'rq-grid' }, latLabel, lonLabel))), get() { if (lat.value === '' || lon.value === '' || !lat.checkValidity() || !lon.checkValidity())
            throw new Error('Vui lòng chọn vị trí cứu hộ.'); return { latitude: Number(lat.value), longitude: Number(lon.value), address: address.value }; }, locate() { if (!selectedByUser)
            locate.click(); } };
}
async function setupTurnstile(siteKey, container) { if (!siteKey)
    return () => undefined; const load = new Promise((resolve, reject) => { if (window.turnstile) {
    resolve();
    return;
} const script = el('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true, defer: true }); script.addEventListener('load', resolve, { once: true }); script.addEventListener('error', reject, { once: true }); document.head.append(script); }); await load; let token; const widget = window.turnstile.render(container, { sitekey: siteKey, action: 'rescue_create', callback: value => { token = value; }, 'expired-callback': () => { token = undefined; }, 'error-callback': () => { token = undefined; } }); return () => { if (!token) {
    window.turnstile.reset(widget);
    throw new Error('Vui lòng hoàn thành xác minh chống spam.');
} const value = token; token = undefined; return value; }; }
export async function createScreen(root) {
    const config = await api(`${publicApi}/config`);
    const msg = notice();
    const base = el('div', { class: 'rq-container rq-create' });
    root.replaceChildren(base);
    const heading=el('header',{class:'rq-create-heading'},rescueBrand(),config.hotline?phoneLink(config.hotline,'Gọi hỗ trợ'):null);
    base.append(heading,el('div',{class:'rq-intro'},p('Vinh Quang Motors · Cứu hộ ô tô','rq-eyebrow'),h('Bạn cần hỗ trợ ở đâu?',1),p('Chia sẻ vị trí, chọn sự cố và để lại số điện thoại.','rq-muted')));
    const availability=el('div',{class:'rq-availability'},rescueIcon('people'),p(`${config.area} · ${config.available ? `${config.available} đội khai báo khả dụng` : 'Yêu cầu sẽ được đưa vào hàng chờ'}`));
    base.append(availability);
    if(!config.dispatcherOnline)base.append(notice('Điều phối viên chưa trực tuyến. Gọi hotline nếu bạn cần hỗ trợ ngay.'));
    if(window.self!==window.top)document.body.classList.add('rq-embedded');
    if (!config.enabled) {
        base.append(notice('Tạm ngừng tiếp nhận trực tuyến. Vui lòng gọi hotline.', 'error'));
        return;
    }
    const position = positionInputs();
    const form = el('form', { class: 'rq-stack', novalidate: true });
    const choices = el('fieldset', {}, el('legend', {}, 'Chọn tình trạng phù hợp nhất'), el('div', { class: 'rq-incidents' }, Object.entries(config.incidents).map(([value, text]) => el('label', { class: 'rq-incident' }, el('input', { type: 'radio', name: 'incident', value, required: true }), rescueIcon(({start:'engine',tyre:'tyre',stall:'car',accident:'accident',fuel:'fuel',battery:'battery',other:'more'})[value]||'more'), el('span',{},text)))));
    const [phoneLabel, phone] = field('Số điện thoại liên hệ *', { type: 'tel', name: 'phone', required: true, autocomplete: 'tel', maxlength: 24, placeholder: 'Ví dụ: 0912 345 678', inputmode: 'tel' });
    const [vehicleLabel] = field('Hãng xe / dòng xe', { name: 'vehicle', maxlength: 100, placeholder: 'Ví dụ: Mitsubishi Xpander' });
    const [plateLabel] = field('Biển số', { name: 'plate', maxlength: 30, placeholder: 'Ví dụ: 30A-123.45' });
    const [descriptionLabel] = field('Mô tả sự cố', { name: 'description', maxlength: 2000, rows: 3 }, 'textarea');
    const [fileLabel, file] = field('Ảnh hiện trường (tối đa 3 ảnh)', { type: 'file', accept: 'image/*', multiple: true });
    const imageStatus = notice(), previews = el('div',{class:'rq-upload-previews'});
    let previewUrls = [];
    function clearPreviews(){for(const u of previewUrls)URL.revokeObjectURL(u);previewUrls=[];previews.replaceChildren();}
    window.addEventListener('pagehide',clearPreviews,{once:true});
    const challenge = el('div');
    const duplicate = el('div', { class: 'rq-stack' });
    const submit = el('button', { type: 'submit', class: 'rq-primary' }, 'Gửi yêu cầu cứu hộ');
    let getChallenge = () => undefined;
    let created = null;
    let blobs = [];
    let uploaded = new Set();
    let key = crypto.randomUUID();
    let force = false;
    let imageGeneration=0;
    file.addEventListener('change', async () => { const generation=++imageGeneration; blobs = []; uploaded.clear(); clearPreviews(); if (file.files.length > 3) {
        file.value = '';
        setNotice(imageStatus, 'Chỉ chọn tối đa 3 ảnh.', 'error');
        submit.disabled=false;return;
    } try {
        submit.disabled = true;
        setNotice(imageStatus, 'Đang nén ảnh…');
        const compressed=[]; for (const f of Array.from(file.files)) compressed.push(await compress(f));
        if(generation!==imageGeneration)return; blobs=compressed;
        for(const blob of blobs){const u=URL.createObjectURL(blob);previewUrls.push(u); const tile=el('div',{class:'rq-upload-tile'},el('img',{src:u,alt:'Ảnh hiện trường đã chọn'})); const remove=button('×',()=>{if(created)return;const i=blobs.indexOf(blob);if(i>=0)blobs.splice(i,1);URL.revokeObjectURL(u);tile.remove();file.value='';setNotice(imageStatus,`${blobs.length} ảnh đã sẵn sàng.`, 'success');},'danger');remove.setAttribute('aria-label','Bỏ ảnh đã chọn');tile.append(remove);previews.append(tile);}
        setNotice(imageStatus, `${blobs.length} ảnh đã sẵn sàng.`, 'success');
    }
    catch (error) {
        if(generation!==imageGeneration)return;file.value = '';
        blobs = [];clearPreviews();
        setNotice(imageStatus, error.message, 'error');
    }
    finally {
        if(generation===imageGeneration)submit.disabled = false;
    } });
    const review=el('div',{class:'rq-request-review','aria-label':'Tóm tắt yêu cầu'});
    choices.addEventListener('change',()=>setNotice(msg,''));
    const steps = [
        el('section',{class:'rq-wizard-panel'},sectionTitle('01','Vị trí cần cứu hộ','Chọn đúng vị trí xe để đội cứu hộ tìm đến bạn'),position.node),
        el('section',{class:'rq-wizard-panel',hidden:true},sectionTitle('02','Xe đang gặp vấn đề gì?','Thông tin này giúp chuẩn bị phương tiện phù hợp'),choices,el('div',{class:'rq-grid'},vehicleLabel,plateLabel),descriptionLabel),
        el('section',{class:'rq-wizard-panel',hidden:true},sectionTitle('03','Thông tin liên hệ','Điều phối viên sẽ liên hệ để xác nhận yêu cầu'),review,phoneLabel,el('div',{class:'rq-upload-zone'},rescueIcon('camera'),fileLabel,p('Ảnh rõ tình trạng xe giúp đội cứu hộ chuẩn bị tốt hơn','rq-muted')),previews,imageStatus,p('Vị trí, số điện thoại và ảnh chỉ được sử dụng để hỗ trợ yêu cầu của bạn.','rq-muted'),challenge)
    ];
    const progress=el('ol',{class:'rq-wizard-progress','aria-label':'Các bước gửi yêu cầu'});
    let step=0;
    const back=button('Quay lại',()=>showStep(step-1)),next=button('Tiếp tục',()=>{
        try {
            if(step===0)position.get();
            if(step===1&&!form.querySelector('input[name="incident"]:checked'))throw new Error('Vui lòng chọn tình trạng xe.');
            setNotice(msg,'');showStep(step+1);
        } catch(error){setNotice(msg,error.message,'error');msg.scrollIntoView({block:'nearest',behavior:'smooth'});}
    },'primary');
    const footer=el('div',{class:'rq-wizard-footer'},el('small',{},'Thông tin của bạn được bảo mật'),row(back,next,submit));
    ['Vị trí','Tình trạng xe','Liên hệ'].forEach((title,i)=>{const item=el('li',{},el('span',{},String(i+1)),title);progress.append(item);});
    function showStep(index){
        step=Math.max(0,Math.min(2,index));
        steps.forEach((panel,i)=>{panel.hidden=i!==step;});
        [...progress.children].forEach((item,i)=>{item.dataset.state=i<step?'done':i===step?'current':'pending';if(i===step)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');});
        back.hidden=step===0;next.hidden=step===2;submit.hidden=step!==2;
        if(step===2){const loc=position.get(),incident=form.querySelector('input[name="incident"]:checked')?.value;review.replaceChildren(row(rescueIcon('pin'),p(loc.address||`${loc.latitude}, ${loc.longitude}`)),row(rescueIcon('car'),p(config.incidents[incident]||'Chưa chọn sự cố')));}
        if(step===0)window.dispatchEvent(new Event('resize'));
        const target=steps[step].querySelector('h2');target.tabIndex=-1;target.focus({preventScroll:true});
        form.scrollIntoView({block:'start'});
    }
    form.append(progress,...steps,duplicate,msg,footer);
    base.append(form);
    showStep(0);
    let challengeActive = false;
    async function activateChallenge() {
        if (challengeActive) return;
        if (!config.turnstileSiteKey) throw new Error('Không thể xác minh. Vui lòng gọi hotline.');
        challenge.replaceChildren(p('Vui lòng xác minh để tiếp tục gửi yêu cầu.', 'rq-notice'));
        getChallenge = await setupTurnstile(config.turnstileSiteKey, challenge);
        challengeActive = true;
    }
    const go = () => { const full = new URL(created.link, location.origin).href; try {
        sessionStorage.setItem(`rescue-share-${created.id}`, full);
    }
    catch { } location.assign(full); };
    const send = guarded(submit, msg, async () => {
        if (!created) {
            if(step<2){next.click();return;}
            const data = Object.fromEntries(new FormData(form));
            const loc = position.get();
            if (!phone.reportValidity())return;
            if (!data.incident || !phone.value.trim())
                throw new Error('Vui lòng chọn loại sự cố và nhập số điện thoại.');
            if (!force) {
                const result = await api(`${publicApi}/requests/check-duplicate`, 'POST', { phone: phone.value });
                if (result.duplicate) {
                    duplicate.replaceChildren(card(p('Bạn đang có một yêu cầu cứu hộ chưa kết thúc.', 'rq-notice'), link('Theo dõi yêu cầu cũ', result.link, 'primary'), button('Vẫn tạo yêu cầu mới', () => { force = true; duplicate.replaceChildren(); form.requestSubmit(); })));
                    setNotice(msg, 'Vui lòng chọn cách tiếp tục.');
                    return;
                }
            }
            try { created = await api(`${publicApi}/requests`, 'POST', { ...data, ...loc, key, turnstileToken: getChallenge() }); } catch (error) { if (error.code === 'CHALLENGE') { await activateChallenge(); throw new Error('Hoàn thành xác minh bên dưới rồi gửi lại yêu cầu.'); } throw error; }
            submit.textContent = 'Thử lại tải ảnh';
            for(const b of previews.querySelectorAll('button')) b.disabled=true;
            for (const node of form.querySelectorAll('input,textarea,select'))
                node.disabled = true;
            duplicate.replaceChildren(card(p(`Yêu cầu ${created.code} đã được gửi.`, 'rq-success'), button('Theo dõi ngay (bỏ qua ảnh chưa tải)', go, 'primary')));
        }
        for (let i = 0; i < blobs.length; i++)
            if (!uploaded.has(i)) {
                await api(`${publicApi}/tracking/${created.id}/attachments`, 'POST', blobs[i]);
                uploaded.add(i);
            }
        go();
    });
    form.addEventListener('submit', send);
    position.locate();
}
export async function trackingScreen(root, id) {
    const basePath = `${publicApi}/tracking/${encodeURIComponent(id)}`;
    const hash = location.hash.slice(1);
    let share = '';
    if (/^[a-f0-9]{64}$/.test(hash)) {
        share = new URL(`/rescue/${id}#${hash}`, location.origin).href;
        await api(`${basePath}/session`, 'POST', { token: hash });
        try {
            sessionStorage.setItem(`rescue-share-${id}`, share);
        }
        catch { }
        history.replaceState(null, '', location.pathname + location.search);
    }
    else {
        try {
            share = sessionStorage.getItem(`rescue-share-${id}`) || '';
        }
        catch { }
    }
    const base = el('div', { class: 'rq-container rq-tracking' }), mapNode = el('div', { class: 'rq-map', 'aria-label': 'Bản đồ theo dõi xe cứu hộ' }), mapMsg = notice(), msg = notice(), title = el('div', { class: 'rq-stack' }), mapStatus = el('div'), content = el('div', { class: 'rq-tracking-content' });
    root.replaceChildren(base);
    const trackingMap=card(mapNode,mapMsg,mapStatus);trackingMap.classList.add('rq-tracking-map');
    base.append(el('header',{class:'rq-tracking-heading'},rescueBrand('Theo dõi cứu hộ'),link('Về website','/')),title,trackingMap,content,msg);
    let map = null, latest = null, lastRendered = '', lastGpsFit = false;
    const config = await api(`${publicApi}/config`).catch(() => ({}));
    const firstData = await api(basePath);
    map = await mapFor(mapNode, { center: [firstData.request.longitude, firstData.request.latitude] }, mapMsg);
    function render(data) {
        latest = data;
        const r = data.request;
        const gps = data.gps;
        title.replaceChildren(h('Theo dõi cứu hộ', 1), row(el('strong', {}, r.code), status(r.status)), p(r.address || `${r.latitude}, ${r.longitude}`, 'rq-muted'));
        if(!isTerminal(r.status))title.append(el('div',{class:'rq-tracking-confirm'},rescueIcon('check'),stack(el('strong',{},'Yêu cầu đã được gửi'),p(r.status==='new'?'Chúng tôi đã nhận được yêu cầu. Vui lòng chờ điều phối viên tiếp nhận.':'Theo dõi các cập nhật mới nhất bên dưới.'))));
        const points = [{ id: 'customer', label: 'Vị trí cứu hộ', latitude: r.latitude, longitude: r.longitude }];
        if (gps)
            points.push({ id: 'vehicle', label: 'Xe cứu hộ', latitude: gps.latitude, longitude: gps.longitude, vehicle: true, stale: !!data.assignment?.gps_paused_at || Date.now() - gps.recorded_at > (data.gpsThresholds?.stale || 60000) });
        map?.setMarkers(points, !lastGpsFit);
        if (gps)
            lastGpsFit = true;
        mapStatus.replaceChildren(p(r.status==='en_route' && r.eta_minutes ? `ETA dự kiến: ${r.eta_minutes} phút (${r.eta_source === 'routing' ? 'ước tính theo định tuyến' : 'nhân viên nhập'})` : ['arrived','in_service'].includes(r.status)?'Đội cứu hộ đã đến vị trí.':isTerminal(r.status)?'Yêu cầu đã kết thúc.':'Chưa có thời gian đến dự kiến.'), p(data.assignment?.gps_paused_at ? `Đội cứu hộ đã tạm dừng GPS${gps?' · vị trí cuối '+formatTime(gps.recorded_at):''}` : gps ? `${Date.now() - gps.recorded_at > (data.gpsThresholds?.stale || 60000) ? 'Mất tín hiệu · vị trí cuối cùng' : Date.now() - gps.recorded_at > (data.gpsThresholds?.slow || 30000) ? 'Cập nhật chậm' : 'Đang nhận vị trí'} · ${formatTime(gps.recorded_at)}` : 'Chưa có vị trí trực tiếp của xe cứu hộ.', 'rq-muted'));
        const stamp = JSON.stringify([r.version, data.quote, data.assignment, data.attachments, data.payment]);
        if (stamp === lastRendered)
            return;
        lastRendered = stamp;
        const parts = [];
        if (!share) parts.push(p('Để chia sẻ hoặc phục hồi link, hãy dùng link đã lưu hoặc liên hệ hotline để xác minh.', 'rq-muted'));
        if (share)
            parts.push(button('Sao chép link theo dõi', async () => { try {
                await navigator.clipboard.writeText(share);
                setNotice(msg, 'Đã sao chép link theo dõi.', 'success');
            }
            catch {
                setNotice(msg, 'Không thể sao chép. Hãy lưu link khi nhận được.', 'error');
            } }));
        if (data.assignment?.team_phone)
            parts.push(phoneLink(data.assignment.team_phone, 'Gọi đội cứu hộ'));
        if (config.hotline)
            parts.push(phoneLink(config.hotline, 'Gọi hotline'));
        const quote = card(h('Chi phí cứu hộ'),quoteView(data.quote));
        if (data.quote?.status === 'pending' && !isTerminal(r.status)) {
            const q = data.quote;
            quote.append(row(...['accepted', 'rejected'].map(decision => action(decision === 'accepted' ? 'Đồng ý báo giá' : 'Từ chối', msg, async () => { if (!confirmAction(decision === 'accepted' ? `Xác nhận tổng tiền ${money(q.total)}?` : 'Từ chối báo giá này?'))
                return; await api(`${basePath}/quote-decision`, 'POST', { quoteId: q.id, decision }); setNotice(msg, 'Đã ghi nhận phản hồi.', 'success'); await refresh(); }, decision === 'accepted' ? 'green' : 'danger'))));
        }
        const actions = card(h('Thông tin hỗ trợ'),data.assignment ? row(rescueIcon('truck'),stack(el('strong',{},data.assignment.team_name),p('Đội cứu hộ phụ trách','rq-muted'))) : p('Chưa phân công đội cứu hộ.','rq-muted'), parts.length ? row(parts) : p('Vui lòng sử dụng hotline trên website.', 'rq-muted'));
        if (!r.departed_at && !isTerminal(r.status)) {
            const edit = el('details', {}, el('summary', {}, 'Thay đổi vị trí cứu hộ'));
            let pos;
            edit.addEventListener('toggle', () => { if (edit.open && !pos) {
                pos = positionInputs(r);
                edit.append(pos.node, action('Lưu vị trí', msg, async () => { if (!confirmAction('Thay đổi vị trí có thể cần xác nhận lại báo giá. Tiếp tục?'))
                    return; await api(`${basePath}/location`, 'PATCH', pos.get()); lastRendered = ''; await refresh(); }, 'primary'));
            } });
            actions.append(edit, action('Hủy yêu cầu', msg, async () => { if (!confirmAction('Bạn có muốn hủy yêu cầu cứu hộ này?'))
                return; await api(`${basePath}/cancel`, 'POST', {}); await refresh(); }, 'danger'));
        }
        else if (!isTerminal(r.status))
            actions.append(p('Đội đã xuất phát. Liên hệ nhân viên nếu cần thay đổi vị trí hoặc hủy.', 'rq-muted'));
        content.replaceChildren(card(h('Tiến trình cứu hộ'), timeline(data.history, r.status)), quote, card(h('Ảnh hiện trường'), imageList(data.attachments, `${basePath}/attachments`)), card(h('Thanh toán'),p(data.paymentStatus==='paid'?'Đã thanh toán đủ':data.paymentStatus==='partially_paid'?'Đã thanh toán một phần':'Chưa thanh toán','rq-muted'),p(`Đã ghi nhận: ${money(data.payment)}`)), actions);
    }
    async function refresh() { try {
        const data = await api(basePath);
        render(data);setNotice(msg,'');
    }
    catch (e) {
        setNotice(msg, `${e.message} Dữ liệu đang hiển thị có thể đã cũ.`, 'error');
        if (['TRACKING_EXPIRED','TRACKING_INVALID','NOT_FOUND'].includes(e.code)) { stop?.(); map?.remove?.(); try { sessionStorage.removeItem(`rescue-share-${id}`); } catch {} root.replaceChildren(el('div',{class:'rq-container'},card(h('Không thể theo dõi yêu cầu',1),p('Link đã hết hạn, bị thu hồi hoặc không hợp lệ. Liên hệ hotline để được xác minh và hỗ trợ.'),config.hotline?phoneLink(config.hotline,'Gọi hotline cứu hộ'):link('Trở về website','/')))); }
    } }
    render(firstData);
    let stop = poll(refresh, () => isTerminal(latest?.request.status) ? 60000 : ['en_route','arrived','in_service'].includes(latest?.request.status) ? 10000 : 15000);
}
