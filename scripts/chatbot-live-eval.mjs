// Operator-run test; does not claim correctness from HTTP status. No customer data or booking submission.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const all=[...JSON.parse(readFileSync(new URL('../tests/chatbot/fixtures/v231-live-cases.json',import.meta.url),'utf8')),...JSON.parse(readFileSync(new URL('../tests/chatbot/fixtures/v24-language-cases.json',import.meta.url),'utf8')),...JSON.parse(readFileSync(new URL('../tests/chatbot/fixtures/v242-semantic-cases.json',import.meta.url),'utf8'))];
const args=process.argv.slice(2),opt=name=>args.find(x=>x.startsWith('--'+name+'='))?.split('=').slice(1).join('=');
const group=opt('group'),limit=Number(opt('limit')||all.length);
const cases=all.filter(x=>args.includes('--smoke')?x.group==='regression':group?x.group===group||group==='consultation'&&x.group.startsWith('consult-')||group==='multilingual'&&x.group.startsWith('multilingual-')||group==='semantic'&&x.group.startsWith('semantic-')||group==='semantic-complex'&&x.group.startsWith('semantic-complex-'):args.includes('--all')?true:args.includes('--extended')?x.group.startsWith('expanded-'):!x.group.startsWith('expanded-')&&!x.group.startsWith('consult-')&&!x.group.startsWith('multilingual-')&&!x.group.startsWith('semantic-')).slice(0,Math.max(0,limit));
const reportPath=opt('out')||'vq-chatbot-v250-live-report.json';
if(!cases.length||!Number.isInteger(limit))throw new Error('No matching cases. --smoke | --group=technical | --limit=10 | --dry-run');
if(args.includes('--dry-run')){console.log(JSON.stringify({total:cases.length,groups:[...new Set(cases.map(x=>x.group))],cases},null,2));process.exit(0);}
let origin;try{origin=new URL(process.env.CHATBOT_BASE_URL||'');if(origin.protocol!=='https:')throw Error();}catch{console.error('Set HTTPS CHATBOT_BASE_URL in your PowerShell environment.');process.exit(1);}
const wait=ms=>new Promise(r=>setTimeout(r,ms));let cookie='';
async function api(path,method='POST',body){
 const url=new URL('/api/chat/'+path,origin),r=await fetch(url,{method,redirect:'error',headers:{'Content-Type':'application/json',Origin:origin.origin,...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(120000)});
 const c=(r.headers.getSetCookie?.()||[]).find(v=>v.startsWith('__Host-vq_chat_id='))||r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];
 const raw=await r.text(),label=`${method} ${url.pathname}: HTTP ${r.status}`;let d;
 if(!(r.headers.get('content-type')||'').toLowerCase().includes('application/json'))throw new Error(`${label} — expected JSON`);
 try{d=JSON.parse(raw);}catch{throw new Error(`${label} — invalid JSON`);}
 if(!r.ok)throw Object.assign(new Error(`${label} — ${d.error||'API error'}`),{status:r.status});return d;
}
const results=[];let conversationId='',prev='',activeGroup='',stopped='';
function save(){const good=results.filter(x=>!x.error),times=good.map(x=>x.latency).sort((a,b)=>a-b);const report={generatedAt:new Date().toISOString(),origin:origin.origin,planned:cases.length,requests:results.length,answered:good.filter(x=>x.status==='answered').length,automatedFlags:results.reduce((n,r)=>n+(r.flags?.length||0),0),errors:results.filter(x=>x.error).length,stopped,avgLatencyMs:times.length?Math.round(times.reduce((a,b)=>a+b,0)/times.length):null,p95LatencyMs:times.length?times[Math.ceil(times.length*.95)-1]:null,manualReview:'required',results};writeFileSync(reportPath,JSON.stringify(report,null,2));return report;}
try{
 for(const [index,test] of cases.entries()){
  // Separate conversations with the same anonymous identity; respect rate limits, stop on 429.
  if(test.group!==activeGroup){if(!cookie){const session=await api('session');if(!cookie||typeof session.conversationId!=='string')throw new Error('Missing chat session cookie or conversationId');if(session.chatbotVersion!=='vq-2.5.0')throw new Error('Server chatbot version '+(session.chatbotVersion||'unknown')+' — deploy V2.5.0 before running the live suite.');conversationId=session.conversationId;}else{await wait(8500);const next=await api('new');if(typeof next.conversationId!=='string')throw new Error('Missing new conversationId');conversationId=next.conversationId;}activeGroup=test.group;prev='';}
  if(index)await wait(8500);
  const start=Date.now();let row;
  try{
   const a=await api('message','POST',{conversationId,requestId:randomUUID(),message:test.question});const answer=String(a.answer||''),flags=[];
   if(!test.allowedStatuses.includes(a.status))flags.push('unexpected_status');
   if(!answer.trim())flags.push('empty_answer');
   if(test.languagePattern&&!new RegExp(test.languagePattern,'i').test(String(a.language||'')))flags.push('unexpected_language');
   if(a.translationStatus==='failed')flags.push('translation_failed');
   if(test.languagePattern&&a.translationStatus!==(a.language==='vi'?'not_needed':'translated'))flags.push('unexpected_translation_status');
   if(test.minSources&&(a.sources||[]).length<test.minSources)flags.push('missing_sources');
   if(test.requiredActions?.some(action=>!(a.suggestedActions||[]).includes(action)))flags.push('missing_action');
   if(/\b[a-f0-9]{64}\b|\bE\d+_\d+\b/i.test(answer))flags.push('internal_id');
   if(/AI đang tạm thời không khả dụng/i.test(answer))flags.push('provider_message');
   for(const p of test.requiredAny)if(!new RegExp(p,'iu').test(answer))flags.push('missing_concept:'+p);
   for(const p of test.forbidden)if(new RegExp(p,'iu').test(answer))flags.push('forbidden:'+p);
   if(test.noRepeat&&prev.replace(/\s+/g,' ').trim()===answer.replace(/\s+/g,' ').trim())flags.push('repeated_answer');
   if((a.sources||[]).some(s=>typeof s.url!=='string'||!s.url.startsWith('/')||s.url.startsWith('//')||s.url.includes('\\')))flags.push('invalid_source_url');
   row={...test,status:a.status,language:a.language,translationStatus:a.translationStatus,answer,sources:a.sources||[],actions:a.suggestedActions||[],latency:Date.now()-start,flags,manualReview:'pending',ruleScore:Math.max(0,Math.round(100*(1-flags.length/Math.max(1,test.requiredAny.length+test.forbidden.length+4))))};prev=answer;
  }catch(e){row={...test,error:e.message,latency:Date.now()-start,flags:['request_error'],manualReview:'pending'};if(e.status===429)stopped='rate_limited';}
  results.push(row);save();
  console.log(`\n[${index+1}/${cases.length}] ${test.id} · ${test.group}\nCâu hỏi: ${test.question}\nKỳ vọng: ${test.expected}\nCâu trả lời:\n${row.answer||row.error}\nNguồn: ${(row.sources||[]).map(s=>s.title+' ('+s.url+')').join('; ')||'Không có'}\nTrạng thái: ${row.status||'error'} | Ngôn ngữ: ${row.language||'-'} | Dịch: ${row.translationStatus||'-'} | ${row.latency} ms | Cảnh báo: ${row.flags.join(', ')||'Không'}\nĐộ đúng kỹ thuật: cần đánh giá nội dung\n${'-'.repeat(64)}`);
  if(stopped)break;
 }
}catch(e){stopped=e.message;console.error('Live evaluation stopped:',e.message);}
const report=save();console.log(`\nReport: ${reportPath} | ${report.requests}/${report.planned} | answered=${report.answered} | flags=${report.automatedFlags} | avg=${report.avgLatencyMs}ms`);
if(stopped||report.automatedFlags||report.errors)process.exitCode=1;
