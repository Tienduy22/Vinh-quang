import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalogScope,acceptCatalogHint,parseIntentPrediction} from '../../src/lib/chatbot/catalog-intent';
import {ruleClassify,classify} from '../../src/lib/chatbot/classifier';
import {directBusiness} from '../../src/lib/chatbot/direct-data';
import {consultationRoute,serviceTitle,type ServiceKey} from '../../src/lib/chatbot/consultation';
import {fixture,seedKnowledge} from './helpers';
import type {State} from '../../src/lib/chatbot/types';
const serviceQuestions=['Dịch vụ của bạn là gì?','Bên bạn làm những gì?','Vinh Quang Motors cung cấp những dịch vụ nào?','Gara có dịch vụ gì không?','Cho tôi xem danh sách dịch vụ','Dịch vụ bên bạn như thế nào?','Các dịch vụ hiện có','Dịch vụ gồm những gì?','what is your service','What are your services?','What do you do?','Can you list your services?','What services does Vinh Quang Motors provide?'];
for(const q of serviceQuestions)test('catalog services: '+q,()=>{assert.equal(catalogScope(q),'services');const c=ruleClassify(q);assert.equal(c.intent,'service_inquiry');assert.equal(c.catalogScope,'services');});
for(const q of ['Bên bạn có những phụ tùng gì?','Danh sách sản phẩm','Phụ tùng của bạn là gì?','What spare parts do you sell?'])test('catalog products: '+q,()=>{assert.equal(catalogScope(q),'products');assert.equal(ruleClassify(q).catalogScope,'products');});
for(const q of ['Bên bạn có dịch vụ bảo hiểm không?','Bên bạn có dịch vụ độ đèn nào không?','Giá dịch vụ là bao nhiêu?','Bảo dưỡng Xpander 40000km gồm những gì?','Còn dịch vụ sửa chữa thân vỏ thì sao?','Mã P0301 nghĩa là gì?','Đặt lịch bảo dưỡng','Không hỏi dịch vụ','Có lọc dầu Toyota Vios không?','Bên bạn có dịch vụ nào cho Toyota Vios?','Dịch vụ có giúp sửa lỗi P0301 không?'])test('do not widen scope: '+q,()=>{assert.equal(ruleClassify(q).catalogScope,undefined);});
test('semantic router accepts new paraphrase, not a hard-coded list phrase',async()=>{
 const {env}=fixture();let calls=0;
 env.GEMINI_GATEWAY={fetch:async(_url,init)=>{calls++;const body=JSON.parse(String(init?.body));assert.match(body.system,/catalogScope/);return Response.json({text:JSON.stringify({intent:'service_inquiry',confidence:.92,catalogScope:'services'})});}};
 const c=await classify(env,'Tôi muốn biết phạm vi hỗ trợ của cơ sở này',{});assert.equal(c.intent,'service_inquiry');assert.equal(c.catalogScope,'services');assert.equal(calls,1);
});
test('semantic scope schema strict, conflicting and unsafe hints rejected',()=>{
 assert.equal(parseIntentPrediction({intent:'service_inquiry',confidence:1.01,catalogScope:'services'}),undefined);
 assert.equal(parseIntentPrediction({intent:'service_inquiry',confidence:.9,catalogScope:'unknown'}),undefined);
 assert.equal(parseIntentPrediction({intent:'service_inquiry',confidence:.9,catalogScope:'services',action:'booking_form'}),undefined);
 assert.equal(acceptCatalogHint('Xe mất phanh',ruleClassify('Xe mất phanh'),'services',.99),false);
 assert.equal(acceptCatalogHint('Tư vấn bảo hiểm',ruleClassify('Tư vấn bảo hiểm'),'services',.99),false);
 assert.equal(acceptCatalogHint('Dịch vụ độ đèn',ruleClassify('Dịch vụ độ đèn'),'services',.99),false);
 assert.equal(acceptCatalogHint('Cơ sở hỗ trợ gì?',ruleClassify('Cơ sở hỗ trợ gì?'),'services',.5),false);
});
test('invalid model result never fabricates catalog scope',async()=>{const {env}=fixture();env.GEMINI_GATEWAY={fetch:async()=>Response.json({text:JSON.stringify({intent:'service_inquiry',confidence:.95,catalogScope:'services',action:'booking_form'})})};const c=await classify(env,'Phạm vi hỗ trợ của cơ sở này',{});assert.equal(c.catalogScope,undefined);});
test('catalog data uses active published entries only, not unrelated posts or demo',async()=>{
 const {env,sqlite}=fixture();seedKnowledge(sqlite);
 const keys:ServiceKey[]=['insurance','maintenance','rescue','paint','overhaul','body','interior','enginebay'];
 const ins=sqlite.prepare('INSERT INTO knowledge_documents VALUES(?,?,?,?,?,?,?,?,?,?,?)');
 for(const k of keys)ins.run(k,'v1',k,'services',serviceTitle(k),'/dich-vu/'+k,'Nội dung','{}','h',1,1);
 ins.run('demo','v1','demo','services','Dịch vụ DEMO','/demo','Nội dung','{"isDemo":true}','h',1,1);
 ins.run('unindexed','v1','unindexed','services','Dịch vụ CHƯA INDEX','/unindexed','Nội dung','{}','h',1,0);
 const result=await directBusiness(env,'v1',ruleClassify('Dịch vụ của bạn là gì?'),'Dịch vụ của bạn là gì?');
 assert.equal(result?.answer.status,'answered');for(const k of keys)assert.ok(result?.answer.answer.includes(serviceTitle(k)));assert.doesNotMatch(result!.answer.answer,/DEMO|CHƯA INDEX|P0301/);assert.equal(result?.answer.sources.length,6);assert.ok(result?.chunks.every(c=>c.collection==='services'));
});
test('empty catalog gives honest handoff, no unrelated RAG answers',async()=>{const {env,sqlite}=fixture();seedKnowledge(sqlite);const q='Dịch vụ của bạn là gì?';const a=await directBusiness(env,'v1',ruleClassify(q),q);assert.equal(a?.answer.status,'handoff_required');assert.deepEqual(a?.answer.sources,[]);});
test('product catalog comes from products collection only',async()=>{const {env,sqlite}=fixture();seedKnowledge(sqlite);sqlite.prepare('INSERT INTO knowledge_documents VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('part','v1','part','products','Lọc dầu chính hãng','/san-pham/loc-dau','Nội dung','{}','h',1,1);const q='Danh sách sản phẩm';const a=await directBusiness(env,'v1',ruleClassify(q),q);assert.equal(a?.answer.status,'answered');assert.match(a!.answer.answer,/Lọc dầu/);assert.equal(a?.chunks[0].collection,'products');});
test('catalog context only inherits short follow-ups, then named service and unrelated topic switch',()=>{
 const state:State={intent:'service_inquiry',catalogScope:'services',slots:{},question:'Dịch vụ của bạn là gì?'};
 const follow=ruleClassify('Kể tên đi',state);assert.equal(follow.catalogScope,'services');assert.equal(follow.contextual,true);
 const c=ruleClassify('Bảo dưỡng thì sao?',state);assert.equal(consultationRoute('Bảo dưỡng thì sao?',c,state)?.key,'maintenance');
 const d=ruleClassify('P0301 là gì?',state);assert.equal(d.intent,'error_code_lookup');assert.equal(d.catalogScope,undefined);
 const e=ruleClassify('Còn địa chỉ thì sao?',state);assert.equal(e.intent,'contact_location');assert.equal(e.catalogScope,undefined);
 const f=ruleClassify('Còn xe mất phanh?',state);assert.equal(f.intent,'roadside_assistance');
});
test('explicit general catalog clears a stale insurance topic',()=>{const state:State={intent:'service_inquiry',consultation:{service:'insurance'},slots:{model:'vios'}};const c=ruleClassify('Còn các dịch vụ khác?',state);assert.equal(c.catalogScope,'services');assert.equal(c.contextual,false);assert.deepEqual(c.slots,{});});
test('semantic continuation understands a new follow-up paraphrase without changing the known service',async()=>{
 const {env}=fixture();const state:State={intent:'service_inquiry',consultation:{service:'insurance'},question:'Dịch vụ bảo hiểm',slots:{model:'vios'}};
 env.GEMINI_GATEWAY={fetch:async(_u,init)=>{const body=JSON.parse(String(init?.body));const input=JSON.parse(body.user);assert.equal(input.service,'insurance');return Response.json({text:JSON.stringify({intent:'service_inquiry',confidence:.94,dialogueAct:'continue_consultation'})});}};
 const c=await classify(env,'Bạn có thể giải thích thêm một chút được không?',state);assert.equal(c.semanticContinuation,true);assert.equal(c.contextual,true);
 const technical=await classify(env,'Còn ABS là gì?',state);assert.equal(technical.intent,'automotive_knowledge');assert.equal(technical.semanticContinuation,undefined);
});
