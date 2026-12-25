import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeGenerate,DEFAULT_MODELS,modelsFor,nextPacificMidnight,classifyFailure,budgetFor} from './router.mjs';
import worker,{QuotaState} from './worker.mjs';
const [H,F,L]=DEFAULT_MODELS;
const BYOK={CF_AIG_ACCOUNT_ID:"a".repeat(32),CF_AIG_GATEWAY_ID:"vinhquang-ai-gateway",CF_AIG_TOKEN:"test-only-key"};
const epoch=Date.parse('2026-12-16T07:29:00Z');
const ok=(text='{"intent":"service_inquiry"}')=>Response.json({candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'hidden'},{text}]}}],usageMetadata:{promptTokenCount:12,candidatesTokenCount:8}});
const err=(status,message='',details=[],headers={})=>Response.json({error:{message,details,status:status===429?'RESOURCE_EXHAUSTED':'UNKNOWN'}},{status,headers});
function setup(replies,existing=new Map()){
 let now=epoch;const calls=[],store={get:async key=>existing.get(key),cooldown:async(k,until,reason)=>{if((existing.get(k)||0)<until){existing.set(k,until);existing.set(k+':reason',reason);}}};
 const fetcher=async(url,init)=>{const model=url.split('/').at(-1).split(':')[0];calls.push(model);assert.equal(init.headers['cf-aig-authorization'],'Bearer test-only-key');assert.equal(init.headers['cf-aig-no-wholesale'],'true');assert.equal(init.headers['cf-aig-byok-alias'],'default');assert.equal(init.headers['cf-aig-skip-cache'],'true');assert.equal(init.headers['cf-aig-collect-log-payload'],'false');assert.equal(init.headers['cf-aig-max-attempts'],'1');assert.equal(init.headers['x-goog-api-key'],undefined);assert.ok(url.startsWith('https://gateway.ai.cloudflare.com/v1/'+BYOK.CF_AIG_ACCOUNT_ID+'/vinhquang-ai-gateway/google-ai-studio/v1beta/models/'));assert.equal(init.redirect,'manual');assert.equal(JSON.parse(init.body).systemInstruction.parts[0].text,'system');const r=replies[model];return typeof r==='function'?r(init):r?.clone()||ok();};
 return {calls,existing,advance:ms=>now+=ms,run:overrides=>routeGenerate({env:BYOK,body:{system:'system',user:'{"q":"hello"}'},budgetMs:6500,store,fetcher,clock:()=>now,...overrides})};
}
async function code(r){return (await r.json()).error?.code;}
test('Hydrogen first, contract and usage preserved, thoughts excluded',async()=>{const x=setup({});const r=await x.run();assert.equal(r.status,200);assert.deepEqual(x.calls,[H]);assert.deepEqual(await r.json(),{text:'{"intent":"service_inquiry"}',inputTokens:12,outputTokens:8,model:H,attempts:1});assert.equal(r.headers.get('x-vq-gemini-model'),H);});
test('429 falls back to Flash',async()=>{const x=setup({[H]:err(429)});const r=await x.run();assert.equal(r.status,200);assert.deepEqual(x.calls,[H,F]);assert.equal(r.headers.get('x-vq-gemini-models'),`${H},${F}`);});
test('Hydrogen and Flash exhausted: Flash-Lite',async()=>{const x=setup({[H]:err(429),[F]:err(429)});assert.equal((await x.run()).status,200);assert.deepEqual(x.calls,[H,F,L]);});
test('all exhausted: 429; next request makes zero provider calls',async()=>{const x=setup({[H]:err(429),[F]:err(429),[L]:err(429)});assert.equal(await code(await x.run()),'ALL_MODELS_RATE_LIMITED');assert.deepEqual(x.calls,[H,F,L]);assert.equal(await code(await x.run()),'ALL_MODELS_RATE_LIMITED');assert.equal(x.calls.length,3);});
test('persistent cooldown across router instances',async()=>{const x=setup({[H]:err(429)});await x.run();const y=setup({},x.existing);await y.run();assert.deepEqual(y.calls,[F]);});
test('priority restored after RPM cooldown',async()=>{const x=setup({[H]:err(429)});await x.run();x.advance(61000);await x.run({fetcher:async(url)=>{assert.ok(url.includes(H));return ok();}});});
test('RPD uses next Pacific midnight including winter offset',async()=>{const x=setup({[H]:err(429,'Quota exceeded', [{violations:[{quotaId:'GenerateRequestsPerDayPerProjectPerModel'}]}])});await x.run();assert.equal(x.existing.get(H),Date.parse('2026-12-16T08:00:01Z'));});
test('Pacific midnight handles DST spring and fall',()=>{assert.equal(nextPacificMidnight(Date.parse('2026-03-08T08:00:00Z')),Date.parse('2026-03-09T07:00:00Z'));assert.equal(nextPacificMidnight(Date.parse('2026-11-01T07:00:00Z')),Date.parse('2026-11-02T08:00:00Z'));});
test('Retry-After and RetryInfo respected',()=>{const r=classifyFailure(429,new Headers({'Retry-After':'100'}),{details:[{retryDelay:'120.5s'}]},epoch);assert.equal(r.until,epoch+120500);});
test('shared project quota stops fallback and persists',async()=>{const x=setup({[H]:err(429,'project-wide spend limit')});assert.equal(await code(await x.run()),'PROJECT_QUOTA_EXHAUSTED');assert.deepEqual(x.calls,[H]);assert.equal(await code(await x.run()),'PROJECT_QUOTA_EXHAUSTED');assert.equal(x.calls.length,1);});
test('503 falls through with cooldown',async()=>{const x=setup({[H]:err(503)});assert.equal((await x.run()).status,200);assert.deepEqual(x.calls,[H,F]);assert.ok(x.existing.get(H)>epoch);});
test('404 model unavailable falls through',async()=>{const x=setup({[H]:err(404)});assert.equal((await x.run()).status,200);assert.deepEqual(x.calls,[H,F]);});
test('network failure falls through',async()=>{const x=setup({[H]:()=>{throw new Error('secret');}});assert.equal((await x.run()).status,200);assert.deepEqual(x.calls,[H,F]);});
test('timeout aborts upstream and can use next model within budget',async()=>{const calls=[];const x=setup({});const r=await x.run({budgetMs:1500,clock:Date.now,fetcher:async(url,init)=>{calls.push(url);if(url.includes(H))return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));return ok();}});assert.equal(r.status,200);assert.equal(calls.length,2);assert.ok(calls[1].includes(F));});
test('400, 401 and 403 stop, no raw provider data',async()=>{for(const status of [400,401,403]){const x=setup({[H]:err(status,'secret api key')});const r=await x.run();assert.ok(r.status>=400);assert.doesNotMatch(await r.text(),/secret/);assert.deepEqual(x.calls,[H]);}});
test('safety or truncation does not bypass provider safeguards',async()=>{for(const data of [{promptFeedback:{blockReason:'SAFETY'}},{candidates:[{finishReason:'MAX_TOKENS'}]}]){const x=setup({[H]:Response.json(data)});assert.equal(await code(await x.run()),'GENERATION_BLOCKED');assert.deepEqual(x.calls,[H]);}});
test('invalid JSON is rejected, not treated as a quota failure',async()=>{const x=setup({[H]:ok('not JSON')});assert.equal(await code(await x.run()),'INVALID_JSON');assert.deepEqual(x.calls,[H]);});
test('missing key, invalid configuration and invalid body make no calls',async()=>{const x=setup({});assert.equal(await code(await x.run({env:{}})),'AUTH_ERROR');assert.equal(await code(await x.run({env:{...BYOK,GEMINI_PRIMARY_MODEL:F}})),'INVALID_CONFIG');assert.equal(await code(await x.run({body:{system:'',user:'a'}})),'INVALID_REQUEST');assert.deepEqual(x.calls,[]);assert.throws(()=>modelsFor({GEMINI_PRIMARY_MODEL:'../bad'}));});
test('mixed failures not falsely described as all quotas exhausted',async()=>{const x=setup({[H]:err(429),[F]:err(503),[L]:err(429)});const r=await x.run();assert.equal(r.status,503);assert.equal(await code(r),'MODEL_UNAVAILABLE');});
test('private Worker forwards compatible body and timeout to DO',async()=>{const env={QUOTA_STATE:{idFromName:n=>n,get:()=>({fetch:async req=>{assert.equal(req.headers.get('x-vq-budget-ms'),'6500');assert.deepEqual(await req.json(),{system:'system',user:'user'});return Response.json({text:'{}'});}})}};const r=await worker.fetch(new Request('https://internal/generate',{method:'POST',headers:{'content-type':'application/json','x-vq-budget-ms':'6500'},body:JSON.stringify({system:'system',user:'user',model:'evil'})}),env);assert.equal(r.status,200);});
test('Worker rejects oversized body and public-style arbitrary path',async()=>{const env={QUOTA_STATE:{idFromName:n=>n,get:()=>({fetch:()=>assert.fail('unexpected DO call')})}};assert.equal((await worker.fetch(new Request('https://internal/generate',{method:'POST',headers:{'content-type':'application/json'},body:'x'.repeat(150001)}),env)).status,413);assert.equal((await worker.fetch(new Request('https://internal/other'),env)).status,404);});
test('DO health exposes cooldown state, not credentials',async()=>{const state={storage:{get:async k=>k===H?Date.now()+60000:undefined}};const r=await new QuotaState(state,{...BYOK,CF_AIG_TOKEN:'do-not-print'}).fetch(new Request('https://internal/health'));const text=await r.text();assert.doesNotMatch(text,/do-not-print/);assert.equal(JSON.parse(text).models.length,3);});
test('budget is bounded',()=>{assert.equal(budgetFor('999999'),45000);assert.equal(budgetFor('100'),500);assert.equal(budgetFor('NaN'),12000);});

