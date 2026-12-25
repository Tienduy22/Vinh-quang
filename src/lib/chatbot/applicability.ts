import type {Classification} from './types';
import {normalize} from './text';
import {facts,subject} from './automotive-core';
import {vehicleEntities} from './vehicle-dictionary';
export function scope(c:Classification){return c.slots.model?'vehicle':c.slots.brand?'brand':'general';}
export function applicabilityIssue(query:string,title:string,claim:string,c?:Classification):string|undefined{
 const q=normalize(query), t=normalize(title+' '+claim), a=facts(query),b=facts(title+' '+claim),s=subject(query);
 const model=c?.slots.model||vehicleEntities(query).model,sourceModel=vehicleEntities(title).model||vehicleEntities(claim).model;
 if(model&&sourceModel&&model!==sourceModel)return 'different_vehicle';
 const sourceYear=normalize(title).match(/\b(?:19[89]\d|20[0-3]\d)\b/)?.[0];if(model&&sourceModel===model&&c?.slots.year&&sourceYear&&c.slots.year!==sourceYear)return 'different_vehicle_year';
 if(c?.slots.brand&&vehicleEntities(title).brand&&c.slots.brand!==vehicleEntities(title).brand)return 'different_brand';
 if(/\b(mat do tham thau|dau moi it bi dot chay|dong dien xong vao)\b/.test(normalize(claim)))return 'imprecise_terminology';
 if(model&&/\b(day cao ap|bo chia dien|delco)\b/.test(normalize(claim))&&!/\b(day cao ap|bo chia dien|delco)\b/.test(q))return 'unverified_vehicle_equipment';
 const claimText=normalize(claim);
 if(/\b(ve sinh hong ga|rua hong ga)\b/.test(claimText)&&!/\b(ve sinh hong ga|rua hong ga)\b/.test(q))return 'unrequested_repair_history';
 if(/\b(thao bo van hang nhiet|van hang nhiet bi thao|thao van hang nhiet)\b/.test(claimText)&&!/\b(thao.*van hang nhiet|van hang nhiet.*thao)\b/.test(q))return 'unrequested_repair_history';
 if(s==='start'&&/\b(den check khong sang|den check engine khong sang|hong hop ecu)\b/.test(claimText)&&!/\b(den check.*khong sang|khong sang den check|ecu)\b/.test(q))return 'unrequested_condition';
 if(s==='start'&&((b.hot&&!a.hot)||(b.cold&&!a.cold)||/\b(bo may|qua nhiet)\b/.test(t)&&! /\b(bo may|qua nhiet|nong may)\b/.test(q)))return 'unrequested_condition';
 if(s==='start'&&/\b(dai tu may|sau khi dai tu|thao coc am|thao coc binh)\b/.test(t)&&!/\b(dai tu|thao coc)\b/.test(q))return 'unrequested_repair_history';
 if(s==='fuel'&&/\b(so sanh|so san|so tu dong|hop so tu dong|at va|mt va)\b/.test(t)&&!/\b(so sanh|so san|so tu dong|hop so tu dong)\b/.test(q))return 'comparison_not_symptom';
 if(s==='vibration'){
  if(a.hotOnly&&b.cold&&!b.hot&&!b.hotOnly&&/\b(?:chi|khi|luc) may nguoi\b/.test(t))return 'different_temperature_condition';
  for(const key of ['braking','gear','ac','accel','idle','slow'] as const)if(b[key]&&!a[key]&&Object.entries(a).some(([k,v])=>['braking','gear','ac','accel','idle','slow'].includes(k)&&v))return 'different_condition';
  if(a.braking&&!b.braking&&!/\b(dia phanh|ma phanh|moay o|he thong phanh)\b/.test(t))return 'missing_brake_context';
  if(a.ac&&a.idle&&!b.ac&&!/\b(may nen|bu ga|tai dieu hoa)\b/.test(t))return 'missing_ac_context';
  if(a.gear&&!b.gear&&!/\b(hop so|chan may|chan hop so)\b/.test(t))return 'missing_gear_context';
 }
 if(c?.intent==='maintenance_advice'&&!/\b(bao duong|bao tri|dinh ky|thay dau|thay nhot|lich bao duong)\b/.test(t))return 'not_maintenance';
 if(c?.intent==='component_function'||s==='abs'&&/\b(hoat dong|nguyen ly|la gi)\b/.test(q)){if(/\b(bao loi|den bao|den abs|gap loi|bi loi)\b/.test(t)&&!/\b(tac dung|chuc nang|nguyen ly|chong bo cung)\b/.test(normalize(claim)))return 'fault_not_definition';}
 if(c?.slots.error_code==='P0301'&&/\b(khong danh lua|mat danh lua)\b/.test(normalize(claim)))return 'misfire_not_ignition';
 return;
}
export function evidenceQuality(title:string){const n=normalize(title);return /\b(hoi|can tu van|giup em|bac nao|e can)\b/.test(n)?'case':/\b(nguyen ly|huong dan|bao duong|chuc nang|tac dung)\b/.test(n)?'explanation':'reference';}
/** Coverage is a gate for composing answers, not a claim of semantic entailment. */
export function missingConcepts(c:Classification,answer:string):string[]{const n=normalize(answer.split('\n').filter(line=>!line.trim().endsWith('?')&&!line.startsWith('Các nguồn trên')).join(' ')),q=c.query||'',f=facts(q),s=subject(q);const needed:Record<string,RegExp>={};
 if(s==='start'){if(!f.click&&!f.crank&&!f.cold){needed.no_crank=/\b(khong quay|tach tach)\b/;needed.crank=/\b(may de quay|van quay)\b/;needed.electric=/\b(ac quy|may de)\b/;needed.combustion=/\b(nhien lieu|danh lua|ap suat nen)\b/;}else if(f.click){needed.electric=/\b(ac quy|coc binh|day mass)\b/;if(f.dashKnown)needed.voltage=/\b(dien ap|sut ap|duoi tai)\b/;}else needed.inspection=/\b(kiem tra|doc ma|do ap)\b/;}
 if(s==='fuel'){needed.operating=/\b(dieu kien|tuyen duong|muc tieu hao)\b/;needed.mechanical=/\b(lop|phanh)\b/;needed.engine=/\b(cam bien|kim phun|nhien lieu)\b/;}
 if(s==='vibration'){if(f.hotOnly)needed.temperature=/\b(may nong|may da nong|may nguoi|dong co nong|nhiet do)\b/;if(f.braking){needed.brake=/\b(dia phanh|ma phanh)\b/;needed.wheel=/\b(moay o|banh xe|treo|lai)\b/;}else if(f.gear){needed.mount=/\b(chan may|chan hop so)\b/;needed.transmission=/\b(hop so|thuy luc)\b/;}else if(f.ac&&f.idle){needed.load=/\b(tai|bu ga|vong tua)\b/;needed.ac=/\b(may nen|dieu hoa)\b/;}else {needed.engine=/\b(danh lua|dong co bo may|bo may|nhien lieu)\b/;needed.drivetrain=/\b(truyen dong|chan may|banh xe)\b/;needed.inspection=/\b(kiem tra|doc ma|phan biet)\b/;}}
 if(s==='battery'){needed.signs=/\b(de cham|tach tach|den toi)\b/;needed.voltage=/\b(dien ap|he thong sac)\b/;}
 if(s==='tire'){needed.alignment=/\b(do chum|goc dat banh|camber)\b/;needed.pressure=/\b(ap suat)\b/;needed.suspension=/\b(treo|lai)\b/;}
 if(s==='steering'){needed.steering=/\b(tro luc|ro tuyn|lai)\b/;needed.inspection=/\b(kiem tra|phan biet)\b/;}
 if(s==='ac'){needed.cooling=/\b(moi chat|gas|may nen)\b/;needed.airflow=/\b(quat|cua tron gio)\b/;needed.inspection=/\b(kiem tra|do ap)\b/;}
 if(s==='stall'){needed.safety=/\b(dung|tap vao|an toan|cuu ho)\b/;needed.inspection=/\b(kiem tra|doc ma)\b/;}
 if(s==='cooling'){needed.cooling=/\b(quat|ket nuoc|nuoc lam mat)\b/;needed.safety=/\b(dung xe|dung an toan)\b/;}
 if(s==='maintenance'||c.intent==='maintenance_advice'){needed.oem=/\b(so bao duong|nha san xuat|tai lieu)\b/;needed.interval=/\b(kilomet|km|thoi gian|lich su)\b/;}
 if(s==='abs'){needed.function=/\b(chong bo cung|khoa banh)\b/;needed.operation=/\b(ap suat|toc do banh)\b/;}
 if(c.goal==='check'||c.goal==='repair')needed.inspection=/\b(kiem tra|do |doc ma|quan sat|doi chieu)\b/;
 return Object.entries(needed).filter(([,re])=>!re.test(n)).map(([key])=>key);
}
