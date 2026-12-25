// Isolated local UI test server. In-memory demo database; never connects to Cloudflare.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const requireFromAstro=createRequire(import.meta.resolve('astro'));
const {createServer}=await import(requireFromAstro.resolve('vite'));
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {handleRescue} from '../../src/lib/rescue/http.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const sqlite=new DatabaseSync(':memory:');
for(const f of readdirSync(root+'/migrations').sort())if(f.endsWith('.sql'))sqlite.exec(readFileSync(root+'/migrations/'+f,'utf8'));
sqlite.exec(readFileSync(root+'/seed-rescue-demo.sql','utf8'));
const wrap=(q,args=[])=>({bind:(...a)=>wrap(q,a),first:async()=>sqlite.prepare(q).get(...args)||null,all:async()=>({results:sqlite.prepare(q).all(...args),success:true}),run:async()=>{const r=sqlite.prepare(q).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},execute:()=>{const r=sqlite.prepare(q).run(...args);return {success:true,meta:{changes:Number(r.changes)}}}});
const env={DB:{prepare:q=>wrap(q),batch:async statements=>{sqlite.exec('BEGIN');try{const r=statements.map(x=>x.execute());sqlite.exec('COMMIT');return r}catch(e){sqlite.exec('ROLLBACK');throw e}}},RESCUE_ENABLED:'true',RESCUE_SECRET:'test-secret-only-local-browser-0123456789',RESCUE_BOOTSTRAP_ADMIN_ID:'admin'};
const server=await createServer({root,configFile:false,publicDir:root+'/public',server:{port:4333,host:'127.0.0.1'},plugins:[{name:'isolated-rescue-qa',configureServer(server){server.middlewares.use(async(req,res,next)=>{
try{
const url=new URL(req.url,'http://'+req.headers.host);
if(url.pathname.startsWith('/api/')){
 const staff=url.pathname.startsWith('/api/staff/rescue');let body='';for await(const chunk of req)body+=chunk;
 const headers=new Headers();for(const [k,v]of Object.entries(req.headers))if(v)headers.set(k,String(v));headers.set('origin',url.origin);headers.set('cf-connecting-ip','127.0.0.1');
 const request=new Request(url,{method:req.method,headers,...(body?{body}:{})});
 const staffId=(req.headers.cookie||'').match(/qa-staff=(\d+)/)?.[1];const user=staffId?{id:'vq-demo-20261217-staff-'+staffId,role:10}:{id:'admin',role:50};
 const response=await handleRescue({request,url,locals:{user},params:{path:url.pathname.replace(/^\/api\/(staff\/)?rescue\/?/,'')}},env,staff);
 res.statusCode=response.status;for(const [k,v]of response.headers)res.setHeader(k,v);res.end(Buffer.from(await response.arrayBuffer()));return;
}
if(url.pathname.startsWith('/staff/rescue')||url.pathname.startsWith('/rescue/')&&!url.pathname.endsWith('.css')&&!url.pathname.endsWith('.png')){
 const mode=url.pathname.startsWith('/staff/rescue-mobile')?'staff':url.pathname.startsWith('/staff/rescue')?'management':url.pathname==='/rescue/new'?'create':'tracking';
 const resource=mode==='management'?url.pathname.replace(/^\/staff\/rescue\/?/,''):url.pathname.split('/').pop();
 const html=`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rescue · Kiểm thử cục bộ</title><link rel="stylesheet" href="/rescue/rescue.css"></head><body class="vq-rescue-app" data-mode="${mode}" data-resource="${resource}"><main id="vq-rescue-main"><p>Đang tải dữ liệu kiểm thử…</p></main><script type="module" src="/src/site/compositions/rescue/client.mjs"></script></body></html>`;
 res.setHeader('content-type','text/html;charset=utf-8');res.end(await server.transformIndexHtml(url.pathname,html));return;
}
next();
}catch(e){res.statusCode=500;res.end(String(e.stack));}
});}}]});await server.listen();console.log('Isolated Rescue QA on http://localhost:4333');