test('default runtime fetch preserves global receiver',async()=>{
  const original=globalThis.fetch;let calls=0;
  try{
    globalThis.fetch=function(url,init){assert.equal(this,globalThis);calls++;return Promise.resolve(ok());};
    const x=setup({});assert.equal((await x.run({fetcher:undefined})).status,200);assert.equal(calls,1);
  }finally{globalThis.fetch=original;}
});
test('diagnostics distinguish 404 and 503 without exposing upstream text',async()=>{
  const logs=[];const x=setup({[H]:err(404,'private prompt'),[F]:err(503,'private key')});
  assert.equal((await x.run({log:e=>logs.push(e)})).status,200);
  assert.deepEqual(logs.map(e=>[e.event,e.model,e.httpStatus]),[['upstream_failure',H,404],['upstream_failure',F,503],['upstream_success',L,200]]);
  assert.doesNotMatch(JSON.stringify(logs),/private prompt|private key|test-only-key/);
});
test('diagnostics show safe runtime exception category',async()=>{
  const logs=[];const x=setup({[H]:()=>{throw new TypeError('Illegal invocation: secret text');}});
  assert.equal((await x.run({log:e=>logs.push(e)})).status,200);
  assert.equal(logs[0].networkKind,'ILLEGAL_INVOCATION');assert.doesNotMatch(JSON.stringify(logs),/secret text/);
});
test('all models skipped for network cooldown report network error, no calls',async()=>{
  const existing=new Map(DEFAULT_MODELS.flatMap(m=>[[m,epoch+10000],[m+':reason','NETWORK_ERROR']]));
  const x=setup({},existing),logs=[];
  assert.equal(await code(await x.run({log:e=>logs.push(e)})),'NETWORK_ERROR');
  assert.equal(x.calls.length,0);assert.equal(logs.filter(e=>e.event==='cooldown_skip').length,3);
});

