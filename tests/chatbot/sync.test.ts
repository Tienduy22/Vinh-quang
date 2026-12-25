import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, seedKnowledge } from "./helpers";
import { MCP } from "../../src/lib/chatbot/mcp";
import { startSync, syncStep, cleanup } from "../../src/lib/chatbot/sync";
const url = (c: string, s: string) => "/" + c + "/" + s;
function mockMCP(options: { badTotal?: boolean; draft?: boolean; changedPosts?: boolean; deletePosts?: boolean } = {}) {
  const original = globalThis.fetch;
  let callCount = 0;
  globalThis.fetch = (async (_url: any, init: any) => {
    const req = JSON.parse(init.body);
    let result: any = {};
    if (req.method === "notifications/initialized")
      return new Response(null, { status: 202 });
    if (req.method === "tools/call") {
      const { name, arguments: a } = req.params;
      callCount++;
      if (name === "schema_get_collection")
        result = {
          fields: [
            { slug: "title", type: "string" },
            { slug: "body", type: "portableText" },
          ],
        };
      else if (name === "taxonomy_list") result = { taxonomies: [] };
      else if (name === "menu_list") result = { menus: [] };
      else if (name === "schema_list_block_types") result = { blockTypes: [] };
      else if (name === "content_list")
        result = {
          items: options.deletePosts&&a.collection==="posts"?[]:[
            {
              id: a.collection + "1",
              slug: "sample",
              status: "published",
              locale: "vi",
              updatedAt: options.changedPosts&&a.collection==="posts"?"2026-12-10T00:00:00Z":"2026-12-09T00:00:00Z",
              ...(options.draft
                ? { draftRevisionId: "draft", liveRevisionId: "live" }
                : {}),
              data: {
                title: "P0301 " + a.collection,
                body: options.changedPosts&&a.collection==="posts"?"Thông tin mới cho bài viết P0301":"Thông tin công khai P0301",
              },
            },
          ],
          total: options.badTotal ? 2 : options.deletePosts&&a.collection==="posts"?0:1,
          nextCursor: null,
        };
      result = { content: [{ type: "text", text: JSON.stringify(result) }] };
    }
    return Response.json({ jsonrpc: "2.0", id: req.id, result });
  }) as any;
  return {
    restore: () => {
      globalThis.fetch = original;
    },
    calls: () => callCount,
  };
}
function configure() {
  const f = fixture();
  const vectors = new Map<string, any>();
  Object.assign(f.env, {
    CHATBOT_MCP_URL: "https://cms.test/mcp",
    CHATBOT_MCP_TOKEN: "read-only",
    AI: { run: async () => ({ data: [Array(1024).fill(0.01)] }) },
    CHATBOT_VECTOR: {
      upsert: async (v: any[]) => {
        v.forEach((x) => vectors.set(x.id, x));
        return { mutationId: "x" };
      },
      getByIds: async (ids: string[]) =>
        ids.map((id) => vectors.get(id)).filter(Boolean),
      deleteByIds: async (ids: string[]) => {
        ids.forEach((id) => vectors.delete(id));
      },
    },
  });
  return { ...f, vectors };
}
test("MCP client blocks all writes before fetching", async () => {
  const { env } = fixture();
  await assert.rejects(
    new MCP(env).call("content_update", { id: "x" }),
    /write blocked/,
  );
});
test("snapshot stays invisible until vector verification and reconciliation complete", async () => {
  const f = configure(),
    mock = mockMCP();
  try {
    seedKnowledge(f.sqlite);
    await startSync(f.env);
    assert.equal(await startSync(f.env), false);
    let completed = false;
    for (let i = 0; i < 40; i++) {
      const step: any = await syncStep(f.env, url);
      const state = await f.db
        .prepare("SELECT active_version FROM knowledge_sync_state")
        .first();
      if (step.complete) {
        assert.notEqual(state.active_version, "v1");
        completed = true;
        break;
      }
      assert.equal(state.active_version, "v1");
    }
    assert.equal(completed, true);
    assert.equal(
      (
        await f.db
          .prepare("SELECT COUNT(*) n FROM knowledge_chunks WHERE version<>?")
          .bind("v1")
          .first()
      ).n,
      4,
    );
    assert.ok(mock.calls() > 10);
  } finally {
    mock.restore();
  }
});
test("incomplete pagination cannot activate a snapshot", async () => {
  const f = configure(),
    mock = mockMCP({ badTotal: true });
  try {
    seedKnowledge(f.sqlite);
    await startSync(f.env);
    await syncStep(f.env, url);
    await assert.rejects(syncStep(f.env, url), /Incomplete/);
    assert.equal(
      (
        await f.db
          .prepare("SELECT active_version FROM knowledge_sync_state")
          .first()
      ).active_version,
      "v1",
    );
  } finally {
    mock.restore();
  }
});
test("draft content never enters knowledge index", async () => {
  const f = configure(),
    mock = mockMCP({ draft: true });
  try {
    await startSync(f.env);
    await syncStep(f.env, url);
    await assert.rejects(syncStep(f.env, url), /Pending draft/);
    assert.equal(
      (await f.db.prepare("SELECT COUNT(*) n FROM knowledge_documents").first())
        .n,
      0,
    );
  } finally {
    mock.restore();
  }
});
test("vector propagation lag postpones activation", async () => {
  const f = configure(),
    mock = mockMCP();
  try {
    seedKnowledge(f.sqlite);
    await startSync(f.env);
    for (let i = 0; i < 10; i++) await syncStep(f.env, url);
    const saved = [...f.vectors];
    f.vectors.clear();
    const step: any = await syncStep(f.env, url);
    assert.equal(step.waitingForVectors, true);
    assert.equal(
      (
        await f.db
          .prepare("SELECT active_version FROM knowledge_sync_state")
          .first()
      ).active_version,
      "v1",
    );
    for (const [id, v] of saved) f.vectors.set(id, v);
  } finally {
    mock.restore();
  }
});
test("retention removes expired users and caches", async () => {
  const f = configure();
  f.sqlite.exec(
    "INSERT INTO chat_users VALUES('old',1,1);INSERT INTO chat_conversations(id,user_id,created_at,updated_at) VALUES('c','old',1,1)",
  );
  await cleanup(f.env);
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) n FROM chat_users").first()).n,
    0,
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) n FROM chat_conversations").first()).n,
    0,
  );
});

test('V2.3 full incremental snapshot cycle: no-op, one edit, one deletion',async()=>{
 const f=configure(),options:{changedPosts?:boolean;deletePosts?:boolean}={},mock=mockMCP(options);let embedded=0;
 f.env.AI={run:async(_m,p)=>{embedded+=p.text.length;return {data:p.text.map(()=>Array(1024).fill(.01))};}};
 const run=async()=>{assert.equal(await startSync(f.env),true);for(let i=0;i<70;i++){const r:any=await syncStep(f.env,url);if(r.complete)return r;}throw new Error('Sync did not complete');};
 try{const a=await run();assert.equal(embedded,4);const b=await run();assert.equal(b.unchanged,true);assert.equal(a.version,b.version);assert.equal(embedded,4);
 options.changedPosts=true;const c=await run();assert.notEqual(c.version,a.version);assert.equal(c.reused,3);assert.equal(c.embedded,1);assert.equal(embedded,5);
 options.deletePosts=true;const d=await run();assert.notEqual(d.version,c.version);assert.equal(d.reused,3);assert.equal(d.embedded,0);assert.equal(embedded,5);assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM knowledge_documents WHERE version=? AND collection='posts'").get(d.version)!.n,0);
 }finally{mock.restore();}
});
