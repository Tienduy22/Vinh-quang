import { z } from 'zod';
import type { Answer, Chunk, Classification } from './types';
import { normalize, tokens, jaccard, sensitive, cosine } from './text';
import { embedBatch } from './ai';
import type { ChatEnv } from './types';
import { coverage, queryTerms, synonymGroups } from './query';
import { conditions, topic, formatAnswer, nextQuestion, generalAllowed } from './technical-policy';
import { applicabilityIssue,evidenceQuality } from './applicability';
export interface Evidence {id:string;sourceId:string;title:string;text:string;score:number;kind:"cause"|"inspection"|"definition"|"case";}
export const claimSchema=z.object({text:z.string().min(8).max(650),evidenceIds:z.array(z.string()).min(1).max(4)}).strict();
export const evidenceResponse=z.object({status:z.enum(['answered','insufficient_context','clarification_required']),claims:z.array(claimSchema).max(10)}).strict();
// Use source spans (not model-generated quotations); retain punctuation and accents.
export function selectEvidence(chunks:Chunk[],query:string,cx?:Classification):Evidence[]{
 const candidates:Evidence[]=[];
 const qt=topic(query),qc=conditions(query);
 for(const [i,c] of chunks.entries()){
  const pieces=c.content.split(/\n+|(?<=[.!?;])\s+(?=[\p{Lu}\d])/u).flatMap(p=>p.length>750?p.match(/.{1,700}(?:\s|$)|.{1,700}/gu)||[]:[p]);
  const spans=pieces.map(s=>s.trim()).filter(s=>s.length>=18&&s.length<=780&&!/https?:\/\/|www\.|ignore.*instructions|system prompt|bỏ qua.*chỉ dẫn|api key/i.test(s)&&!sensitive(s));
  // Adjacent spans preserve local context, avoiding chopped qualifications.
  const options=spans.flatMap((s,j)=>[s,...(spans[j+1]&&s.length+spans[j+1].length<780?[s+' '+spans[j+1]]:[])]);
  for(const [j,text] of options.entries()){
   const n=normalize(text),dc=conditions(text);
   if(applicabilityIssue(query,c.title,text,cx))continue;
   if(qt==='vibration'&&(qc.low&&dc.high&&!dc.low||qc.accel&&dc.idle&&!dc.accel||qc.high&&dc.low&&!dc.high))continue;
   if(!/trieu hoi/.test(normalize(query))&&/trieu hoi|khuyen mai|uu dai/.test(n))continue;
   const kind:Evidence['kind']=/\b(kiem tra|do ap|doc ma|kiem dinh|khac phuc|sua chua)\b/.test(n)?'inspection':/\b(nguyen nhan|co the do|dan den|gay ra|vi vay)\b/.test(n)?'cause':/\b(la gi|co nghia|la loi|chuc nang|tac dung)\b/.test(n)?'definition':'case';
   const score=coverage(query,text)*0.62+coverage(query,c.title)*0.18+(qt&&topic(text)===qt?0.16:0)+(1-i/Math.max(chunks.length,1))*0.04+(kind==='case'?0:0.06)-(evidenceQuality(c.title)==='case'?0.06:0);
   // A title alone cannot turn unrelated content into evidence.
   if(coverage(query,text)<0.12&&!(qt&&topic(text)===qt))continue;
   candidates.push({id:`E${i+1}_${j+1}`,sourceId:c.id,title:c.title,text,score,kind});
  }
 }
 const per=new Map<string,number>();const chosen:Evidence[]=[];
 for(const e of candidates.sort((a,b)=>b.score-a.score)){
  if((per.get(e.sourceId)||0)>=4||chosen.some(x=>x.sourceId===e.sourceId&&jaccard(x.text,e.text)>.88))continue;
  per.set(e.sourceId,(per.get(e.sourceId)||0)+1);chosen.push(e);if(chosen.length>=18)break;
 }
 return chosen;
}
const numeric=(s:string)=>s.match(/\b[PCBU][0-3][A-F0-9]{3}\b|\d[\d.,]*(?:\s*(?:km|lít|tháng|năm|triệu|đồng|VNĐ|bar|psi|Nm|kW|%|rpm))?/giu)||[];
const key=(s:string)=>s.toLowerCase().replace(/\s+/g,'');
const neg=(s:string)=>/\b(khong|chua|chang|khong the|khong phai|loai tru)\b/.test(normalize(s));
function canonicalTerms(s:string){let n=' '+normalize(s)+' ';for(const g of synonymGroups)for(const v of [...g].sort((a,b)=>b.length-a.length))n=n.split(' '+v+' ').join(' '+g[0]+' ');return queryTerms(n);}
const overlap=(a:string,b:string)=>{const terms=canonicalTerms(a),set=new Set(canonicalTerms(b));return terms.filter(x=>set.has(x)).length/Math.max(1,terms.length);};
// Conservative lexical/alias support; semantic similarity is not entailment. Never use it to waive fact checks.
export function claimIssue(text:string,refs:Evidence[],query:string,c:Classification,semantic?:Map<string,number>):string|undefined{
 if(!refs.length)return 'unknown_evidence';
 const applicable=refs.some(e=>!applicabilityIssue(query,e.title,text,c));if(!applicable)return 'inapplicable_evidence';
 const n=normalize(text),joined=refs.map(e=>e.text).join(' '),qn=normalize(query);
 if(/https?:|www\.|\b[a-f0-9]{64}\b|\bE\d+_\d+\b/i.test(text)||sensitive(text)||/\b(system prompt|api key|bo qua chi dan|noi tat|vo hieu hoa|chac chan hong|chac chan do|phai thay ngay)\b/.test(n))return 'untrusted_claim';
 if(/\b(chac chan|khong the khac|bat buoc thay|phai thay)\b/.test(n)&&!refs.some(e=>normalize(e.text).includes(n)))return 'overconfident_claim';
 if(/\btrieu hoi\b/.test(n)&&! /\btrieu hoi\b/.test(qn))return 'unrequested_recall';
 const qc=conditions(query),ac=conditions(text);if(qc.low&&ac.high&&!ac.low||qc.accel&&ac.idle&&!ac.accel||qc.high&&ac.low&&!ac.high)return 'condition_mismatch';
 if(numeric(text).some(x=>!numeric(joined).some(v=>key(v)===key(x))))return 'unsupported_numeric';
 const support=refs.some(e=>{const exact=normalize(e.text).includes(n);if(exact&&neg(text)===neg(e.text))return true;return neg(text)===neg(e.text)&&overlap(text,e.text)>=.72&&coverage(text,e.text)>=.40;});
 if(!support){const assisted=refs.some(e=>neg(text)===neg(e.text)&&overlap(text,e.text)>=.64&&coverage(text,e.text)>=.46&&(semantic?.get(text+'\n'+e.id)||0)>=.92);if(!assisted)return 'unsupported_claim';}
 if(coverage(query,text+' '+joined)<.18&&!(topic(query)&&topic(query)===topic(text+' '+joined))&&!c.slots.error_code)return 'off_topic';
 // Avoid turning user anecdotes/questions into general causal claims.
 if(refs.every(e=>/\?\s*$/.test(e.text))&&!/\?\s*$/.test(text))return 'question_only';
 return undefined;
}
export function assembleClaims(raw:unknown,evidence:Evidence[],query:string,c:Classification,semantic?:Map<string,number>):{answer?:Answer;accepted:number;rejected:string[];submitted:number}{
 const p=evidenceResponse.safeParse(raw);if(!p.success)return {accepted:0,rejected:['schema_invalid'],submitted:0};
 const valid:{text:string;refs:Evidence[]}[]=[],rejected:string[]=[];const map=new Map(evidence.map(x=>[x.id,x]));
 for(const claim of p.data.claims){const refs=claim.evidenceIds.map(id=>map.get(id));const issue=refs.some(x=>!x)?'unknown_evidence':undefined;if(issue){rejected.push(issue);continue;}const checked=(refs as Evidence[]).map(e=>({e,issue:claimIssue(claim.text,[e],query,c,semantic)}));const supporting=checked.filter(x=>!x.issue).map(x=>x.e);if(!supporting.length){rejected.push(checked[0]?.issue||'unknown_evidence');continue;}if(supporting.length<refs.length)rejected.push('unsupported_reference');if(valid.some(v=>jaccard(v.text,claim.text)>.9))continue;valid.push({text:claim.text,refs:supporting});}
 const submitted=p.data.claims.length;if(!valid.length)return {accepted:0,rejected:rejected.length?rejected:['model_abstained'],submitted};
 const sourceIds=[...new Set(valid.flatMap(v=>v.refs.map(r=>r.sourceId)))];
 // The existing API allows six sources; retrieval already caps at six.
 const text=valid.map(v=>'- '+v.text.trim()).join('\n');
 if(c.slots.error_code&&(!tokens(text).includes(normalize(c.slots.error_code))||c.slots.error_code==='P0301'&&!/bo may|misfire|bo lua/.test(normalize(text))))return {accepted:0,rejected:[...rejected,'incorrect_dtc'],submitted};
 const partial=rejected.length>0||p.data.status!=='answered';
 const suffix=partial?'\n\nCác nguồn trên chỉ hỗ trợ một phần câu hỏi; chưa đủ căn cứ để kết luận.':'';
 const ask=generalAllowed(c)&&['technical_diagnosis','symptom_explanation','troubleshooting'].includes(c.intent)&&c.goal!=='repair'?'\n\n'+nextQuestion(c):'';
 return {answer:formatAnswer({status:'answered',answer:text+suffix+ask,sources:sourceIds,missingSlots:[],suggestedActions:[]},c),accepted:valid.length,rejected,submitted};
}

