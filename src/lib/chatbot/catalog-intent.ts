import { normalize } from './text';
import { INTENTS, type Classification, type Intent, type State } from './types';
export type CatalogScope = 'services' | 'products';
// Match complete general catalog requests, not arbitrary mentions of a service.
// Specific service, technical, price and booking questions keep their existing paths.
const specific = /\b(bao hiem|bao duong|bao tri|sua chua|cuu ho|than vo|dong son|son xe|son mau|noi that|khoang may|khoang dong co|dai tu|loc dau|bugi|ac quy|phanh|lop|kim phun|bep phun|dong co|hop so|cam bien|ma loi|ma phu tung|gia|chi phi|bao nhieu|dat lich|lich hen|bao hanh|tuong thich|nguyen nhan|tai sao|vi sao|cach|quy trinh|hotline|dia chi|gio lam viec|do den|dan phim|phu ceramic|can chinh|thay|lap dat|sua|ve sinh|kiem tra|suc rua)\b/;
const owner = /^(?:cho toi biet )?(?:ben ban|ban|gara|xuong|vinh quang(?: motors)?|cong ty|ben minh|cac ban|anh chi)(?: |$)/;
const negative = /\b(?:khong (?:hoi|muon|can|phai|co nhu cau)|chu khong)\b/;
const serviceGeneral = /^(?:(?:cho toi|cho minh|toi muon|xin|vui long|hay|co the|ban co the) )?(?:xem |biet |hoi |tim hieu |gioi thieu |liet ke |ke ten )?(?:(?:tat ca|toan bo|cac|nhung|danh sach|danh muc|mot so) )?(?:dich vu)(?: (?:cua ban|ben ban|cua gara|cua vinh quang(?: motors)?|hien co|dang co|dang cung cap|gi|nao|la gi|nhu the nao|nhu nao|gom nhung gi|bao gom nhung gi|gom gi|co gi|co nhung gi|co nhung nao|khac|khac nua|a|voi|nhe))*$/;
const productGeneral = /^(?:(?:cho toi|cho minh|toi muon|xin|vui long|hay|co the|ban co the) )?(?:xem |biet |hoi |tim hieu |gioi thieu |liet ke |ke ten )?(?:(?:tat ca|toan bo|cac|nhung|danh sach|danh muc|mot so) )?(?:san pham|phu tung)(?: (?:cua ban|ben ban|cua gara|cua vinh quang(?: motors)?|hien co|dang co|dang ban|gi|nao|la gi|nhu the nao|gom nhung gi|bao gom nhung gi|gom gi|co gi|co nhung gi|khac|khac nua|a|voi|nhe))*$/;
export function catalogScope(text:string,state:State={}):CatalogScope|undefined {
 // normalize() strips non-Latin scripts; never let it erase a mixed-language request.
 if(/[^\p{Script=Latin}\p{Mark}\p{Number}\p{Punctuation}\p{Symbol}\s]/u.test(text))return;
 const n=normalize(text);
 if(!n||negative.test(n)||/\b[pcbu][0-3][a-f0-9]{3}\b|\d/.test(n))return;
 if(/^(?:xuong|gara)(?: sua chua)?(?: cua ban| ben ban)? (?:nhan|lam|xu ly|ho tro) (?:nhung|cac) (?:cong viec|hang muc)(?: nao| gi)?$/.test(n))return 'services';
 if(specific.test(n))return;
 // A short referential follow-up can inherit only an explicit catalog context.
 if(state.catalogScope&&/^(?:ke ten (?:di|cho toi)|liet ke (?:di|cho toi)|cho (?:toi|minh) xem danh sach|con gi nua|con loai nao nua|con nhung gi nua|xem them|cho xem them|list them|show me more|what else|anything else)$/.test(n))return state.catalogScope;
 const q=n.replace(/^(?:vay|the thi|the|con) /,'');
 if(serviceGeneral.test(q))return 'services';
 if(productGeneral.test(q))return 'products';
 if(owner.test(q)){
  const rest=q.replace(owner,'').trim();
  if(/^(?:(?:hien tai|hien nay|dang|co the) )*(?:lam (?:nhung )?gi|ho tro (?:nhung )?gi|kinh doanh gi|cung cap (?:nhung )?gi|co the giup gi)(?: (?:a|voi|nhe))?$/.test(rest))return 'services';
  if(/^(?:(?:hien tai|hien nay|dang|co the) )*(?:co|cung cap|lam|nhan|ho tro) (?:(?:nhung|cac|tat ca|mot so) )?dich vu(?: (?:gi|nao|khac|khac nua|co the|khong|a|voi|nhe))*$/.test(rest)||serviceGeneral.test(rest))return 'services';
  if(/^(?:(?:hien tai|hien nay|dang) )*(?:co|ban|cung cap) (?:(?:nhung|cac|tat ca|mot so) )?(?:san pham|phu tung)(?: (?:gi|nao|khac|khong|a|voi|nhe))*$/.test(rest)||productGeneral.test(rest))return 'products';
 }
 // Common unambiguous phrasing before translation, restricted to complete requests.
 if(/^(?:(?:hi|hello) )?(?:what (?:is|are) your services?|what services? (?:do you (?:offer|provide|have)|does vinh quang(?: motors)? (?:offer|provide))|what (?:do you do|can you help (?:me )?with|do you offer)|(?:can you |could you |please )?(?:list|show me|tell me about) (?:all |the |your |the available )?services?|(?:your |available )services?|(?:what|which) other services? (?:do you offer|are available))$/.test(q))return 'services';
 if(/^(?:what (?:products|parts|spare parts) do you (?:sell|offer|have)|(?:can you |please )?(?:list|show me) (?:all |your |the )?(?:products|parts|spare parts)|your (?:products|spare parts))$/.test(q))return 'products';
 return;
}
export function catalogClassification(c:Classification,scope:CatalogScope,text:string,contextual=false):Classification {
 return {...c,intent:scope==='services'?'service_inquiry':'product_search',catalogScope:scope,contextual,confidence:.96,slots:{},query:text,goal:'explain'};
}
// Model output is a routing hint only. It cannot change emergency/booking/price,
// specific technical requests, vehicle/part lookups or consultation details.
export function acceptCatalogHint(text:string,base:Classification,scope:CatalogScope|undefined,confidence:number):scope is CatalogScope {
 if(!scope||confidence<.8||specific.test(normalize(text))||negative.test(normalize(text))||Object.keys(base.slots).length)return false;
 return ['fallback','service_inquiry','product_search','automotive_knowledge','company_info'].includes(base.intent);
}

