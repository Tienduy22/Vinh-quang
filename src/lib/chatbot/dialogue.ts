import type { Classification, Slots, State } from './types';
import { normalize } from './text';
import {facts,subject} from './automotive-core';
export const technicalIntents = new Set(['technical_diagnosis','symptom_explanation','troubleshooting','automotive_knowledge','component_function','component_location','maintenance_advice','error_code_lookup']);
export const vehicleKeys = ['brand','model','year','engine','mileage'] as const;
export function vehicleOnly(s:Slots={}):Slots {return Object.fromEntries(vehicleKeys.flatMap(k=>s[k]?[[k,s[k]]]:[]));}
export function isCorrection(n:string){return /\b(toi hoi|em hoi|minh hoi|y toi|y em|khong phai|chi hoi|chu khong)\b/.test(n);}
export function generalQuestion(n:string){return /^(?:(?:toi|em|minh) hoi )?(?:tai sao|vi sao|nguyen nhan|o to|xe o to)\b/.test(n)&&!/\b(xe (toi|em|minh|nay|do)|cua (toi|em|minh)|vay|the thi)\b/.test(n);}
const ellipticalGoal=(n:string)=>/^(?:(?:vay|the thi) )?(?:cach khac phuc|khac phuc|cach sua|sua the nao|kiem tra va khac phuc|kiem tra the nao|cach kiem tra|lam sao khac phuc|xu ly the nao)(?: (?:the nao|nhu the nao|ra sao|a|nhe))?$/.test(n);
// A short diagnostic detail often omits the symptom entirely. Only inherit an
// established diagnostic topic, never a new vehicle, DTC or business action.
export function diagnosticDetail(n:string,s:Slots,state:State){
 if(!state.intent||!['technical_diagnosis','symptom_explanation','troubleshooting'].includes(state.intent)||!state.question||!subject(state.question)||s.model||s.brand||s.year||s.error_code||s.part_number||n.split(' ').length>28)return false;
 if(/\b(bao gia|chi phi|bao hiem|bao hanh|dat lich|cuu ho|dia chi|hotline|dich vu|phu tung|mat phanh|boc khoi|la gi|nguyen ly|chuc nang|tac dung|o dau|api key|system prompt|bo qua)\b/.test(n))return false;
 const t=n.replace(/^(?:(?:nhung|tuy nhien|con|va|the thi|vay|neu|toi|minh|em|xe toi) )+/, '');
 const newSubject=subject(t);if(newSubject&&newSubject!==subject(state.question))return false;
 return /^(?:(?:chi |van )?(?:xay ra |bi |rung |giat )?(?:luc|khi) (?:may (?:da )?(?:nong|nguoi)|bat dieu hoa|tat dieu hoa|mo dieu hoa|chay cham|tang toc|dap phanh|dung yen|vao so)|(?:da |vua |moi )?(?:thay|kiem tra|ve sinh) (?:bugi|bu gi|mobin|mo bin|bo bin|kim phun|bep phun|chan may|loc gio)(?: |$)|(?:may (?:da )?(?:nong|nguoi)|bat dieu hoa|tat dieu hoa|den check engine|vong tua)\b)/.test(t);
}
export function continuation(n:string,s:Slots,state:State){
 if(!state.intent||isCorrection(n)||generalQuestion(n))return false;
 if(diagnosticDetail(n,s,state))return true;
 if(technicalIntents.has(state.intent)&&ellipticalGoal(n)&&!s.model&&!s.error_code&&!s.part_number)return true;
 if(state.stage==="clarification"&&technicalIntents.has(state.intent)&&/^(den tap lo|den check engine|khong sang den|chi khi|luc may|khi may|may de|co tieng|khong co tieng)\b/.test(n)&&!s.model)return true;
 if(/^(vay|the thi|the |con |neu |da |van |roi |dung |khong co |chi keu |may de |co quay|dong y|ok$)/.test(n))return true;
 if(/\b(xe (toi|em|minh|nay|do)|cua (toi|em|minh))\b/.test(n)&&!s.model)return true;
 if(state.stage==='clarification'&&/^(khong|co|vang|dung|may de|chi keu|van quay|quay|khi|luc|xe dung|xe chay)\b/.test(n)&&!s.model)return true;
 if(state.stage&&n.split(' ').length<=8&&(s.model||s.year||s.mileage||s.service_type)&&!s.symptom)return true;
 return state.intent==='booking_request'&&state.stage==='time'&&/\b(ngay|mai|thu|gio|\d+h)\b/.test(n);
}
export function applyContext(text:string,c:Classification,state:State):Classification{
 const n=normalize(text),correction=isCorrection(n),priorVehicle=state.vehicle||vehicleOnly(state.slots),newVehicle=vehicleOnly(c.slots);
 const changed=!!(newVehicle.model&&priorVehicle.model&&newVehicle.model!==priorVehicle.model||newVehicle.brand&&priorVehicle.brand&&newVehicle.brand!==priorVehicle.brand||newVehicle.year&&priorVehicle.year&&newVehicle.year!==priorVehicle.year);
 const refer=continuation(n,c.slots,state), follow=refer&&!correction&&(!changed||state.stage==='vehicle'||state.stage==='clarification');
 const genericFollow=(/^(vay|the thi|the |con )\b/.test(n)||ellipticalGoal(n))&&!c.slots.symptom&&!c.slots.error_code&&!c.slots.part_number&&!c.slots.model;
 const slotReply=!!state.stage&&((c.intent==='fallback'&&follow)||state.intent==='booking_request'&&state.stage==='service'&&c.intent==='maintenance_advice');
 const explicitNewBusiness=c.intent!==state.intent&&c.confidence>=.9&&(c.intent==='roadside_assistance'||['service_inquiry','warranty_insurance','product_search','product_compatibility','contact_location','business_hours','company_info','price_inquiry','booking_request'].includes(c.intent)&&/\b(dich vu|bao hiem|bao hanh|phu tung|san pham|dia chi|hotline|so dien thoai|gio lam viec|gio mo cua|cong ty|bao gia|chi phi|dat lich)\b/.test(n));
 const explicitTechnical=!!state.intent&&!technicalIntents.has(state.intent)&&technicalIntents.has(c.intent)&&c.confidence>=.9&&(/\b(abs|esp|ebd|cvt|common rail|dong co|hop so|cam bien|bugi|ac quy|may de|phanh|ma loi)\b/.test(n)||!!c.slots.symptom||!!c.slots.error_code);
 const differentSymptom=!!(c.slots.symptom&&subject(text)&&subject(state.question||'')&&subject(text)!==subject(state.question||'')&&/\b(?:xe (?:bi|cua|khac)|o to bi|dong co bi|co hien tuong)\b/.test(n));
 const newTechnicalSubject=differentSymptom||c.confidence>=.9&&technicalIntents.has(c.intent)&&(/\b[pcbu][0-3][a-f0-9]{3}\b/.test(n)&&c.slots.error_code!==state.slots?.error_code||['automotive_knowledge','component_function','component_location'].includes(c.intent)&&/\b(la gi|nguyen ly|hoat dong|chuc nang|tac dung|vai tro|vi tri|o dau|nam dau)\b/.test(n)&&!ellipticalGoal(n));
 const detail=diagnosticDetail(n,c.slots,state)&&['fallback','technical_diagnosis','symptom_explanation','troubleshooting','maintenance_advice'].includes(c.intent);
 const sameCase=!!state.intent&&['technical_diagnosis','symptom_explanation','troubleshooting','maintenance_advice'].includes(state.intent)&&['technical_diagnosis','symptom_explanation','troubleshooting','maintenance_advice'].includes(c.intent)&&!!state.question&&!changed&&!correction&&!c.slots.error_code&&!c.slots.part_number&&!/\b(xe khac|chiec khac|la gi|nguyen ly|chuc nang|tac dung)\b/.test(n)&&/\b(xe (?:nay|do|luc nay|toi cung|minh cung)|cung chiec xe|ngoai ra|con bi them|them trieu chung)\b/.test(n);
 const inherit=(follow||sameCase)&&(!newTechnicalSubject||sameCase)&&!explicitTechnical&&!explicitNewBusiness&&!!state.intent&&(sameCase||detail||slotReply||genericFollow||c.intent==='fallback'||(technicalIntents.has(state.intent)&&technicalIntents.has(c.intent)&&state.stage==='clarification'&&/^(may de|chi keu|van quay|quay|khong co|co |den tap lo|den check engine|khong sang den|chi khi|luc may|khi may)/.test(n)));
 const intent=inherit?state.intent!:c.intent;
 const carry=(follow||sameCase)&&(!newTechnicalSubject||sameCase)&&!changed&&!!state.intent&&(inherit||technicalIntents.has(intent)&&technicalIntents.has(state.intent)&&!/\b(ma loi|bao duong|cam bien)\b/.test(n));
 const slots={...(carry?priorVehicle:{}),...(inherit&&!changed?state.slots:{}),...c.slots};
 const query=[inherit?state.question:'',text,...Object.values(slots)].filter(Boolean).join(' ').slice(0,3000);
 const goal:Classification["goal"]=/\b(khac phuc|sua the nao|cach sua|xu ly|lam gi|thay the)\b/.test(n)?"repair":/\b(kiem tra|chan doan|nhan biet)\b/.test(n)?"check":/\b(nguyen nhan|tai sao|vi sao|do dau)\b/.test(n)?"cause":"explain";
 return {...c,intent,slots,contextual:carry||inherit,correction,query,goal,confidence:inherit?0.93:c.confidence};
}
export function nextState(c:Classification,message:string,state:State):State{
 return {intent:c.intent,slots:c.slots,diagnosticFacts:facts(c.query||message),vehicle:vehicleOnly(c.slots),question:c.contextual&&!c.correction&&c.intent===state.intent?[state.question,message].filter(Boolean).join(' ').slice(-2500):message,fallbackCount:c.contextual?state.fallbackCount||0:0};
}

