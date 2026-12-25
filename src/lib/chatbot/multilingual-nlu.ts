import type { State } from './types';
import { normalize } from './text';
import { slots } from './classifier';

// Closed dialogue acts only. Never infer consent from a model hint or a substring.
export function closedEnglishAct(text:string,state:State):string|undefined {
 if(/[^\p{Script=Latin}\p{Mark}\p{Number}\p{Punctuation}\p{Symbol}\s]/u.test(text))return;
 const n=normalize(text);
 if(state.intent==='booking_request'&&state.stage==='consent'){
  if(/^(yes(?: i agree| please| go ahead)?|i agree|i consent|sure|okay|ok|go ahead)$/.test(n))return 'Đồng ý';
  if(/^(no(?: thanks| thank you)?|i do not agree|i don t agree|not now|cancel)$/.test(n))return 'Không đồng ý';
 }
 if(state.consultation){
  if(/^(i (?:need|want|would like) (?:your )?(?:advice|consultation|guidance)|please advise(?: me)?|can you advise me|i need your help)$/.test(n))return 'Tôi cần bạn tư vấn';
  if(state.consultation.service==='insurance'){
   if(/^(?:for )?(?:personal|private|family) use$|^personal$/.test(n))return 'Xe cá nhân';
   if(/^(?:for )?(?:business|commercial) use$|^commercial$/.test(n))return 'Xe kinh doanh';
   if(/^(?:i (?:want|would like) to )?renew(?: my (?:car )?insurance)?$/.test(n))return 'Tôi muốn gia hạn bảo hiểm';
   if(/^(?:is|are) (?:flood|water)(?: damage)? covered(?: by (?:my |the )?insurance)?$|^does (?:my |the )?insurance cover (?:flood|water) damage$/.test(n))return 'Bảo hiểm có chi trả thiệt hại do ngập nước không?';
  }
 }
}
export function consentAct(text:string):'yes'|'no'|undefined {
 const n=normalize(text);
 if(/^(?:vang |da |co |toi )?(?:dong y|chap thuan|chap nhan|xac nhan|ok|okay|duoc|nhat tri)(?: (?:toi )?(?:dong y|chuyen sang form|mo form))?$|^(?:co|vang|da|duoc roi)$/.test(n))return 'yes';
 if(/^(?:khong|khong dong y|toi khong dong y|khong chap nhan|chua muon|huy|khong can|khong muon|de sau)(?: (?:dat lich|chuyen sang form|mo form))?$/.test(n))return 'no';
}
// Keep the original scope. Only canonicalize complete short requests or add a
// synonym to an already explicit symptom. No invented vehicle/diagnosis/consent.
export function normalizeVietnamese(text:string,state:State,foreign:boolean):string {
 const n=normalize(text);
 if(state.intent==='booking_request'&&state.stage==='consent'){
  const act=consentAct(text);if(act)return act==='yes'?'Đồng ý':'Không đồng ý';
 }
 if(state.consultation){
  if(/^(?:(?:toi|minh|em) )?(?:can|muon|mong muon|xin) (?:duoc |nhan |co |ban )?(?:su tu van|loi khuyen|tu van|su huong dan)(?: (?:tu ban|cua ban|cho toi|them))?$|^(?:hay|xin|vui long) (?:tu van|cho toi loi khuyen)(?: cho toi)?$/.test(n))return 'Tôi cần bạn tư vấn';
  if(state.consultation.service==='insurance'){
   if(/^(?:(?:su dung|dung|xe|cho|de|muc dich|phuc vu) )*(?:muc dich )?(?:ca nhan|rieng tu|gia dinh)$/.test(n))return 'Xe cá nhân';
   if(/^(?:(?:su dung|dung|xe|cho|de|muc dich|phuc vu) )*(?:muc dich )?(?:kinh doanh|thuong mai)$/.test(n))return 'Xe kinh doanh';
   if(/\b(gia han|tai tuc|vat chat xe|bao ve vat chat|ngap nuoc|lu lut|thuy kich|mien thuong|boi thuong)\b/.test(n)&&!(/\b(bao hiem|khong phai|khong hoi|khong muon|khong can|ma loi|dat lich|bao gia|chi phi|bao hanh)\b/.test(n))&&!slots(text).error_code&&!slots(text).symptom)return 'Bảo hiểm: '+text;
  }
 }
 if(!foreign)return text;
 // Match only general no-start questions, not descriptions with extra conditions.
 if(/^(?:(?:tai sao|vi sao|ly do|nguyen nhan) )?(?:(?:xe o to|xe hoi|o to|xe|dong co)(?: cua (?:toi|minh))? )?(?:khong the|khong) (?:khoi dong(?: duoc)?|no may|no|bat dau(?: chay)?)(?: (?:la gi|do dau|vi sao|tai sao))?$/.test(n)||/^(?:tai sao|vi sao) (?:dong co )?(?:xe|xe hoi|o to)(?: cua toi)? (?:khong the|khong) khoi dong(?: duoc)?$/.test(n))return 'Nguyên nhân ô tô không nổ máy là gì?';
 if(/\b(?:phanh (?:da )?(?:bi )?(?:hong|mat tac dung|khong hoat dong|khong an)|he thong phanh (?:bi )?(?:hong|mat tac dung|that bai)|phanh (?:da )?that bai)\b/.test(n)&&! /\b(?:khong bi|khong phai|gia su|neu)\b/.test(n))return text+' (mất phanh)';
 return text;
}
export function englishBrakeEmergency(text:string):boolean {
 const n=normalize(text);
 return /\b(?:my|our|the) brakes? (?:have |has |just |suddenly |have just )?(?:failed|stopped working|gone out|are not working|is not working)\b/.test(n)&&! /\b(?:if|what if|hypothetical|not failed|never failed|did not fail)\b/.test(n);
}
