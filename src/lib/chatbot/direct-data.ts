import type {Answer,ChatEnv,Chunk,Classification} from './types';
import {normalize} from './text';
import {coverage} from './query';
import {catalogScope} from './catalog-intent';
import {serviceTitle, type ServiceKey} from './consultation';
export async function findPublishedService(env:ChatEnv,version:string,key:ServiceKey):Promise<Chunk|undefined>{
 const rows=(await env.CHATBOT_DB.prepare("SELECT id,title,url,content,metadata_json,collection FROM knowledge_documents WHERE version=? AND collection='services' AND indexed=1 ORDER BY title LIMIT 100").bind(version).all<any>()).results;
 const row=rows.find(d=>{try{return !JSON.parse(d.metadata_json).isDemo&&normalize(d.title)===normalize(serviceTitle(key));}catch{return false;}});return row?{...row,document_id:row.id}:undefined;
}
const aliases=[['sua chua than vo','than vo','dong son','go han than vo'],['tu van bao hiem','bao hiem'],['bao duong dinh ky','bao duong'],['cuu ho giao thong','cuu ho'],['ve sinh cong nghiep noi that','ve sinh noi that'],['ve sinh khoang dong co','rua khoang may','ve sinh khoang may'],['son mau xe','son xe'],['sua chua cap trung dai tu','dai tu']];
export function serviceMatch(question:string,title:string){const q=normalize(question),t=normalize(title);const hit=(v:string,p:string)=>(' '+v+' ').includes(' '+p+' ');let score=0;for(const group of aliases)if(group.some(x=>hit(q,x))&&hit(t,group[0]))score=Math.max(score,0.9);if(t.length>=8&&hit(q,t))score=1;return score|| (coverage(t,q)>=0.8&&t.split(' ').length>=3?0.8:0);}
export async function directBusiness(env:ChatEnv,version:string,c:Classification,message:string):Promise<{answer:Answer;chunks:Chunk[]}|undefined>{
 const n=normalize(message);
 const scope=c.catalogScope||catalogScope(message);
 const listService=c.intent==='service_inquiry'&&scope==='services';
 const listProducts=c.intent==='product_search'&&scope==='products'&&!c.slots.model&&!c.slots.part_number;
 if(c.intent==='contact_location'){
  const snapshot=await env.CHATBOT_DB.prepare("SELECT metadata_json FROM knowledge_versions WHERE id=? AND status='active'").bind(version).first<{metadata_json:string}>();
  let menus:any[]=[];try{menus=JSON.parse(snapshot?.metadata_json||'{}').menuDetails||[];}catch{}
  const menu=Array.isArray(menus)?menus.find(m=>m.name==='shell-contact'):undefined;
  const contact:string[]=(Array.isArray(menu?.items)?menu.items:[]).filter((x:any)=>x.type==='custom'&&typeof x.label==='string'&&typeof x.customUrl==='string'&&(/^(tel:|mailto:)/i.test(x.customUrl)||/^https:\/\/www\.google\.com\/maps\//.test(x.customUrl))).map((x:any)=>String(x.label).replace(/[\r\n]/g,' ').trim()).filter(Boolean);
  const page=await env.CHATBOT_DB.prepare("SELECT id,title,url,content,metadata_json,collection FROM knowledge_documents WHERE version=? AND collection='pages' AND indexed=1 AND (title LIKE '%Liên hệ%' OR url LIKE '%/lien-he%') LIMIT 1").bind(version).first<any>();
  const selected=/\bhotline.*tu van|so.*tu van\b/.test(n)?contact.filter(t=>/tu van/.test(normalize(t))):/\bdia chi\b/.test(n)?contact.filter(t=>/\d+.*(?:duong|pho|ha noi)/.test(normalize(t))):contact;
  if(contact.length&&page)return {answer:{status:'answered',answer:'Bạn có thể liên hệ Vinh Quang Motors theo thông tin trên website:\n'+[...new Set(selected.length?selected:contact)].map(t=>'- '+t).join('\n'),sources:[page.id],missingSlots:[],suggestedActions:[]},chunks:[{...page,document_id:page.id}]};
 }
 const serviceIntent=c.intent==='service_inquiry'||c.intent==='warranty_insurance'&&/\bbao hiem\b/.test(n)&&!/\bbao hanh\b/.test(n);
 if(serviceIntent&&!listService){
  const rows=(await env.CHATBOT_DB.prepare("SELECT id,title,url,content,metadata_json,collection FROM knowledge_documents WHERE version=? AND collection='services' AND indexed=1 ORDER BY title LIMIT 100").bind(version).all<any>()).results.filter(d=>{try{return !JSON.parse(d.metadata_json).isDemo;}catch{return false;}});
  const matches=rows.map(d=>({d,score:serviceMatch(message,d.title)})).filter(x=>x.score>=0.8).sort((a,b)=>b.score-a.score);
  if(matches.length){const top=matches[0].score;const chunks:Chunk[]=matches.filter(x=>x.score>=top-.1).slice(0,4).map(({d})=>({...d,document_id:d.id}));return {answer:{status:'answered',answer:'Có nhé. Bạn có thể tham khảo dịch vụ sau tại Vinh Quang Motors:\n'+chunks.map(d=>'- '+d.title).join('\n')+'\nBạn có thể xem chi tiết dịch vụ qua liên kết nguồn; chi phí và phạm vi thực hiện cần nhân viên xác nhận theo xe.',sources:chunks.map(d=>d.id),missingSlots:[],suggestedActions:[]},chunks};}
  // Availability questions must not hallucinate from a loosely related article.
  if(/\b(co|ho tro|cung cap|nhan lam)\b/.test(n))return {answer:{status:'handoff_required',answer:'Tôi chưa tìm được dịch vụ khớp trong danh mục đã công bố. Bạn có thể liên hệ Vinh Quang để xác nhận.',sources:[],missingSlots:[],suggestedActions:['contact_service']},chunks:[]};
 }
 if(c.intent==='warranty_insurance'&&/\bbao hanh\b/.test(n)&&!/\b(mitsubishi|phu tung chinh hieu)\b/.test(n)){
  const page=await env.CHATBOT_DB.prepare("SELECT id,title,url,content,metadata_json,collection FROM knowledge_documents WHERE version=? AND collection='pages' AND indexed=1 AND (url='/bao-hanh/' OR url='/bao-hanh') LIMIT 1").bind(version).first<any>();
  if(page)return {answer:{status:'answered',answer:'Chính sách bảo hành sửa chữa cần đối chiếu hạng mục và điều kiện cụ thể. Bạn có thể xem trang Bảo hành của Vinh Quang và yêu cầu nhân viên xác nhận thời hạn, phạm vi và trường hợp loại trừ. Chính sách phụ tùng chính hãng không mặc nhiên áp dụng cho mọi dịch vụ.',sources:[page.id],missingSlots:[],suggestedActions:[]},chunks:[{...page,document_id:page.id}]};
 }
 if(!listService&&!listProducts)return;
 const collection=listService?'services':'products';
 const docs=(await env.CHATBOT_DB.prepare('SELECT id, title, url, content, metadata_json, collection FROM knowledge_documents WHERE version=? AND collection=? AND indexed=1 ORDER BY title LIMIT 100').bind(version,collection).all<any>()).results.filter(d=>{try{return !JSON.parse(d.metadata_json).isDemo;}catch{return false;}});
 if(!docs.length)return {answer:{status:'handoff_required',answer:`Tôi chưa tìm được danh mục ${listService?'dịch vụ':'phụ tùng'} đã công bố. Bạn có thể liên hệ nhân viên để xác nhận.`,sources:[],missingSlots:[],suggestedActions:['contact_service']},chunks:[]};
 const chunks:Chunk[]=docs.slice(0,6).map(d=>({...d,document_id:d.id}));
 const titles=[...new Set(docs.map(d=>String(d.title).replace(/[\r\n]/g,' ').trim()).filter(Boolean))];
 const shown=titles.slice(0,listService?30:12);
 return {answer:{status:'answered',answer:`Vinh Quang Motors có các ${listService?'dịch vụ':'phụ tùng'} sau:\n${shown.map(t=>'- '+t).join('\n')}${titles.length>shown.length?'\nĐây là một phần danh mục phụ tùng.':''}\n\nBạn quan tâm đến hạng mục nào? Mình tư vấn thêm nhé.`,sources:chunks.map(c=>c.id),missingSlots:[],suggestedActions:[]},chunks};
}