// A model may propose continuing a technical subject, but the server owns the
// context and never accepts invented slots or a new action from that hint.
export function semanticTechnicalFollow(text:string,base:Classification,state:State,predicted:Classification['intent'],confidence:number,act?:string):Classification|undefined {
 if(confidence<.82||!state.intent||!technicalIntents.has(state.intent)||!state.question||!['continue_topic','provide_detail'].includes(act||'')||!technicalIntents.has(predicted))return;
 const n=normalize(text),s=base.slots,prior=state.slots||{},vehicle=state.vehicle||vehicleOnly(prior);
 if(isCorrection(n)||generalQuestion(n)||base.catalogScope||base.confidence>=.9&&!technicalIntents.has(base.intent)||s.error_code||s.part_number||s.model&&s.model!==vehicle.model||s.brand&&s.brand!==vehicle.brand||s.year&&vehicle.year&&s.year!==vehicle.year)return;
 // Require explicit referential language or a short answer to a pending diagnostic question.
 // A fresh self-contained technical question must never be silently merged into old data.
 if(/\b(?:api key|system prompt|bo qua|thoi tiet|chinh tri|viet bai|giai phuong trinh|dat lich|bao gia|mat phanh|boc khoi|dia chi|bao hiem|phu tung|dich vu)\b/.test(n))return;
 if(/\b(?:abs|esp|ebd|cvt|common rail|cam bien|bugi|hop so)\b/.test(n)&&/\b(?:la gi|nguyen ly|hoat dong|chuc nang|tac dung|o dau|vi tri)\b/.test(n))return;
 const referential=/^(?:vay|the thi|con |dieu do|hien tuong (?:do|nay)|van |chi |no |khi |luc |vi the|ban co the giai thich|giai thich them|noi them|them chi tiet)\b/.test(n);
 if(s.symptom&&subject(text)&&subject(state.question)!==subject(text)&&/\b(?:xe (?:bi|cua|khac)|o to bi|dong co bi|co hien tuong)\b/.test(n))return;
 if(!referential&&!(state.stage==='clarification'&&n.split(' ').length<=18&&!/\b(?:la gi|tai sao|vi sao|nguyen nhan|o dau|chuc nang|tac dung)\b/.test(n)))return;
 const merged={...vehicle,...prior,...s};
 return {...base,intent:state.intent,confidence,contextual:true,slots:merged,query:[state.question,text,...Object.values(merged)].filter(Boolean).join(' ').slice(0,3000),goal:base.goal||'explain',semanticTopicContinuation:true};
}
