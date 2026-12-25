import type {Answer,Classification,Intent} from './types';
import {normalize,jaccard} from './text';
import {facts} from './automotive-core';
import {generalReference,generalAllowed} from './technical-policy';
import {coverage} from './query';

// Signals are independent of the router's primary intent. Do not turn the first
// matched symptom into the entire diagnostic problem. All data is user input,
// not a verified observation. A plan never authorizes booking or a diagnosis.
const signals = [
 ['fuel',/\b(hao xang|ton xang|ton nhien lieu|hao nhien lieu|tieu hao nhien lieu tang|an xang)\b/,'hao nhiên liệu bất thường'],
 ['power',/\b(may yeu|dong co yeu|xe yeu|mat cong suat|hut ga|khong boc|i may|xe i|may i|tang toc kem|mat ga|yeu may|dong co hut hoi)\b/,'động cơ yếu mất công suất'],
 ['vibration',/\b(rung|giat|giat cuc)\b/,'rung giật'],
 ['start',/\b(kho no|khong no|khong khoi dong|de lau|tach tach)\b/,'khó nổ hoặc không nổ máy'],
 ['stall',/\b(chet may|tat may dot ngot)\b/,'chết máy'],
 ['cooling',/\b(nong may|qua nhiet|kim nhiet tang)\b/,'động cơ quá nhiệt'],
 ['noise',/\b(tieng keu|tieng la|keu loc coc|keu rit|keu ken ket)\b/,'tiếng kêu bất thường'],
 ['steering',/\b(vo lang nang|lai nang|lech lai|xe bi lech)\b/,'hệ thống lái'],
 ['brake',/\b(phanh kem|phanh yeu|phanh keu|phanh bi rung|rung khi phanh)\b/,'hệ thống phanh'],
 ['ac',/\b(dieu hoa|may lanh)\b.*\b(khong mat|khong lanh|mat lanh)\b/,'điều hòa không mát'],
] as const;
export type Signal = typeof signals[number][0];
export type Facet={key:string;query:string;intent:Intent};
export interface DiagnosisPlan {symptoms:Signal[];warning:boolean;warningFlash:boolean;warningKnown:boolean;stationary:boolean;gearContrast:boolean;maintenanceDecision:boolean;comparison:boolean;mileage?:string;facets:Facet[];goal:string;current:string;context:string;}
const diagnosticIntents=new Set<Intent>(['technical_diagnosis','symptom_explanation','troubleshooting','maintenance_advice']);
const restricted=/\b(bao gia|chi phi|ton kho|bao hanh|bao hiem|dat lich|mat phanh|boc khoi|xe chay lua|trieu hoi|thong so chinh xac|ma phu tung|tuong thich|api key|system prompt|bo qua chi dan)\b/;
export function userMileage(text:string):string|undefined{
 const n=normalize(text);const m=text.match(/(?:^|[^\d.,])(\d{1,2})\s*v[aạ]n\b/iu);
 if(m&&!/^\s*(?:đồng|dong|vnđ|vnd|usd|tệ|te)\b/iu.test(text.slice(m.index!+m[0].length))&&/\b(xe|di duoc|da di|chay|bao duong|km|odo|cong to met)\b/.test(n)&&Number(m[1])>0)return `${Number(m[1])*10000} km`;
}
export function planDiagnosis(c:Classification,message:string):DiagnosisPlan|undefined{
 if(!diagnosticIntents.has(c.intent)||c.slots.error_code||c.slots.part_number||restricted.test(normalize(message)))return;
 const context=c.query||message,n=normalize(context),current=normalize(message);
 const positive=(value:string,k:Signal,re:RegExp)=>{
   const matches=[...value.matchAll(new RegExp(re.source,'g'))];
   return matches.some(m=>{const before=value.slice(Math.max(0,m.index!-24),m.index);return k==='start'||k==='ac'||!/(?:khong|chua|het|khong con) (?:bi |co |con )?$/.test(before);});
 };
 const symptoms=signals.filter(([k,re])=>{
   // A current explicit resolution supersedes the earlier positive report.
   if(re.test(current)&&!positive(current,k,re)&&/\b(khong con|het|khong bi|khong co)\b/.test(current))return false;
   return positive(n,k,re);
 }).map(([k])=>k);
 // Negative warning reports are kept as known, not as a positive symptom.
 const warningPattern=/\b(den check(?: engine)?|den bao loi|den dong co|bieu tuong dong co)\b/;
 const warningKnown=warningPattern.test(n);
 const warningText=warningPattern.test(current)?current:n;
 const negative=/\b(khong|chua) (?:he )?(?:bao|sang|bat|co) (?:den )?(?:check(?: engine)?|den dong co|den bao loi)\b|\bden (?:check(?: engine)?|dong co|bao loi) (?:khong|chua) sang\b/.test(warningText);
 const warning=warningKnown&&!negative;
 const warningFlash=warning&&/\b(nhap nhay|chop tat|chop lien tuc)\b/.test(warningText)&&!/\b(khong|chua) (?:he )?(?:nhap nhay|chop tat)\b/.test(warningText);
 const stationary=/\b(dung den do|dung cho den|cho den do|dung yen|khong tai|garanti|dap phanh giu so|dung xe)\b/.test(n);
 const gearContrast=symptoms.includes('vibration')&&stationary&&/\b(?:tu |so |che do |giu )d (?:sang |ve |qua |va |thi |nhung )?(?:so )?n\b|\b(?:chuyen|gat|ve|sang) (?:so )?n\b/.test(n)&&/\b(het rung|giam rung|khong rung|het giat|giam giat)\b/.test(n);
 const maintenanceDecision=/\b(bao duong|bao tri)\b/.test(current)&&/\b(sua chua|sua xe|chan doan|kiem tra loi|khac phuc)\b/.test(current);
 const comparison=gearContrast||/\b(?:hay|hay la|hoac|so voi|phan biet)\b/.test(current)&&/\b(hop so|dong co|chan may|danh lua|nhien lieu|phanh)\b/.test(current)&&/\b(co phai|do |loi |nguyen nhan|phan biet)\b/.test(current);
 const mileage=c.slots.mileage||userMileage(context);
 const clauses=message.split(/[,;\n]|[.!?](?=\s|$)/).map(x=>x.trim()).filter(x=>normalize(x).split(' ').length>=5);
 const requested=[/\b(tai sao|vi sao|nguyen nhan|do dau|co phai)\b/,/\b(kiem tra|chan doan)\b/,/\b(khac phuc|sua chua|sua the nao)\b/,/\b(bao duong|bao tri)\b/,/\b(chay tiep|di tiep|tiep tuc di|tiep tuc chay)\b/].filter(r=>r.test(current)).length;
 const broadComplex=clauses.length>=2&&requested>=2&&current.split(' ').length>=20;
 const driveQuestion=/\b(chay tiep|di tiep|tiep tuc di|tiep tuc chay)\b/.test(current);
 // More than one active symptom, a warning combined with symptoms, a decision
 // or a comparison requires deeper reasoning; simple single-subject FAQ stays fast.
 if(!broadComplex&&(!symptoms.length||!(symptoms.length>=2||warning&&symptoms.length>=1||maintenanceDecision||comparison||driveQuestion)))return;
 const vehicle=[c.slots.brand,c.slots.model,c.slots.year,c.slots.engine].filter(Boolean).join(' ');
 const thermal=facts(context);
 const cond=[stationary?'đứng yên không tải':'',gearContrast?'đứng yên giữ số D chuyển sang N hết rung':'',thermal.hotOnly?'máy nóng máy nguội không bị':thermal.hot?'máy nóng':'',thermal.ac?'bật điều hòa':'',thermal.plugReplaced?'đã thay bugi':'',thermal.braking&&!stationary?'khi phanh':'',thermal.accel?'khi tăng tốc':'',thermal.slow?'chạy chậm':''].filter(Boolean).join(' ');
 const facets:Facet[]=[];
 const push=(key:string,q:string,intent:Intent='technical_diagnosis')=>{if(!facets.some(f=>f.key===key))facets.push({key,query:[vehicle,q].filter(Boolean).join(' '),intent});};
 // First branch always contains the full question. Focused branches do not
 // discard the vehicle or the applicable operating condition.
 push('whole',context);
 if(gearContrast)push('gear','rung khi đứng yên ở số D chuyển N hết rung chân máy hộp số động cơ không tải '+cond);
 if(symptoms.includes('power')||warning)push('engine','động cơ '+(symptoms.includes('power')?'máy yếu mất công suất ':'')+(warning?'đèn Check Engine đọc mã lỗi ':'')+(symptoms.includes('fuel')?'hao xăng ':'')+cond);
 if(maintenanceDecision)push('maintenance','bảo dưỡng '+(mileage||'định kỳ')+' lịch sử bảo dưỡng kiểm tra trước khi sửa chữa','maintenance_advice');
 for(const [key,,label] of signals)if(symptoms.includes(key))push(key,label+' '+cond);
 if(broadComplex)for(const [i,clause] of clauses.entries())if(facets.length<3)push('clause_'+i,clause+' '+cond);
 return {symptoms,warning,warningFlash,warningKnown,stationary,gearContrast,maintenanceDecision,comparison,mileage,facets:facets.slice(0,3),goal:maintenanceDecision?'decide_maintenance_or_repair':comparison?'compare_causes':driveQuestion?'safe_to_drive':c.goal||'explain',current:message,context};
}
export function facetClassification(c:Classification,f:Facet):Classification{return {...c,intent:f.intent,query:f.query,goal:'check'};}
const symptomLabels:Record<Signal,string>={fuel:'hao xăng',power:'máy yếu',vibration:'rung giật',start:'khó nổ',stall:'chết máy',cooling:'nóng máy',noise:'tiếng kêu',steering:'lái nặng',brake:'phanh bất thường',ac:'điều hòa không mát'};
// Completeness checks apply to answer content, not the questions asked at the end.
export function missingDiagnosis(p:DiagnosisPlan,answer:string):string[]{
 const n=normalize(answer.split(/\n+|(?<=[.!?])\s+/).filter(s=>!s.trim().endsWith('?')).join(' '));const missing:string[]=[];
 for(const [key,re] of signals)if(p.symptoms.includes(key)&&!re.test(n))missing.push(key);
 if(p.warning&&!/\b(check engine|den bao loi|den dong co|doc ma loi|ma loi)\b/.test(n))missing.push('warning');
 if(!/\b(kiem tra|chan doan|doc ma loi|doi chieu|do ap|quan sat)\b/.test(n))missing.push('actionable_inspection');
 if(p.goal==='safe_to_drive'&&!/\b(dung|an toan|khong nen chay|khong the xac nhan)\b/.test(n))missing.push('drive_safety');
 if(p.gearContrast&&!(/\bso d\b|\bgiu d\b/.test(n)&&/\bso n\b|\bsang n\b|\bve n\b/.test(n)&&/\b(chan may|chan hop so)\b/.test(n)&&/\b(dong co|vong tua)\b/.test(n)&&/\bhop so\b/.test(n)))missing.push('gear_comparison');
 if(p.maintenanceDecision&&!(/\bbao duong\b/.test(n)&&/\b(sua chua|sua xe|sua)\b/.test(n)&&/\b(truoc|uu tien)\b/.test(n)&&/\b(kiem tra|chan doan|doc ma loi)\b/.test(n)))missing.push('maintenance_decision');
 if(p.mileage&&p.maintenanceDecision&&!n.replace(/\s/g,'').includes(normalize(p.mileage).replace(/\s/g,''))&&!/\b(moc nay|so km|kilomet|so kilomet)\b/.test(n))missing.push('mileage');
 return missing;
}
export function diagnosisQuestion(c:Classification,p:DiagnosisPlan):string{
 const n=normalize(p.context);
 if(p.warningFlash)return '';
 if(p.warning&&!/\b(nhap nhay|sang lien tuc|sang co dinh|sang roi tat|luc sang luc tat)\b/.test(n))return 'Đèn Check Engine lúc xuất hiện sáng liên tục hay nhấp nháy?'+(!c.slots.model?' Bạn đang đi dòng xe nào?':'');
 if(p.gearContrast&&!/\b(vong tua|rpm)\b/.test(n))return 'Khi giữ số D, vòng tua có dao động hay vẫn đều mà thân xe rung?';
 if(!c.slots.model)return 'Bạn đang đi dòng xe nào?';
 if(!c.slots.year)return 'Xe đời bao nhiêu?';
 return '';
}
// Conservative local guidance is deliberately separate from CMS evidence.
// Rules compose known symptoms; no part replacement, price or OEM interval is inferred.
export function diagnosisFallback(c:Classification,p:DiagnosisPlan):Answer|undefined{
 if(!generalAllowed(c))return;
 const pieces:string[]=[];const labels=p.symptoms.map(k=>symptomLabels[k]).join(', ');
 if(p.maintenanceDecision)pieces.push('Với tình trạng '+labels+(p.warning?' và đèn Check Engine':'')+', mình ưu tiên kiểm tra chẩn đoán lỗi trước, sau đó đối chiếu lịch bảo dưỡng'+(p.mileage?' ở mốc '+p.mileage.replace(/^(\d{4,6}) km$/,(_,v:string)=>Number(v).toLocaleString('vi-VN')+' km'):'')+'. Nếu phát hiện hư hỏng thì sửa chữa theo kết quả kiểm tra; bảo dưỡng định kỳ không thay thế việc chẩn đoán lỗi.');
 else if(p.gearContrast)pieces.push('Chưa chắc do hộp số đâu bạn. Với nhiều xe số tự động, khi động cơ đang nổ và xe đứng yên, giữ số D tạo thêm tải so với số N. Việc hết rung khi chuyển sang số N là dấu hiệu cần phân biệt động cơ hoạt động không đều, chân máy/chân hộp số và hệ thống truyền động; riêng dấu hiệu này chưa chứng minh hộp số hỏng.');
 else if(labels)pieces.push('Các dấu hiệu '+labels+(p.warning?' kèm đèn Check Engine':'')+' cần được xem xét cùng nhau, không nên vội thay linh kiện theo một triệu chứng riêng lẻ.');
 else pieces.push('Mình chưa đủ căn cứ để phân biệt các nguyên nhân bạn nêu. Gara nên kiểm tra trực tiếp hiện tượng và dữ liệu chẩn đoán trước khi quyết định sửa chữa.');
 if(p.goal==='safe_to_drive')pieces.push('Mình chưa thể xác nhận xe còn an toàn để chạy tiếp. Nếu hiện tượng nghiêm trọng hoặc có đèn cảnh báo đỏ, hãy dừng an toàn và gọi hỗ trợ.');
 if(p.symptoms.includes('fuel')||p.symptoms.includes('power')||p.warning)pieces.push('Nên đọc mã lỗi và dữ liệu động cơ'+(p.warning?' khi đèn Check Engine xuất hiện':'')+', kiểm tra hệ thống đánh lửa (nếu là động cơ xăng), cấp nhiên liệu, đường nạp khí và cảm biến theo kết quả. '+(p.symptoms.includes('fuel')?'Đối chiếu thêm mức tiêu hao, áp suất lốp và tình trạng phanh.':''));
 if(p.gearContrast)pieces.push('So sánh vòng tua và mức rung khi giữ số D với số N. Nếu động cơ chạy đều nhưng thân xe vẫn rung, gara nên kiểm tra chân máy, chân hộp số và truyền động trước khi kết luận cần sửa hộp số.');
 // Other known symptoms use independent curated guidance; no repeated question.
 for(const [key,,label] of signals){if(!p.symptoms.includes(key)||['fuel','power'].includes(key)||key==='vibration'&&p.gearContrast)continue;const f=facts(p.context);const condition=key==='vibration'?[p.stationary?'đứng yên':'',f.slow?'chạy chậm':'',f.braking?'khi phanh':'',f.accel?'khi tăng tốc':'',f.hotOnly?'máy nóng, máy nguội không bị':'',f.ac?'bật điều hòa':'',f.plugReplaced?'đã thay bugi':''].filter(Boolean).join(' '):key==='start'?[f.cold?'máy nguội':'',f.click?'tạch tạch':'',f.crank?'máy đề vẫn quay':''].filter(Boolean).join(' '):'';const ref=generalReference({...c,query:[label,condition,c.slots.model,c.slots.year].filter(Boolean).join(' '),goal:'check'});if(ref){const body=ref.answer.split('\n\n')[0].replace(/ Cần kiểm tra xe thực tế mới xác định được nguyên nhân\.$/,'');if(!pieces.some(x=>jaccard(x,body)>.72))pieces.push(body);}else if(key==='noise')pieces.push('Với tiếng kêu, cần xác định vị trí và lúc phát ra tiếng (đứng yên, đánh lái hay chạy xe) trước khi chọn hạng mục kiểm tra.');else if(key==='brake')pieces.push('Nếu phanh bất thường, ưu tiên kiểm tra hệ thống phanh và không chạy thử khi chưa bảo đảm an toàn.');else if(key==='steering')pieces.push('Nếu tay lái nặng hoặc xe lệch hướng, nhờ gara kiểm tra lốp, hệ thống lái và treo.');else if(key==='ac')pieces.push('Nếu điều hòa không mát, cần kiểm tra khả năng làm lạnh và luồng gió, tránh nạp gas khi chưa xác định nguyên nhân.');}
 if(p.maintenanceDecision)pieces.push('Các hạng mục thay định kỳ cần căn cứ sổ bảo dưỡng đúng xe và những lần đã làm, không mặc định tất cả phải thay ở mốc này.');
 if(p.warningFlash)pieces.unshift('Nếu đèn Check Engine đang nhấp nháy, hãy dừng ở nơi an toàn và gọi hỗ trợ; không tiếp tục chạy khi xe mất công suất nghiêm trọng.');
 else if(p.warning||p.symptoms.includes('power'))pieces.push('Nếu đèn Check Engine nhấp nháy hoặc xe mất công suất nghiêm trọng, nên dừng an toàn và gọi hỗ trợ.');
 if(p.symptoms.includes('cooling')||p.symptoms.includes('brake'))pieces.push('Nếu xe quá nhiệt hoặc phanh bất thường nghiêm trọng, nên dừng an toàn và gọi hỗ trợ.');
 const q=diagnosisQuestion(c,p);return {status:'answered',answer:pieces.filter(Boolean).join('\n\n')+(q?'\n\n'+q:''),sources:[],missingSlots:[],suggestedActions:[]};
}
export function newInformationOnly(answer:string,previous:string):string{
 if(!previous)return answer;
 const old=new Set(previous.split(/\n+|(?<=[.!?])\s+/).map(normalize).filter(Boolean));
 const paras=answer.split(/\n\n+/);let fresh=0;
 const result=paras.map(p=>/^[-•]|\n[-•]|^\d+[.)]/.test(p)?p:p.split(/(?<=[.!?])\s+/).filter(sentence=>{
  const n=normalize(sentence);if(!n)return false;
  // Only remove verbatim repetition, never remove a new observation, caution,
  // qualification, ordered step, or follow-up question.
  if(!old.has(n)){if(!sentence.endsWith('?')&&n.length>24)fresh++;return true;}
  return sentence.endsWith('?')||n.length<35||/\b(khong|chua|neu|dung|an toan|canh bao|truoc khi|chi khi|phu thuoc|ket luan)\b/.test(n)||/^[-•]|^\d+[.)]/.test(sentence);
 }).join(' ')).filter(Boolean).join('\n\n');
 return fresh&&result.length>=50?result:answer;
}
