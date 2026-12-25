import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,seedKnowledge,addUser} from './helpers';
import {ruleClassify,classify} from '../../src/lib/chatbot/classifier';
import {nextState} from '../../src/lib/chatbot/dialogue';
import {facts} from '../../src/lib/chatbot/automotive-core';
import {generalReference} from '../../src/lib/chatbot/technical-policy';
import {generateGrounded} from '../../src/lib/chatbot/generation';
import {normalizeLanguage} from '../../src/lib/chatbot/language';
import {sendMessage,newConversation} from '../../src/lib/chatbot/orchestrator';
import type {ChatEnv,State,Chunk} from '../../src/lib/chatbot/types';
const first='Tôi đi Mitsubishi Xpander 2020, xe bị rung giật khi chạy chậm.';
const follow='Nhưng lúc máy nguội thì không bị.';
function initial():State {return {...nextState(ruleClassify(first),first,{}),stage:'clarification'};}
test('contrastive cold-engine detail retains the active problem without Gemini',async()=>{
 const c=await classify({} as ChatEnv,follow,initial());assert.equal(c.intent,'technical_diagnosis');assert.equal(c.contextual,true);assert.equal(c.slots.model,'xpander');assert.equal(c.slots.year,'2020');assert.match(c.query!,/rung giật khi chạy chậm/);assert.equal(facts(c.query!).hotOnly,true);
 const a=generalReference(c)!;assert.match(a.answer,/máy nguội/);assert.match(a.answer,/nóng/);assert.match(a.answer,/Chưa đủ căn cứ/);assert.doesNotMatch(a.answer,/Bạn có thể tham khảo thông tin chung dưới đây/);assert.equal(a.sources.length,0);
});
test('same follow-up in Vietnamese without accents bypasses input translation',async()=>{
 const r=await normalizeLanguage({} as ChatEnv,'Nhung luc may nguoi thi khong bi','en');assert.equal(r.language,'vi');assert.equal(r.translated,false);
});
test('new technical and business topics do not inherit the previous symptom',()=>{
 for(const q of ['Nhưng lúc máy nguội khó nổ','Còn ABS là gì?','Còn địa chỉ thì sao?','Xe Toyota Vios 2022 bị hao xăng','Nhưng tôi cần đặt lịch','Còn P0420 là gì?']){const c=ruleClassify(q,initial());assert.doesNotMatch(c.query!,/rung giật khi chạy chậm/,q);}
});
test('temperature evidence is not inferred from cold-only mention or a later contradictory fact',()=>{
 assert.equal(facts('xe rung lúc máy nguội').hotOnly,false);assert.equal(facts('xe rung lúc máy nóng nhưng lúc máy nguội thì không bị').hotOnly,true);assert.equal(facts('lúc máy nguội thì không bị nhưng máy nguội cũng bị').hotOnly,false);
});
test('known repair history never implies a whole ignition system is ruled out',()=>{
 let state=initial();const c=ruleClassify(follow,state);state=nextState(c,follow,state);const b=ruleClassify('Tôi đã thay bugi rồi mà vẫn vậy.',state);assert.equal(b.contextual,true);assert.equal(facts(b.query!).plugReplaced,true);const a=generalReference(b)!;assert.match(a.answer,/thay bugi/);assert.match(a.answer,/môbin/);assert.doesNotMatch(a.answer,/loại trừ hệ thống đánh lửa|chắc chắn hỏng/i);
});
test('full conversation with SQLite and unavailable gateway still progresses through diagnosis',async()=>{
 const {env,db,sqlite}=fixture();seedKnowledge(sqlite);env.GEMINI_GATEWAY={fetch:async()=>Response.json({error:{code:'FAILED_PRECONDITION'}},{status:400})};const user=await addUser(db),conversationId=await newConversation(env,user);
 const ask=(message:string)=>sendMessage(env,user,{conversationId,requestId:crypto.randomUUID(),message});
 const a=await ask(first);assert.equal(a.status,'answered');assert.doesNotMatch(a.answer,/Bạn có thể tham khảo thông tin chung dưới đây/);
 const b=await ask(follow);assert.equal(b.status,'answered');assert.match(b.answer,/máy nguội/);assert.doesNotMatch(b.answer,/trục trặc/);
 const c=await ask('Tôi đã thay bugi rồi mà vẫn vậy.');assert.equal(c.status,'answered');assert.match(c.answer,/thay bugi/);
 const e=await ask('Nếu chỉ xảy ra khi bật điều hòa thì sao?');assert.equal(e.status,'answered');assert.match(e.answer,/điều hòa/);assert.match(e.answer,/môbin/);
 const f=await ask('Vậy tôi nên kiểm tra cái gì trước?');assert.equal(f.status,'answered');assert.match(f.answer,/kiểm tra/);assert.match(f.answer,/điều hòa/);
 const state=JSON.parse(sqlite.prepare('SELECT state_json FROM chat_conversations WHERE id=?').get(conversationId)!.state_json as string);assert.equal(state.slots.model,'xpander');assert.equal(state.slots.year,'2020');assert.equal(state.diagnosticFacts.hotOnly,true);assert.equal(state.diagnosticFacts.plugReplaced,true);
});
test('grounded generation provider error falls back to contextual reference, without fake sources',async()=>{
 const c=ruleClassify(follow,initial());const env={GEMINI_GATEWAY:{fetch:async()=>Response.json({error:{code:'NETWORK_ERROR'}},{status:503})}} as ChatEnv;
 const chunk:Chunk={id:'c',document_id:'posts:test',title:'Xpander rung giật khi chạy chậm',url:'/test',metadata_json:'{}',content:'Xe Xpander rung giật khi chạy chậm lúc máy nóng có thể liên quan đến hệ thống đánh lửa và nhiên liệu. Cần kiểm tra dữ liệu động cơ lúc máy nóng.'};
 const r=await generateGrounded(env,c,follow,[],[chunk],{model_calls:0,total_tokens:0,failed_calls:0});assert.equal(r.answer.status,'answered');assert.equal(r.mode,'general_reference');assert.equal(r.answer.sources.length,0);assert.match(r.answer.answer,/máy nguội/);
});