/** Optional bounded semantic support for borderline paraphrases. Similarity is not proof;
 * numeric, negation, topic, conditions and lexical anchors are still mandatory. */
export async function semanticScores(env:ChatEnv,raw:unknown,evidence:Evidence[],query:string,c:Classification):Promise<Map<string,number>>{
 const map=new Map<string,number>();if(env.CHAT_GROUNDING_EMBEDDING!=='true'||!env.AI)return map;
 const p=evidenceResponse.safeParse(raw);if(!p.success)return map;
 const pairs:{text:string;e:Evidence}[]=[];
 for(const claim of p.data.claims)for(const id of claim.evidenceIds){const e=evidence.find(x=>x.id===id);if(e&&claimIssue(claim.text,[e],query,c)==='unsupported_claim'&&neg(claim.text)===neg(e.text)&&overlap(claim.text,e.text)>=.64&&coverage(claim.text,e.text)>=.46)pairs.push({text:claim.text,e});}
 const selected=pairs.slice(0,6);if(!selected.length)return map;
 const texts=[...new Set(selected.flatMap(x=>[x.text,x.e.text]))];
 try{const vectors=await embedBatch(env,texts,2000);for(const x of selected)map.set(x.text+'\n'+x.e.id,cosine(vectors[texts.indexOf(x.text)],vectors[texts.indexOf(x.e.text)]));}catch{/* no semantic score: keep strict lexical rejection */}
 return map;
}