// Regression: Workers with old compatibility dates reject redirect:"error" before HTTP.
test('legacy Workers redirect mode accepts normal Google response',async()=>{
 const x=setup({});const calls=[];
 const r=await x.run({fetcher:async(url,init)=>{calls.push(url);if(init.redirect==='error')throw new TypeError('Invalid redirect value');assert.equal(init.redirect,'manual');return ok();}});
 assert.equal(r.status,200);assert.equal(calls.length,1);
});
test('actual 3xx never forwards key or body to Location, including same origin',async()=>{
 for(const status of [301,302,303,307,308])for(const location of ['https://evil.example/secret','https://generativelanguage.googleapis.com/other','http://generativelanguage.googleapis.com/other',null]){
  const logs=[];const x=setup({[H]:new Response(null,{status,headers:location?{location}:{}})});
  const r=await x.run({log:e=>logs.push(e)});
  assert.equal(r.status,502);assert.equal(await code(r),'UPSTREAM_REDIRECT');assert.deepEqual(x.calls,[H]);assert.equal(x.existing.size,0);
  assert.equal(logs[0].event,'upstream_redirect_blocked');assert.equal(logs[0].httpStatus,status);assert.equal(logs[0].hasLocation,!!location);
  assert.doesNotMatch(JSON.stringify(logs),/evil.example|\/other|test-only-key/);
 }
});
test('manual mode retains failover when Google returns 429 then 200',async()=>{
 const x=setup({[H]:err(429)});const r=await x.run();assert.equal(r.status,200);assert.deepEqual(x.calls,[H,F]);
});

