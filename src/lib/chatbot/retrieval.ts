import type { ChatEnv, Chunk, Classification } from './types';
import { normalize, tokens } from './text';
import { embed, deadline } from './ai';
import { expressions, coverage, phraseMatch, cleanKnowledge } from './query';
import { technicalIntents } from './dialogue';
import { dtcChunk } from './dtc';
import { topic, conditions } from './technical-policy';
import { applicabilityIssue,evidenceQuality } from './applicability';
import { vehicleEntities } from './vehicle-dictionary';
export function rrf(lists:{id:string}[][],weights:number[]){const scores=new Map<string,number>();lists.forEach((list,i)=>list.forEach((v,j)=>scores.set(v.id,(scores.get(v.id)||0)+(weights[i]??1)/(60+j+1))));return [...scores].sort((a,b)=>b[1]-a[1]).map(([id])=>id);}
const productIntents=new Set(['product_search','product_compatibility']);
const businessIntents=new Set(['service_inquiry','company_info','contact_location','business_hours','warranty_insurance']);
function metadata(row:Chunk){try{return JSON.parse(row.metadata_json)||{};}catch{return {};}}
export function rerank(query:string,c:Classification,lists:Chunk[][]):Chunk[]{
 const ids=rrf(lists,[0.55,0.45,0.7]), all=new Map(lists.flat().map(r=>[r.id,r])), seen=new Set<string>(), docs=new Map<string,number>();
 return ids.map((id,i)=>{const row=all.get(id)!, m=metadata(row),content=cleanKnowledge(row.content);const n=normalize(row.title+' '+content), title=normalize(row.title), lexical=coverage(query,n), phrase=phraseMatch(query,n), titlePhrase=phraseMatch(query,title);const sem=lists[1]?.some(r=>r.id===id), exact=c.slots.error_code&&tokens(n).includes(normalize(c.slots.error_code));
 const modelMatch=!!c.slots.model&&n.includes(normalize(c.slots.model));
 const titleVehicle=vehicleEntities(row.title).model;
 const qt=topic(query), dt=topic(row.title+' '+content), qc=conditions(query), dc=conditions(row.title);
 const collection=row.collection||row.document_id.split(':')[0];
 let score=(ids.length-i)/Math.max(ids.length,1)*0.15+lexical*0.4+(phrase?0.35:0)+(titlePhrase?0.25:0)+(sem?0.10+0.15*Math.max(0,Math.min(1,((lists[1]?.find(r=>r.id===id)?.semanticScore??0.55)-0.55)/0.45)):0)+(modelMatch?0.15:0)+(exact?0.6:0);
 if(technicalIntents.has(c.intent)){
 if(applicabilityIssue(query,row.title,c.intent==='maintenance_advice'?content:'',c))score=-4;
 if(evidenceQuality(row.title)==='case')score-=0.08;
 score+=collection==='posts'?0.12:0;if(['products','services','pages'].includes(collection))score-=0.25;
 const recall=/\b(trieu hoi|khuyen mai|uu dai|trien lam|su kien)\b/.test(title)||/thong-bao-trieu-hoi|uu-dai-va-khuyen-mai|tin-tuc-o-to/.test(JSON.stringify(m.taxonomies||{}));
 if(recall&&!/\b(trieu hoi|khuyen mai|uu dai)\b/.test(normalize(query)))score=-2;
 if(qt&&['no_start','fuel','vibration','crank_sensor'].includes(qt)&&qt!==dt)score=-2;
 if(qt==='vibration'&&(qc.low&&(dc.high||dc.idle&&!dc.low||dc.accel&&!dc.low||/\b(?:40|50|60|70|80|90|100|120) ?(?:km|50|60|70|80|90)\b/.test(title))||qc.high&&dc.low||qc.accel&&(dc.idle||dc.braking)&&!dc.accel||qc.idle&&dc.accel&&!dc.idle))score=-2;
 if(qt&&qt===topic(row.title))score+=0.28;
 if(qt==='vibration'&&(qc.low&&dc.low||qc.accel&&dc.accel||qc.idle&&dc.idle))score+=0.65;
 }
 if(productIntents.has(c.intent)&&collection==='products')score+=0.25;
 if(businessIntents.has(c.intent)&&['pages','services'].includes(collection))score+=0.24;
 if(['contact_location','company_info','business_hours','warranty_insurance'].includes(c.intent)&&collection!=='pages'&&collection!=='services')score=-1;
 if(c.intent==='contact_location'&&/\b(lien he|dia chi)\b/.test(title))score+=0.8;
 if(c.intent==='company_info'&&/\b(gioi thieu|cong ty)\b/.test(title))score+=0.5;
 if(c.slots.model&&titleVehicle&&titleVehicle!==c.slots.model)score-=c.intent==='maintenance_advice'?1.2:0.8;
 if(c.intent==='maintenance_advice'&&c.slots.model&&c.slots.mileage&&!modelMatch)score=-2;
 if(c.intent==='maintenance_advice'){const maintenance=/\b(bao duong|bao tri|dinh ky|thay dau|thay nhot)\b/;if(maintenance.test(title))score+=0.45;else if(!maintenance.test(n))score-=0.65;else score-=0.18;}
 const crank=/\b(cam bien truc co|cam bien truc khuyu|cam bien vi tri truc khuyu)\b/.test(normalize(query));
 if(crank&&!/\b(cam bien truc co|cam bien truc khuyu|cam bien vi tri truc khuyu|crankshaft position sensor)\b/.test(n))score=-1;
 if(c.intent==='component_function'&&/\b(tac dung|chuc nang|vai tro|la gi|hoat dong)\b/.test(title))score+=0.25;
 const componentGroups=[['bugi','bu gi','spark plug'],['ac quy','binh dien','battery'],['cam bien truc co','cam bien truc khuyu','cam bien vi tri truc khuyu','crankshaft position sensor'],['cam bien truc cam','camshaft position sensor'],['bom xang','bom nhien lieu'],['may de','cu de','starter'],['loc dau','loc nhot']];
 const qn=normalize(query);for(const group of componentGroups){if(!group.some(x=>` ${qn} `.includes(` ${x} `)))continue;const contains=(s:string)=>group.some(x=>` ${s} `.includes(` ${x} `));if(!contains(n))score=-1;else if(contains(title))score+=0.3;else score-=0.1;}
 if(c.intent==='component_location'&&!/\b(vi tri|nam o|duoc lap|gan tren|lap dat|o phia|tren than)\b/.test(n))score=-2;
 
 
 if(m.reliability==='dated-promotion')score-=0.3;
 if(m.isDemo===true && productIntents.has(c.intent))score=-1;
 if(/\b(khuyen mai|uu dai|trien lam|su kien)\b/.test(title)&&technicalIntents.has(c.intent))score-=0.3;
 // Distinguish no-start from engine running; no-start phrases are positive evidence, not stopwords.
 const noStart=/\b(khong no|khong khoi dong|may khong len|khong bat lua)\b/.test(normalize(query));
 if(noStart&&!phrase&&!exact)score-=0.42;
 if(noStart&&!titlePhrase&&/\b(khi no may|dang no may)\b/.test(title))score-=0.2;
 if(c.intent==='product_compatibility'&&(!modelMatch||m.compatibilityVerified!==true||collection!=='products'))score=-1;
 if(c.intent==='error_code_lookup'&&c.slots.error_code&&!exact)score=-1;
 if(technicalIntents.has(c.intent)&&! /\b(trieu hoi|khuyen mai|uu dai)\b/.test(normalize(query))&&/\b(trieu hoi|khuyen mai|uu dai)\b/.test(title))score=-2;
 return {row:{...row,content},score,lexical,sem,phrase,exact};}).filter(x=>x.row.content.trim()&&x.score>=0.23&&(x.lexical>=0.24||x.sem||x.phrase||x.exact)).sort((a,b)=>b.score-a.score).flatMap(({row})=>{const key=normalize(row.content);const count=docs.get(row.document_id)||0;if(seen.has(key)||count>=1)return [];seen.add(key);docs.set(row.document_id,count+1);return [row];}).slice(0,6);
}
export interface RetrievalTrace {keyword_count?:number;phrase_count?:number;semantic_count?:number;selected_count?:number;retrieval_ms?:number;semantic_status?:string;exact_lookup?:boolean;selected?:{id:string;semantic?:number;coverage:number}[];}
export async function retrieve(env:ChatEnv,query:string,version:string,c:Classification,trace:RetrievalTrace={}):Promise<Chunk[]>{
 const started=Date.now();
 const finish=(rows:Chunk[])=>{trace.selected_count=rows.length;trace.retrieval_ms=Date.now()-started;trace.selected=rows.map(r=>({id:r.id,semantic:r.semanticScore,coverage:Number(coverage(query,r.title+" "+r.content).toFixed(3))}));return rows;};
 const exact=c.intent==='error_code_lookup'?c.slots.error_code:productIntents.has(c.intent)?c.slots.part_number:undefined;
 const x=expressions(query); const db=env.CHATBOT_DB;
 const select=`SELECT c.id,c.document_id,c.content,d.title,d.url,d.metadata_json,d.collection FROM knowledge_chunks c JOIN knowledge_documents d ON d.id=c.document_id AND d.version=c.version`;
 const scope=['contact_location','company_info','business_hours','warranty_insurance'].includes(c.intent)?" AND d.collection IN ('pages','services')":'';
 const keyword=async(expression:string)=>expression?(await db.prepare(`${select} JOIN knowledge_fts f ON f.chunk_id=c.id AND f.version=c.version WHERE knowledge_fts MATCH ? AND c.version=?${scope} ORDER BY bm25(knowledge_fts,0,0,6,4,3,2,1) LIMIT 30`).bind(expression,version).all<Chunk>()).results:[];
 if(exact){const rows=await keyword('"'+normalize(exact)+'"');const filtered=rows.filter(r=>tokens(r.title+' '+r.content).includes(normalize(exact))); const local=dtcChunk(c);trace.exact_lookup=true;trace.keyword_count=rows.length;trace.semantic_status='bypass_exact';return finish([...(local?[local]:[]),...rerank(query,c,[filtered,[],[]])].slice(0,6));}
 const semanticPromise=(async()=>{if(!env.CHATBOT_VECTOR||!env.AI){trace.semantic_status='unavailable';return [];}try{const v=await embed(env,query,false,3500);const matches=await deadline(env.CHATBOT_VECTOR.query(v,{topK:25,namespace:version,returnMetadata:'none'}),3500);trace.semantic_status='ok';const ids=matches.matches.filter(m=>m.score>=0.55).map(m=>m.id);if(!ids.length)return [];const rows=(await db.prepare(`${select} WHERE c.version=? AND c.id IN (${ids.map(()=>'?').join(',')})`).bind(version,...ids).all<Chunk>()).results;return ids.flatMap(id=>rows.filter(r=>r.id===id).map(r=>({...r,semanticScore:matches.matches.find(m=>m.id===id)?.score})));}catch{trace.semantic_status='error';console.warn('[vq-chat] semantic retrieval unavailable');return [];}})();
 const [broad,phrase,semantic]=await Promise.all([keyword(x.broad),keyword(x.phrase),semanticPromise]);trace.keyword_count=broad.length;trace.phrase_count=phrase.length;trace.semantic_count=semantic.length;return finish(rerank(query,c,[broad,semantic,phrase]));
}
