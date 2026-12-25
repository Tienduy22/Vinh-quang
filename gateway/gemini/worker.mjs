import { routeGenerate, budgetFor, validPayload, modelsFor, gatewayConfig } from './router.mjs';
const failure=(status,code)=>Response.json({error:{code}},{status,headers:{'cache-control':'no-store'}});
export class QuotaState {
  constructor(state,env){this.state=state;this.env=env;}
  async fetch(request){
    const storage=this.state.storage;
    const store={get:key=>storage.get(key),cooldown:(key,until,reason)=>storage.transaction(async txn=>{
      if((await txn.get(key)||0)<until){await txn.put(key,until);await txn.put(key+':reason',reason);}
    })};
    const path=new URL(request.url).pathname;
    if(path==='/health'&&request.method==='GET'){
      const models=modelsFor(this.env);const now=Date.now();
      return Response.json({ok:!gatewayConfig(this.env).error,transport:"cloudflare-byok",models:await Promise.all(models.map(async model=>({model,cooldownUntil:Math.max(0,(await store.get(model)||0)>now?await store.get(model):0)}))),projectCooldownUntil:await store.get('project')||0},{headers:{'cache-control':'no-store'}});
    }
    if(path!=='/generate'||request.method!=='POST')return failure(404,'NOT_FOUND');
    try{return await routeGenerate({env:this.env,body:await request.json(),budgetMs:budgetFor(request.headers.get('x-vq-budget-ms')),store,log:event=>console.log(JSON.stringify({component:'vq-gemini',...event}))});}
    catch{console.error(JSON.stringify({component:'vq-gemini',event:'quota_handler_failure'}));return failure(503,'GATEWAY_ERROR');}
  }
}
export default {async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(!env.QUOTA_STATE)return failure(503,'MISSING_BINDING');
  const stub=env.QUOTA_STATE.get(env.QUOTA_STATE.idFromName('vinhquang-gemini-byok-v1'));
  if(path==='/health'&&request.method==='GET')return stub.fetch(new Request('https://quota.internal/health'));
  if(path!=='/generate')return failure(404,'NOT_FOUND');
  if(request.method!=='POST')return failure(405,'METHOD_NOT_ALLOWED');
  if(!request.headers.get('content-type')?.toLowerCase().includes('application/json'))return failure(415,'INVALID_REQUEST');
  try{
    // Bound bytes before parsing, including bodies without Content-Length.
    const reader=request.body?.getReader();if(!reader)return failure(400,'INVALID_REQUEST');
    const chunks=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>150000){await reader.cancel();return failure(413,'PROMPT_TOO_LARGE');}chunks.push(value);}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    const raw=new TextDecoder().decode(bytes);if(raw.length>36000)return failure(413,'PROMPT_TOO_LARGE');
    const body=JSON.parse(raw);if(!validPayload(body))return failure(400,'INVALID_REQUEST');
    try{return await stub.fetch(new Request('https://quota.internal/generate',{method:'POST',headers:{'content-type':'application/json','x-vq-budget-ms':String(budgetFor(request.headers.get('x-vq-budget-ms')))},body:JSON.stringify({system:body.system,user:body.user})}));}catch{return failure(503,'GATEWAY_ERROR');}
  }catch{return failure(400,'INVALID_REQUEST');}
}};
