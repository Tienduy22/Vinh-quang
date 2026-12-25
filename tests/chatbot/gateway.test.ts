import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateJSON, GatewayError, deadline } from '../../src/lib/chatbot/ai';
import { validateAnswer } from '../../src/lib/chatbot/schemas';
import type { ChatEnv } from '../../src/lib/chatbot/types';
const answer = { status:'answered', answer:'OK', sources:['s1'], missingSlots:[], suggestedActions:[] };
const env = (fetch: (input: Request|string, init?: RequestInit) => Promise<Response>) => ({ GEMINI_GATEWAY:{fetch} }) as ChatEnv;
test('Gemini uses Service Binding and parses JSON with token counts', async () => {
  let called = false;
  const result = await generateJSON(env(async (url, init) => {
    called = true;
    assert.equal(url, 'https://gemini-gateway.internal/generate');
    assert.equal(init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(init?.body)), {system:'system',user:'{"question":"hi"}'});
    return Response.json({text:JSON.stringify(answer),inputTokens:12,outputTokens:8});
  }), 'system', {question:'hi'});
  assert.ok(called);
  assert.deepEqual(validateAnswer(result.data,['s1']),answer);
  assert.equal(result.usage.input_tokens,12);
});
test('missing binding, bad response and gateway error are distinct failures', async () => {
  await assert.rejects(generateJSON({} as ChatEnv,'s',{q:'x'}), (e: unknown) => e instanceof GatewayError && e.code === 'MISSING_BINDING');
  await assert.rejects(generateJSON(env(async () => Response.json({text:'not json'})),'s',{q:'x'}), (e: unknown) => e instanceof GatewayError && e.code === 'INVALID_JSON');
  await assert.rejects(generateJSON(env(async () => Response.json({error:{code:'FAILED_PRECONDITION',message:'private'}},{status:502})),'s',{q:'x'}), (e: unknown) => e instanceof GatewayError && e.code === 'FAILED_PRECONDITION');
  assert.throws(() => validateAnswer({...answer,sources:['invented']},['s1']));
});
test('timeout and prompt limit fail without truncation', async () => {
  await assert.rejects(deadline(new Promise(() => {}), 1), /AI timeout/);
  await assert.rejects(generateJSON(env(async () => { throw new Error('AI timeout'); }),'s',{q:'x'}), (e: unknown) => e instanceof GatewayError && e.code === 'TIMEOUT');
  await assert.rejects(generateJSON(env(async () => { throw new Error('should not call'); }),'s',{q:'x'.repeat(30000)}), (e: unknown) => e instanceof GatewayError && e.code === 'PROMPT_TOO_LARGE');
});
test('Gemini model is absent from Workers AI calls', () => {
  for (const file of ['src/lib/chatbot/ai.ts','src/lib/chatbot/classifier.ts','src/lib/chatbot/orchestrator.ts'])
    assert.doesNotMatch(readFileSync(file,'utf8'), /AI\.run\s*\(\s*['"]google\/gemini-3\.1-flash-lite/);
});

// V2.4.4: real generateJSON adapter against the new failover router, no live Google calls.
test('ordered gateway integrates with chatbot JSON adapter and preserves its deadline', async () => {
  const { routeGenerate, DEFAULT_MODELS } = await import('../../gateway/gemini/router.mjs');
  const calls: string[] = [];
  const cooldowns = new Map<string, number>();
  const result = await generateJSON(env(async (_url, init) => {
    const timeout = Number(new Headers(init?.headers).get('x-vq-budget-ms'));
    assert.equal(timeout, 6500);
    return routeGenerate({env:{CF_AIG_ACCOUNT_ID:'a'.repeat(32),CF_AIG_GATEWAY_ID:'vinhquang-ai-gateway',CF_AIG_TOKEN:'mock-key'},body:JSON.parse(String(init?.body)),budgetMs:timeout,
      store:{get:async (key:string)=>cooldowns.get(key),cooldown:async (key:string,until:number)=>{cooldowns.set(key,until);}},
      fetcher:async (url:string)=>{
        const model=url.split('/').at(-1)!.split(':')[0]; calls.push(model);
        if(model!==DEFAULT_MODELS[2])return Response.json({error:{status:'RESOURCE_EXHAUSTED'}},{status:429});
        return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(answer)}]}}],usageMetadata:{promptTokenCount:12,candidatesTokenCount:8}});
      }});
  }), 'system', {question:'hi'}, 6500);
  assert.deepEqual(calls,DEFAULT_MODELS);
  assert.deepEqual(validateAnswer(result.data,['s1']),answer);
  assert.deepEqual(result.usage,{input_tokens:12,output_tokens:8});
});
