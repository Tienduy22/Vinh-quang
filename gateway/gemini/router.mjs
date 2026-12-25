// Provider-native Cloudflare AI Gateway, stored BYOK only; no direct Google fallback.
export const DEFAULT_MODELS = ['gemini-4-hydrogen','gemini-3.8-flash','gemini-3.5-flash-lite'];
export function modelsFor(env) {
  const models = ['GEMINI_PRIMARY_MODEL','GEMINI_SECONDARY_MODEL','GEMINI_TERTIARY_MODEL'].map((k,i)=>env[k] || DEFAULT_MODELS[i]);
  if (new Set(models).size !== 3 || models.some(x=>typeof x!=='string'||!/^gemini-[a-z0-9][a-z0-9.-]{1,70}$/.test(x))) throw new Error('Invalid model configuration');
  return models;
}
const DAY_FORMAT = new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
export function nextPacificMidnight(ms) {
  const day=DAY_FORMAT.format(ms);let lo=ms,hi=ms+26*3600000;
  while(hi-lo>1){const mid=Math.floor((hi+lo)/2);if(DAY_FORMAT.format(mid)===day)lo=mid;else hi=mid;}
  return hi;
}
function retryDelay(headers,error,now) {
  const raw=headers.get('retry-after');let ms=0;
  if(raw){const n=Number(raw);ms=Number.isFinite(n)?n*1000:Date.parse(raw)-now;}
  for(const item of error?.details||[]){const match=String(item?.retryDelay||'').match(/^(\d+(?:\.\d+)?)s$/);if(match)ms=Math.max(ms||0,Number(match[1])*1000);}
  return Number.isFinite(ms)?Math.max(0,Math.min(ms,48*3600000)):0;
}
export function classifyFailure(status,headers,error,now) {
  const details=Array.isArray(error?.details)?error.details:[];
  const text=JSON.stringify({message:error?.message,details}).toLowerCase();
  const retry=retryDelay(headers,{details},now);
  if(status===429){
    // Explicit shared project spending/billing or project-wide quota is not bypassed.
    const shared=/spend[ -]?(based|limit|rate)|billing[ -]?account|project[ -]?wide|all models|all_models/.test(text);
    const daily=/per[_ -]?day|daily|requestsperday|tokensperday|\brpd\b/.test(text);
    const until=Math.max(now+Math.max(60000,retry),daily?nextPacificMidnight(now)+1000:0);
    return {code:shared?'PROJECT_QUOTA_EXHAUSTED':'RATE_LIMIT',until,shared,failover:!shared};
  }
  if(status===404)return {code:'MODEL_UNAVAILABLE',until:now+Math.max(300000,retry),failover:true};
  if(status===408||status===500||status===502||status===503||status===504)return {code:status===408||status===504?'TIMEOUT':'MODEL_UNAVAILABLE',until:now+Math.max(15000,retry),failover:true};
  if(status===401||status===403)return {code:'AUTH_ERROR',failover:false};
  if(status===400)return {code:error?.status==='FAILED_PRECONDITION'?'FAILED_PRECONDITION':'INVALID_REQUEST',failover:false};
  return {code:'GATEWAY_ERROR',failover:false};
}
export function gatewayConfig(env) {
 const account=env.CF_AIG_ACCOUNT_ID, gateway=env.CF_AIG_GATEWAY_ID, token=env.CF_AIG_TOKEN;
 if(typeof token!=='string'||!token.trim()||/\s/.test(token)) return {error:'AUTH_ERROR'};
 if(typeof account!=='string'||! /^[a-f0-9]{32}$/i.test(account)||typeof gateway!=='string'||! /^[a-zA-Z0-9_-]{1,64}$/.test(gateway)) return {error:'INVALID_CONFIG'};
 return {base:`https://gateway.ai.cloudflare.com/v1/${account}/${gateway}/google-ai-studio/v1beta/models/`,token};
}
export function gatewayErrorCode(data){
 const errors=Array.isArray(data?.errors)?data.errors:[];
 const codes=[data?.error?.code,...errors.map(x=>x?.code)].map(Number);
 if(codes.includes(2044))return 'BYOK_REQUIRED';
 if(codes.includes(2009))return 'AUTH_ERROR';
 if(codes.includes(2021))return 'BILLING_REQUIRED';
 return undefined;
}
export function validPayload(body){return body&&typeof body.system==='string'&&body.system.trim()&&body.system.length<=6000&&typeof body.user==='string'&&body.user.trim()&&body.user.length<=30000;}
export function budgetFor(raw){const n=Number(raw);return raw&&Number.isFinite(n)?Math.max(500,Math.min(45000,Math.floor(n))):12000;}
function response(status,body,attempts=[],model){
  return Response.json(body,{status,headers:{'cache-control':'no-store','x-vq-gemini-attempts':String(attempts.length),'x-vq-gemini-models':attempts.join(','),...(model?{'x-vq-gemini-model':model}:{})}});
}
const fail=(status,code,attempts=[])=>response(status,{error:{code}},attempts);
function safeCount(value){return Number.isSafeInteger(value)&&value>=0?value:0;}
// Keep the Workers runtime receiver; injected fetchers remain supported for tests.
const runtimeFetch = (url, init) => globalThis.fetch(url, init);
function networkKind(error) {
  const message = typeof error?.message === 'string' ? error.message : '';
  if (/illegal invocation|incorrect this reference/i.test(message)) return 'ILLEGAL_INVOCATION';
  if (/redirect/i.test(message)) return 'REDIRECT';
  if (/dns|resolve host|name resolution/i.test(message)) return 'DNS';
  if (/tls|ssl|certificate/i.test(message)) return 'TLS';
  if (/network connection lost|connection reset|connection refused/i.test(message)) return 'CONNECTION';
  if (/different request/i.test(message)) return 'REQUEST_CONTEXT';
  return 'FETCH_FAILED';
}
function providerStatus(data) {
  const status = data?.error?.status;
  return ['INVALID_ARGUMENT','FAILED_PRECONDITION','PERMISSION_DENIED','UNAUTHENTICATED','NOT_FOUND','RESOURCE_EXHAUSTED','DEADLINE_EXCEEDED','UNAVAILABLE','INTERNAL','UNKNOWN','ABORTED','CANCELLED'].includes(status) ? status : undefined;
}
// Allowlisted diagnostic labels only: never emit provider text, keys, prompts or details.
export function preconditionReason(error) {
  const message=typeof error?.message==='string'?error.message.toLowerCase():'';
  if (/user location is not supported|(?:country|region|location).{0,90}(?:not supported|not available|unsupported)|(?:not supported|not available).{0,90}(?:country|region|location)/i.test(message)) return 'REGION_UNSUPPORTED';
  if (/billing|paid tier|payment|payment method/i.test(message)) return 'BILLING_REQUIRED_OR_DISABLED';
  if (/free[ -]tier.{0,100}(?:unavailable|not available|not supported|not eligible)|(?:unavailable|not available|not supported).{0,100}free[ -]tier/i.test(message)) return 'FREE_TIER_UNAVAILABLE';
  if (/project.{0,80}(?:disabled|denied|restricted|not eligible)|account.{0,80}(?:disabled|denied|restricted|not eligible)/i.test(message)) return 'PROJECT_OR_ACCOUNT_RESTRICTED';
  if (/api key|credential/i.test(message)) return 'CREDENTIAL_PREREQUISITE';
  if (/response.?mime.?type|system.?instruction|generation.?config|temperature|max.?output.?tokens|parameter|json mode/i.test(message)) return 'REQUEST_PREREQUISITE';
  return 'UNKNOWN_PRECONDITION';
}
export async function routeGenerate({env,body,budgetMs,store,fetcher=runtimeFetch,clock=Date.now,log=()=>{}}) {
  if(!validPayload(body))return fail(400,'INVALID_REQUEST');
  const config=gatewayConfig(env);if(config.error)return fail(503,config.error);
  let models;try{models=modelsFor(env);}catch{return fail(500,'INVALID_CONFIG');}
  const end=clock()+Math.max(250,budgetMs-250),attempts=[];
  if((await store.get('project')||0)>clock()){log({event:'project_cooldown'});return fail(429,'PROJECT_QUOTA_EXHAUSTED');}
  let last='MODEL_UNAVAILABLE';const outcomes=[];
  for(let i=0;i<models.length;i++){
    const model=models[i],now=clock();
    if((await store.get('project')||0)>now){log({event:'project_cooldown'});return fail(429,'PROJECT_QUOTA_EXHAUSTED',attempts);}
    const cooldownUntil=await store.get(model)||0;
    if(cooldownUntil>now){const reason=await store.get(model+':reason')||'MODEL_UNAVAILABLE';outcomes.push(reason);log({event:'cooldown_skip',model,code:reason,cooldownUntil});continue;}
    const remaining=end-clock();if(remaining<250){last='TIMEOUT';break;}
    // Reserve only a modest fraction for lower-priority models. No sleeps or repeated same-model calls.
    const later=[];for(const candidate of models.slice(i+1))if((await store.get(candidate)||0)<=clock())later.push(candidate);
    const reserve=Math.min(Math.floor(remaining*.35),later.length*1800);
    const attemptMs=Math.max(1,Math.floor(remaining-reserve));
    attempts.push(model);
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),attemptMs);
    let upstream,data,problem;
    try{
      upstream=await fetcher(`${config.base}${model}:generateContent`,{
        // 'manual' works on older Workers compatibility dates and never forwards secrets.
        method:'POST',redirect:'manual',signal:controller.signal,
        headers:{'content-type':'application/json','cf-aig-authorization':`Bearer ${config.token}`,'cf-aig-no-wholesale':'true','cf-aig-byok-alias':'default','cf-aig-skip-cache':'true','cf-aig-collect-log-payload':'false','cf-aig-max-attempts':'1'},
        body:JSON.stringify({systemInstruction:{parts:[{text:body.system}]},contents:[{role:'user',parts:[{text:body.user}]}],generationConfig:{temperature:0.2,responseMimeType:'application/json',maxOutputTokens:4096}}),
      });
      // Fail closed on actual redirects. Do not follow Location with the key or prompt.
      if(upstream.status>=300&&upstream.status<400){
        log({event:'upstream_redirect_blocked',model,code:'UPSTREAM_REDIRECT',httpStatus:upstream.status,hasLocation:upstream.headers.has('location'),elapsedMs:Math.max(0,clock()-now)});
        // Release the body without reading or logging a potentially sensitive Location.
        if(upstream.body)void upstream.body.cancel().catch(()=>{});
        return fail(502,'UPSTREAM_REDIRECT',attempts);
      }
      // Read the body within the same timeout. No raw provider errors returned/logged.
      data=await upstream.json().catch(e=>{if(controller.signal.aborted)throw e;return null;});
    }catch(error){
      // A client-side timeout can still be billable upstream. Do not loop on the same model.
      problem={code:controller.signal.aborted?'TIMEOUT':'NETWORK_ERROR',until:clock()+10000,failover:true,networkKind:controller.signal.aborted?'ABORT_TIMEOUT':networkKind(error)};
    }finally{clearTimeout(timer);}
    if(!problem){
      const gatewayCode=gatewayErrorCode(data);
      if(gatewayCode)problem={code:gatewayCode,failover:false};
      else if(!upstream.ok)problem=classifyFailure(upstream.status,upstream.headers,data?.error,clock());
    }
    if(problem){
      last=problem.code;outcomes.push(last);
      log({event:'upstream_failure',model,code:last,httpStatus:upstream?.status??null,providerStatus:providerStatus(data),preconditionReason:last==='FAILED_PRECONDITION'?preconditionReason(data?.error):undefined,networkKind:problem.networkKind,elapsedMs:Math.max(0,clock()-now),cooldownUntil:problem.until??null});
      if(problem.until)await store.cooldown(problem.shared?'project':model,problem.until,problem.code);
      if(!problem.failover)return fail(problem.shared?429:problem.code==='AUTH_ERROR'?403:problem.code==='INVALID_REQUEST'?400:502,last,attempts);
      continue;
    }
    const candidate=data?.candidates?.[0];
    // Do not route around a safety block, refusal, or truncation.
    if(data?.promptFeedback?.blockReason||(candidate?.finishReason&&candidate.finishReason!=='STOP')){log({event:'upstream_failure',model,code:'GENERATION_BLOCKED',httpStatus:upstream.status,elapsedMs:Math.max(0,clock()-now)});return fail(422,'GENERATION_BLOCKED',attempts);}
    const text=candidate?.content?.parts?.filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('')||'';
    if(!text.trim()||text.length>16000){log({event:'upstream_failure',model,code:'INVALID_RESPONSE',httpStatus:upstream.status,elapsedMs:Math.max(0,clock()-now)});return fail(502,'INVALID_RESPONSE',attempts);}
    const normalized=text.trim().replace(/^```(?:json)?\s*|\s*```$/g,'');
    try{JSON.parse(normalized);}catch{log({event:'upstream_failure',model,code:'INVALID_JSON',httpStatus:upstream.status,elapsedMs:Math.max(0,clock()-now)});return fail(502,'INVALID_JSON',attempts);}
    log({event:'upstream_success',model,httpStatus:upstream.status,elapsedMs:Math.max(0,clock()-now)});
    return response(200,{text:normalized,inputTokens:safeCount(data?.usageMetadata?.promptTokenCount),outputTokens:safeCount(data?.usageMetadata?.candidatesTokenCount),model,attempts:attempts.length},attempts,model);
  }
  if(outcomes.length===models.length&&outcomes.every(x=>x==='RATE_LIMIT'))return fail(429,'ALL_MODELS_RATE_LIMITED',attempts);
  if(!attempts.length&&outcomes.length===models.length)last=outcomes.find(x=>x!=='RATE_LIMIT')||'RATE_LIMIT';
  if(last==='RATE_LIMIT')last=outcomes.find(x=>x!=='RATE_LIMIT')||'MODEL_UNAVAILABLE';
  log({event:'route_failed',code:last,attempts:attempts.length});
  return fail(503,last,attempts);
}
