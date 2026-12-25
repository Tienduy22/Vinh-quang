import type {ChatEnv} from './types';
import {embeddingId} from './types';
import {embedCachedBatch} from './ai';
import {hash} from './text';
const DEFAULT_MODEL='@cf/baai/bge-m3';
function ordered(value:any):any{if(Array.isArray(value))return value.map(ordered);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,ordered(value[k])]));return value;}
export function equalMetadata(old:Record<string,any>,fresh:Record<string,any>){const a={...old},b={...fresh};delete a._vqEmbeddingModel;delete b._vqEmbeddingModel;return JSON.stringify(ordered(a))===JSON.stringify(ordered(b));}
export function compatibleModel(old:Record<string,any>,model:string){return (old._vqEmbeddingModel||DEFAULT_MODEL)===model;}
export async function activeBase(env:ChatEnv){const r=await env.CHATBOT_DB.prepare("SELECT v.id,v.metadata_json FROM knowledge_versions v JOIN knowledge_sync_state s ON s.active_version=v.id WHERE s.id=1 AND v.status='active'").first<{id:string;metadata_json:string}>();if(!r)return;try{return {id:r.id,metadata:JSON.parse(r.metadata_json||'{}') as Record<string,any>};}catch{return;}}
/** All rows are scanned, but identical snapshots never create embeddings or vectors. */
export async function unchangedSnapshot(env:ChatEnv,version:string,metadata:Record<string,any>,base?:Awaited<ReturnType<typeof activeBase>>){if(!base||!compatibleModel(base.metadata,embeddingId(env))||!equalMetadata(base.metadata,metadata))return false;
 const db=env.CHATBOT_DB;const different=await db.prepare(`SELECT 1 AS changed FROM knowledge_documents n LEFT JOIN knowledge_documents o ON o.version=? AND o.id=n.id WHERE n.version=? AND (o.id IS NULL OR o.content_hash<>n.content_hash OR o.indexed<>1) LIMIT 1`).bind(base.id,version).first();if(different)return false;
 const deleted=await db.prepare(`SELECT 1 AS changed FROM knowledge_documents o LEFT JOIN knowledge_documents n ON n.version=? AND n.id=o.id WHERE o.version=? AND n.id IS NULL LIMIT 1`).bind(version,base.id).first();return !deleted;
}
/** Match identical embedding inputs, even after chunks move within a document. Copy vector values to the new namespace. */
export async function incrementalVectors(env:ChatEnv,base:Awaited<ReturnType<typeof activeBase>>|undefined,doc:{id:string;title:string},texts:string[],force=false):Promise<{values:number[][];reused:number;embedded:number}>{
 if(!texts.length)return {values:[],reused:0,embedded:0};const model=embeddingId(env);const values:(number[]|undefined)[]=texts.map(()=>undefined);
 if(!force&&base&&compatibleModel(base.metadata,model)&&env.CHATBOT_VECTOR){
  const hashes=await Promise.all(texts.map(hash));const rows=(await env.CHATBOT_DB.prepare(`SELECT c.id,c.content,c.content_hash FROM knowledge_chunks c JOIN knowledge_documents d ON d.version=c.version AND d.id=c.document_id WHERE c.version=? AND c.document_id=? AND d.title=? AND c.content_hash IN (${hashes.map(()=>'?').join(',')})`).bind(base.id,doc.id,doc.title,...hashes).all<{id:string;content:string;content_hash:string}>()).results;
  const pairs=texts.map((text,i)=>rows.find(r=>r.content_hash===hashes[i]&&r.content===text));const ids=[...new Set(pairs.flatMap(r=>r?[r.id]:[]))];
  if(ids.length){const old=await env.CHATBOT_VECTOR.getByIds(ids);for(let i=0;i<texts.length;i++){const v=old.find(x=>x.id===pairs[i]?.id&&x.namespace===base.id);if(v?.values&&v.values.length===1024&&Array.from(v.values).every(Number.isFinite))values[i]=Array.from(v.values);}}
 }
 const missing=texts.map((_,i)=>i).filter(i=>!values[i]);if(missing.length){const fresh=await embedCachedBatch(env,missing.map(i=>doc.title+'\n'+texts[i]));missing.forEach((i,j)=>values[i]=fresh[j]);}
 return {values:values as number[][],reused:texts.length-missing.length,embedded:missing.length};
}
/** Abort only a building job under its own lease; never alter the serving snapshot. */
export async function cancelBuilding(env:ChatEnv,allowNoActive=false){const db=env.CHATBOT_DB,token=crypto.randomUUID(),now=Date.now();const claim=await db.prepare('UPDATE knowledge_sync_state SET lease_token=?,lease_until=? WHERE id=1 AND job_json IS NOT NULL AND (?=1 OR active_version IS NOT NULL) AND lease_until<?').bind(token,now+60000,allowNoActive?1:0,now).run();if(!claim.meta.changes)return false;try{const state=await db.prepare('SELECT active_version,job_json FROM knowledge_sync_state WHERE id=1 AND lease_token=?').bind(token).first<{active_version:string;job_json:string}>();if(!state)return false;const version=JSON.parse(state.job_json).version;if(!version||version===state.active_version)throw new Error('Refusing to cancel active snapshot');await db.batch([db.prepare("UPDATE knowledge_versions SET status='failed' WHERE id=? AND status='building'").bind(version),db.prepare('UPDATE knowledge_sync_state SET job_json=NULL,last_error=NULL WHERE id=1 AND lease_token=?').bind(token)]);return true;}finally{await db.prepare('UPDATE knowledge_sync_state SET lease_token=NULL,lease_until=0 WHERE id=1 AND lease_token=?').bind(token).run();}}
export function autoSyncDue(lastSync:number,hasJob:boolean,interval:string|undefined,now=Date.now()){const hours=interval===undefined?24:Number(interval);return !hasJob&&Number.isFinite(hours)&&hours>0&&now-lastSync>=Math.max(1,hours)*3600000;}