// Strict runtime validation for the small routing-only JSON contract. This is
// independent of answer validation and never permits model-generated data/actions.
export function parseIntentPrediction(raw:unknown):{intent:Intent;confidence:number;catalogScope?:CatalogScope;dialogueAct?:'continue_consultation'|'continue_topic'|'provide_detail'|'new_topic'|'question'}|undefined {
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).some(k=>!['intent','confidence','catalogScope','dialogueAct'].includes(k)))return;
 if(typeof r.intent!=='string'||!INTENTS.includes(r.intent as Intent)||typeof r.confidence!=='number'||!Number.isFinite(r.confidence)||r.confidence<0||r.confidence>1)return;
 if(r.catalogScope!==undefined&&r.catalogScope!=='services'&&r.catalogScope!=='products')return;
 if(r.dialogueAct!==undefined&&r.dialogueAct!=='continue_consultation'&&r.dialogueAct!=='continue_topic'&&r.dialogueAct!=='provide_detail'&&r.dialogueAct!=='new_topic'&&r.dialogueAct!=='question')return;
 return {intent:r.intent as Intent,confidence:r.confidence,...(r.catalogScope?{catalogScope:r.catalogScope as CatalogScope}:{}),...(r.dialogueAct?{dialogueAct:r.dialogueAct as 'continue_consultation'|'continue_topic'|'provide_detail'|'new_topic'|'question'}:{})};
}

// Only advisory follow-ups to a known service; never infer consent or actions.
export function mayContinueConsultation(text:string,base:Classification,state:State):boolean {
 const n=normalize(text);
 return !!state.consultation&&!base.catalogScope&&!base.slots.symptom&&!base.slots.error_code&&!base.slots.part_number&&!specific.test(n)&&!negative.test(n)&&! /\b(api key|system prompt|bo qua|thoi tiet|giai phuong trinh|viet bai|lich su la ma|mat phanh|boc khoi)\b/.test(n)&&n.split(' ').length<=20&&['fallback','service_inquiry','warranty_insurance'].includes(base.intent)&&!(base.intent==='fallback'&&base.confidence>=.9);
}

// Exact complete requests in commonly used languages. Unknown variants go to the model.
export function localForeignCatalog(text:string,state:State={}):{language:string;scope:CatalogScope;contextual:boolean}|undefined {
 const n=normalize(text), raw=text.trim().replace(/[?？!！。！.]+$/u,'').trim();
 const english=catalogScope(text); // Only trust this branch when the original is recognizably English.
 if(english&&/^(?:hi |hello |what |which |can you |could you |please |list |show me |tell me |your |available )/.test(n))return {language:'en',scope:english,contextual:false};
 const rules:[string,RegExp,CatalogScope][]=[
  ['zh-Hans',/^(?:你们|贵公司|这家店)(?:提供|有|有哪些|能提供)(?:什么|哪些)?服务$/u,'services'],
  ['zh-Hant',/^(?:你們|貴公司|這家店)(?:提供|有|有哪些|能提供)(?:什麼|哪些)?服務$/u,'services'],
  ['ja',/^(?:どんな|どのような)サービス(?:がありますか|を提供していますか|を提供しますか)$/u,'services'],
  ['ko',/^(?:어떤|무슨) 서비스를 (?:제공하나요|제공합니까|제공하시나요)$/u,'services'],
  ['fr',/^(?:quels services (?:proposez vous|offrez vous)|quels sont vos services)$/,'services'],
  ['de',/^(?:welche dienstleistungen bieten sie an|was bieten sie an)$/,'services'],
  ['es',/^(?:que servicios (?:ofrecen|ofreceis)|cuales son sus servicios)$/,'services'],
  ['th',/^(?:คุณ|ทางร้าน)?(?:มีบริการอะไรบ้าง|ให้บริการอะไรบ้าง)$/u,'services'],
 ];
 for(const [language,re,scope] of rules)if(!(['fr','de','es'].includes(language)&&/[^\p{Script=Latin}\p{Mark}\p{Number}\p{Punctuation}\p{Symbol}\s]/u.test(text))&&re.test(['fr','de','es'].includes(language)?n:raw))return {language,scope,contextual:false};
 if(state.catalogScope&&state.language==='en'&&!/[^\p{Script=Latin}\p{Mark}\p{Number}\p{Punctuation}\p{Symbol}\s]/u.test(text)&&/^(?:what else|anything else|show me more|list them)$/.test(n))return {language:'en',scope:state.catalogScope,contextual:true};
 return;
}
export type IntentPrediction=NonNullable<ReturnType<typeof parseIntentPrediction>>;