// Provider preconditions must not be mistaken for per-model quota.
test('precondition diagnostic distinguishes region billing and unknown, with no sensitive text',async()=>{
 for(const [message,reason] of [
 ['User location is not supported for the API use.','REGION_UNSUPPORTED'],
 ['Free tier is not available in your country. Please enable billing.','REGION_UNSUPPORTED'],
 ['Billing must be enabled for this project.','BILLING_REQUIRED_OR_DISABLED'],
 ['The Gemini API free tier is not available for this project.','FREE_TIER_UNAVAILABLE'],
 ['Project access restricted.','PROJECT_OR_ACCOUNT_RESTRICTED'],
 ['API key prerequisite failed.','CREDENTIAL_PREREQUISITE'],
 ['responseMimeType is unsupported.','REQUEST_PREREQUISITE'],
 ['Unrecognized prerequisite.','UNKNOWN_PRECONDITION']]){
  const logs=[];const x=setup({[H]:Response.json({error:{status:'FAILED_PRECONDITION',message:message+' sensitive-marker'}},{status:400})});
  assert.equal(await code(await x.run({log:e=>logs.push(e)})),'FAILED_PRECONDITION');
  assert.deepEqual(x.calls,[H]);assert.equal(logs[0].preconditionReason,reason);assert.equal(x.existing.size,0);
  assert.doesNotMatch(JSON.stringify(logs),/sensitive-marker|test-only-key/);
 }
});

test('BYOK required and Cloudflare credential errors do not rotate models or incur paid fallback',async()=>{
 for(const [n,expected] of [[2044,'BYOK_REQUIRED'],[2009,'AUTH_ERROR'],[2021,'BILLING_REQUIRED']]){
  const x=setup({[H]:Response.json({success:false,errors:[{code:n,message:'private'}]},{status:400})});
  assert.equal(await code(await x.run()),expected);assert.deepEqual(x.calls,[H]);assert.equal(x.existing.size,0);
 }
});
test('BYOK configuration is fail-closed, no raw Google credentials or arbitrary upstream URL',async()=>{
 const x=setup({});for(const env of [{GEMINI_API_KEY:'old-direct-key'},{...BYOK,CF_AIG_ACCOUNT_ID:'../bad'},{...BYOK,CF_AIG_GATEWAY_ID:'x/y'},{...BYOK,CF_AIG_TOKEN:'a\nb'}])assert.ok((await x.run({env})).status>=400);assert.equal(x.calls.length,0);
});
test('new transport uses independent DO cooldown namespace',async()=>{
 let name;const env={QUOTA_STATE:{idFromName:n=>(name=n),get:()=>({fetch:async()=>Response.json({ok:true})})}};
 await worker.fetch(new Request('https://internal/health'),env);assert.equal(name,'vinhquang-gemini-byok-v1');
});
