import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,seedKnowledge,addUser} from './helpers';
import {normalizeLanguage} from '../../src/lib/chatbot/language';
import {classify,ruleClassify} from '../../src/lib/chatbot/classifier';
import {localForeignCatalog,parseIntentPrediction} from '../../src/lib/chatbot/catalog-intent';
import {nextState} from '../../src/lib/chatbot/dialogue';
import {sendMessage,newConversation} from '../../src/lib/chatbot/orchestrator';
import {serviceTitle,type ServiceKey} from '../../src/lib/chatbot/consultation';
import type {ChatEnv,State} from '../../src/lib/chatbot/types';
const cases=[['what is your service','en'],['你们提供什么服务？','zh-Hans'],['你們提供什麼服務？','zh-Hant'],['どのようなサービスを提供していますか？','ja'],['어떤 서비스를 제공하나요?','ko'],['Quels services proposez-vous ?','fr'],['Welche Dienstleistungen bieten Sie an?','de'],['มีบริการอะไรบ้าง','th'],['¿Qué servicios ofrecen?','es']];
for(const [q,lang] of cases)test('high-confidence catalog without input gateway: '+lang,async()=>{
 const r=await normalizeLanguage({} as ChatEnv,q);assert.equal(r.language,lang);assert.equal(ruleClassify(r.vietnamese).catalogScope,'services');
});
test('specific or multi-topic foreign requests do not use catalog shortcut',()=>{
 for(const q of ['What is your insurance service?','What services do you offer for Toyota Vios 2020?','What is your service price?','What do you do? My brakes have failed','What is your service? 我的刹车坏了','Quels services proposez-vous? 車のエンジンがかからない','你们提供什么保险服务？','Quels services proposez-vous pour P0301 ?'])assert.equal(localForeignCatalog(q),undefined,q);
});
async function setup(){
 const {env,db,sqlite}=fixture();seedKnowledge(sqlite);
 for(const k of ['insurance','maintenance','rescue','paint','overhaul','body','interior','enginebay'] as ServiceKey[])sqlite.prepare('INSERT INTO knowledge_documents VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(k,'v1',k,'services',serviceTitle(k),'/dich-vu/'+k,serviceTitle(k),'{}','h',1,1);
 const user=await addUser(db);let conversationId=await newConversation(env,user);
 const ask=(message:string)=>sendMessage(env,user,{conversationId,requestId:crypto.randomUUID(),message});
 const metrics=()=>JSON.parse(sqlite.prepare('SELECT usage_json FROM chat_metrics ORDER BY id DESC LIMIT 1').get()!.usage_json as string);
 const state=()=>JSON.parse(sqlite.prepare('SELECT state_json FROM chat_conversations WHERE id=?').get(conversationId)!.state_json as string);
 return {env,sqlite,ask,metrics,state,newChat:async()=>{conversationId=await newConversation(env,user);}};
}
const englishCatalog='Vinh Quang Motors published services: maintenance, roadside assistance, paint, overhaul, body repair, insurance, interior cleaning and engine bay cleaning.';
test('catalog cold call needs output only; warm exact public translation cache needs no model call',async()=>{
 const t=await setup();let calls=0;t.env.GEMINI_GATEWAY={fetch:async(_u,init)=>{calls++;const u=JSON.parse(JSON.parse(String(init?.body)).user);assert.equal(u.targetLanguage,'en');return Response.json({text:JSON.stringify({language:'en',translation:englishCatalog})});}};
 const a=await t.ask('what is your service');assert.equal(a.translationStatus,'translated');assert.equal(t.metrics().translation_calls,1);assert.equal(t.metrics().response_mode,'direct');assert.equal(a.answer,englishCatalog);assert.equal(a.sources.length,6);
 await t.newChat();const b=await t.ask('What do you do?');assert.equal(b.answer,a.answer);assert.equal(t.metrics().model_calls,0);assert.equal(t.metrics().translation_cache_hit,true);assert.equal(calls,1);
});
test('unseen foreign paraphrase reuses validated routing from the input translation',async()=>{
 const t=await setup();const calls:string[]=[];
 t.env.GEMINI_GATEWAY={fetch:async(_u,init)=>{const u=JSON.parse(JSON.parse(String(init?.body)).user);calls.push(u.targetLanguage?'output':u.previousLanguage?'input':'classifier');if(u.previousLanguage)return Response.json({text:JSON.stringify({language:'en',vietnamese:'Tôi muốn biết phạm vi hỗ trợ của cơ sở này',routing:{intent:'service_inquiry',confidence:.94,catalogScope:'services'}})});if(u.targetLanguage)return Response.json({text:JSON.stringify({language:'en',translation:englishCatalog})});throw Error('Unexpected duplicate classifier call');}};
 const a=await t.ask('Could you outline the scope of work at this establishment?');assert.equal(a.status,'answered');assert.equal(a.translationStatus,'translated');assert.deepEqual(calls,['input','output']);assert.equal(t.metrics().routing_source,'translation');assert.equal(t.metrics().response_mode,'direct');assert.equal(t.state().catalogScope,'services');
});
test('invalid nested model hint is ignored while valid translation is kept',async()=>{
 const env={GEMINI_GATEWAY:{fetch:async()=>Response.json({text:JSON.stringify({language:'en',vietnamese:'Dịch vụ của bạn là gì?',routing:{intent:'service_inquiry',confidence:.99,catalogScope:'services',action:'booking_form'}})})}} as ChatEnv;
 const r=await normalizeLanguage(env,'Could you tell me the scope of your establishment?');assert.equal(r.routing,undefined);assert.equal(ruleClassify(r.vietnamese).catalogScope,'services');
});
test('translated intent hint cannot override safety, exact code, price or booking rules',async()=>{
 const env={} as ChatEnv;const hint=parseIntentPrediction({intent:'service_inquiry',confidence:1,catalogScope:'services'})!;
 for(const [q,intent] of [['Xe đang chạy bị mất phanh','roadside_assistance'],['P0301 là gì?','error_code_lookup'],['Báo giá sửa xe','price_inquiry'],['Đặt lịch bảo dưỡng','booking_request']]){const c=await classify(env,q,{},hint);assert.equal(c.intent,intent);assert.equal(c.catalogScope,undefined);}
});
test('technical referential follow-up retains vehicle and symptom with one translation-time intent hint',async()=>{
 const previous='Xe Mazda CX-5 2020 bị giật khi tăng tốc';const state:State={...nextState(ruleClassify(previous),previous,{}),stage:'clarification'};
 const hint=parseIntentPrediction({intent:'technical_diagnosis',confidence:.93,dialogueAct:'provide_detail'})!;
 const c=await classify({} as ChatEnv,'Điều đó chỉ xảy ra lúc máy đã nóng',state,hint);assert.equal(c.contextual,true);assert.equal(c.semanticTopicContinuation,true);assert.equal(c.slots.model,'cx 5');assert.match(c.query!,/tăng tốc/);assert.match(c.query!,/máy đã nóng/);assert.equal(c.routingSource,'translation');
});
test('independent technical topics and new car do not inherit prior symptom or DTC',async()=>{
 const previous='Xe Mazda CX-5 2020 bị giật khi tăng tốc';const state:State={...nextState(ruleClassify(previous),previous,{}),stage:'clarification'};
 for(const q of ['Còn ABS là gì?','Còn mã P0420 là gì?','Xe Toyota Vios 2022 bị hao xăng','Còn xe bị hao xăng thì sao?']){const c=ruleClassify(q,state);assert.doesNotMatch(c.query!,/tăng tốc/,q);assert.notEqual(c.slots.model,'cx 5',q);}
});
test('semantic continuation cannot turn ambiguity into booking consent',async()=>{
 const state:State={intent:'booking_request',stage:'consent',question:'Đặt lịch',slots:{model:'vios',service_type:'bao duong'}};
 const c=await classify({} as ChatEnv,'Tôi chưa chắc',state,parseIntentPrediction({intent:'booking_request',confidence:1,dialogueAct:'provide_detail'}));assert.equal(c.semanticTopicContinuation,undefined);
});
