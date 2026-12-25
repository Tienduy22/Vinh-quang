import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,seedKnowledge,addUser} from './helpers';
import {sendMessage,newConversation} from '../../src/lib/chatbot/orchestrator';
import {serviceTitle,type ServiceKey} from '../../src/lib/chatbot/consultation';
async function setup(){
 const {env,db,sqlite}=fixture();seedKnowledge(sqlite);
 const keys:ServiceKey[]=['insurance','maintenance','rescue','paint','overhaul','body','interior','enginebay'];
 for(const k of keys)sqlite.prepare('INSERT INTO knowledge_documents VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(k,'v1',k,'services',serviceTitle(k),'/dich-vu/'+k,serviceTitle(k),'{}','h',1,1);
 const user=await addUser(db),conversationId=await newConversation(env,user);
 const ask=(message:string)=>sendMessage(env,user,{conversationId,requestId:crypto.randomUUID(),message});
 const state=()=>JSON.parse(sqlite.prepare('SELECT state_json FROM chat_conversations WHERE id=?').get(conversationId)!.state_json as string);
 const metrics=()=>JSON.parse(sqlite.prepare('SELECT usage_json FROM chat_metrics ORDER BY id DESC LIMIT 1').get()!.usage_json as string);
 return {env,sqlite,ask,state,metrics,keys};
}
test('exact production failure: translation variant still reads CMS catalog',async()=>{
 const t=await setup();const calls:any[]=[];
 t.env.GEMINI_GATEWAY={fetch:async(_u,init)=>{const u=JSON.parse(JSON.parse(String(init?.body)).user);calls.push(u);
 if(u.previousLanguage)return Response.json({text:JSON.stringify({language:'en',vietnamese:'Dịch vụ của bạn là gì?'})});
 if(u.targetLanguage){for(const k of t.keys)assert.ok(u.answer.includes(serviceTitle(k)));return Response.json({text:JSON.stringify({language:'en',translation:'Vinh Quang Motors published services: maintenance, roadside assistance, paint, overhaul, body repair, insurance, interior cleaning and engine bay cleaning.'})});}
 throw Error('Unexpected extra call');}};
 const a=await t.ask('what is your service');assert.equal(a.status,'answered');assert.equal(a.language,'en');assert.equal(a.translationStatus,'translated');assert.match(a.answer,/maintenance/);assert.equal(a.sources.length,6);assert.equal(t.state().catalogScope,'services');assert.equal(t.metrics().response_mode,'direct');assert.equal(calls.length,1);
});
test('catalog -> specific consultation -> semantic follow-up -> new technical topic',async()=>{
 const t=await setup();let calls=0;
 t.env.GEMINI_GATEWAY={fetch:async(_u,init)=>{calls++;const u=JSON.parse(JSON.parse(String(init?.body)).user);assert.equal(u.service,'insurance');return Response.json({text:JSON.stringify({intent:'service_inquiry',confidence:.94,dialogueAct:'continue_consultation'})});}};
 const a=await t.ask('Dịch vụ của bạn là gì?');assert.equal(a.status,'answered');assert.equal(t.state().catalogScope,'services');
 const b=await t.ask('Còn bảo hiểm thì sao?');assert.equal(b.sources[0].url,'/dich-vu/insurance');assert.equal(t.state().consultation.service,'insurance');assert.equal(t.state().catalogScope,undefined);
 const c=await t.ask('Bạn có thể giải thích thêm một chút được không?');assert.equal(c.status,'answered');assert.equal(c.sources[0].url,'/dich-vu/insurance');assert.equal(t.metrics().semantic_continuation,true);assert.equal(calls,1);
 await t.ask('Toyota Vios 2020');assert.equal(t.state().slots.model,'vios');
 const d=await t.ask('Còn ABS là gì?');assert.equal(d.status,'answered');assert.match(d.answer,/ABS/);assert.equal(t.state().consultation,undefined);
});
