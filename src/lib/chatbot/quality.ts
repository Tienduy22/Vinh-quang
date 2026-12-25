import type {Answer,Classification} from './types';
import {coreDtc,coreKnowledge,subject} from './automotive-core';
import {generalReference} from './technical-policy';
import {missingConcepts} from './applicability';
import {normalize,jaccard} from './text';
import {coverage} from './query';
import {planDiagnosis} from './complex-diagnosis';
export function wantsEvidence(message:string){return /\b(nguon|bai viet|dan chung|tai lieu|tham khao tren web|vinh quang)\b/.test(normalize(message));}
/** Fast path is limited to curated coverage; exact OEM specifications and explicit source requests still retrieve. */
export function coreFastPath(c:Classification,message:string):Answer|undefined{
 if(planDiagnosis(c,message))return;
 const n=normalize(message);if(wantsEvidence(message)||c.correction||/\b(thong so|chinh xac|ma phu tung|oem|chinh hang|luc siet|dung tich|vi tri cu the|trieu hoi|bao gia|bao hanh)\b/.test(n))return;
 if(c.intent==='error_code_lookup')return coreDtc(c);
 const ref=generalReference(c);if(!ref)return;
 const s=subject(c.query||message);
 // Curated reference covers general principles and known common patterns. Vehicle-specific requests stay on RAG except broad maintenance guidance.
 const curated=!!coreKnowledge(c)||c.intent==='component_location'&&/\b(cam bien truc co|cam bien truc khuyu)\b/.test(normalize(c.query||message))&&!c.slots.model;
 if(!curated||missingConcepts(c,ref.answer).length&&c.intent!=='maintenance_advice')return;
 if(c.intent==='maintenance_advice'&&c.slots.mileage)return ref;
 if(c.slots.model&&['technical_diagnosis','troubleshooting','symptom_explanation','component_location'].includes(c.intent))return;
 if(s==='vibration'&&!/\b(vao so|dap phanh|khi phanh|bat dieu hoa|chay cham|tang toc|toc do thap|khong tai)\b/.test(normalize(c.query||message)))return;
 return ref;
}
export function utilityIssue(claim:string,query:string,base:string,c:Classification):string|undefined{
 const n=normalize(claim),q=normalize(query);
 if(/\b(mat do tham thau|dau moi it bi dot chay|dong dien xong vao)\b/.test(n))return 'imprecise_terminology';
 if(/\b(day cao ap|bo chia dien|delco)\b/.test(n)&&c.slots.model&&!/\b(day cao ap|bo chia dien|delco)\b/.test(q))return 'unverified_vehicle_equipment';
 const conditionPairs:[RegExp,RegExp][]=[[/\b(ve sinh hong ga|rua hong ga)\b/,/\b(ve sinh hong ga|rua hong ga)\b/],[/\b(thao bo van hang nhiet|van hang nhiet bi thao|thao van hang nhiet)\b/,/\b(thao.*van hang nhiet|van hang nhiet.*thao)\b/],[/\b(den check khong sang|den check engine khong sang|hong hop ecu)\b/,/\b(den check.*khong sang|khong sang den check|ecu)\b/]];
 if(conditionPairs.some(([a,b])=>a.test(n)&&!b.test(q)))return 'unsupported_context';
 if(/\b(abs)\b/.test(q)&&/\b(hoat dong|nguyen ly|la gi)\b/.test(q)&&/\b(loi|hong|khong chinh xac)\b/.test(n)&&! /\b(loi|hong)\b/.test(q))return 'off_goal';
 const lines=base.split(/\n+|(?<=[.!?;])\s+/).filter(x=>x.length>12&&!x.endsWith('?'));
 if(lines.some(x=>jaccard(x,claim)>.72||coverage(claim,x)>=.9)||coverage(claim,base)>=.9)return 'redundant';
 // Require topic anchor in the claim itself, rather than only its source title.
 if(coverage(query,claim)<.12&&(!subject(query)||subject(query)!==subject(claim))&&!c.slots.error_code)return 'low_utility';
 return;
}
