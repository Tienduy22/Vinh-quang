import { embeddingId,type ChatEnv } from "./types";
import { MCP } from "./mcp";
import { clean, publicText, chunkText, hash, normalize } from "./text";
import { slots } from "./classifier";
import { activeBase,unchangedSnapshot,incrementalVectors,autoSyncDue } from "./incremental-sync";
import { retryTransient, transientSyncError } from "./sync-recovery";
import { cleanKnowledge } from "./query";
type SourceUrl = (collection: string, slug: string) => string;
const collections = ["pages", "posts", "products", "services"];
type Job = {
  version: string;
  phase: "metadata" | "scan" | "index" | "verify" | "reconcile";
  collection: number;
  cursor?: string;
  total?: number;
  seen: number;
  after?: string;
  counts: Record<string, number>;
  metadata: Record<string, any>;
  force?: boolean;
  noChange?: boolean;
  reused?: number;
  embedded?: number;
  embeddingModel?: string;
};
function items(value: any): any[] {
  if (Array.isArray(value)) return value;
  for (const key of [
    "items",
    "collections",
    "taxonomies",
    "menus",
    "terms",
    "blockTypes",
  ])
    if (Array.isArray(value?.[key])) return value[key];
  throw new Error("Unexpected MCP list shape");
}
export async function startSync(env: ChatEnv,force=false) {
  if (!env.CHATBOT_VECTOR || !env.AI)
    throw new Error("Full sync requires AI and Vectorize bindings");
  const db = env.CHATBOT_DB,
    version = crypto.randomUUID();
  const job: Job = {
    version,
    phase: "metadata",
    collection: 0,
    seen: 0,
    counts: {},
    metadata: {},
    force,embeddingModel:embeddingId(env),reused:0,embedded:0,
  };
  // Conditional singleton update serializes starters. Version is inserted only for the winning job.
  const result=await db.batch([
    db.prepare("UPDATE knowledge_sync_state SET job_json=?,last_error=NULL WHERE id=1 AND job_json IS NULL AND lease_until<?").bind(JSON.stringify(job),Date.now()),
    db.prepare("INSERT INTO knowledge_versions(id,status,created_at) SELECT ?,'building',? FROM knowledge_sync_state WHERE id=1 AND json_extract(job_json,'$.version')=?").bind(version,Date.now(),version),
  ]);
  if(!result[0].meta.changes)return false;
  return true;
}
async function document(
  env: ChatEnv,
  job: Job,
  collection: string,
  item: any,
  sourceUrl: SourceUrl,
) {
  if (item.status !== "published" || (item.locale && item.locale !== "vi"))
    throw new Error("Non-public or wrong-locale data");
  // Never index a draft accidentally exposed by an overprivileged MCP token.
  if (item.draftRevisionId && item.draftRevisionId !== item.liveRevisionId)
    throw new Error(
      "Pending draft: publish/discard or provide a published-only source before retry",
    );
  if (
    typeof item.id !== "string" ||
    typeof item.slug !== "string" ||
    !item.data
  )
    throw new Error("Invalid entry");
  const schema = job.metadata.schemas[collection];
  const fields = items({
    items: schema.fields || schema.collection?.fields || [],
  });
  const allowed = new Set(
    fields
      .filter((f: any) =>
        [
          "string",
          "text",
          "portableText",
          "json",
          "blocks",
          "integer",
          "number",
          "select",
          "multiSelect",
          "repeater",
          "boolean",
        ].includes(f.type),
      )
      .map((f: any) => f.slug || f.name),
  );
  const data = Object.fromEntries(
    Object.entries(item.data).filter(
      ([k]) =>
        allowed.has(k) && !/(secret|password|token|internal|admin)/i.test(k),
    ),
  );
  if (!item.data.compatibility_verified) delete data.compatible_vehicles;
  const title = clean(String(item.data.title || item.slug)),
    content = cleanKnowledge(publicText(data));
  if (!content) throw new Error("Empty public content or unsupported schema");
  const metadata = {
    locale: "vi",
    updatedAt: item.updatedAt,
    publishedAt: item.publishedAt,
    slots: slots(title + " " + content),
    excerpt: clean(String(item.data.excerpt || "")),
    taxonomies: item.taxonomies || {},
    imageAlt: item.data.featured_image?.alt || "",
    compatibilityVerified: item.data.compatibility_verified === true,
    isDemo: item.data.is_demo === true || item.data.is_demo === "true",
    reliability: /khuyến mãi|khuyen mai/i.test(title)
      ? "dated-promotion"
      : "reference",
  };
  const id = collection + ":" + item.id,
    url = sourceUrl(collection, item.slug);
  await env.CHATBOT_DB.prepare(
    "INSERT INTO knowledge_documents(id,version,source_id,collection,title,url,content,metadata_json,content_hash,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(version,id) DO UPDATE SET title=excluded.title,url=excluded.url,content=excluded.content,metadata_json=excluded.metadata_json,content_hash=excluded.content_hash,updated_at=excluded.updated_at",
  )
    .bind(
      id,
      job.version,
      item.id,
      collection,
      title,
      url,
      content,
      JSON.stringify(metadata),
      await hash(JSON.stringify([title, content, metadata, url])),
      Date.parse(item.updatedAt) || Date.now(),
    )
    .run();
}
export async function syncStep(env: ChatEnv, sourceUrl: SourceUrl) {
  const db = env.CHATBOT_DB,
    token = crypto.randomUUID();
  const claim = await db
    .prepare(
      "UPDATE knowledge_sync_state SET lease_token=?,lease_until=? WHERE id=1 AND lease_until<? AND job_json IS NOT NULL",
    )
    .bind(token, Date.now() + 240000, Date.now())
    .run();
  if (!claim.meta.changes) {
    const current=await db.prepare("SELECT job_json,active_version FROM knowledge_sync_state WHERE id=1").first<{job_json:string|null;active_version:string|null}>();
    return current&&!current.job_json&&current.active_version?{complete:true,version:current.active_version}:{busy:true};
  }
  let job: Job | undefined;
  let operation="sync", documentId="";
  try {
    const state = await db
      .prepare("SELECT job_json FROM knowledge_sync_state WHERE id=1")
      .first<{ job_json: string }>();
    job = JSON.parse(state!.job_json);
    const j = job!,
      mcp = new MCP(env);
    if((j.embeddingModel||"@cf/baai/bge-m3")!==embeddingId(env))throw new Error("Embedding model changed during sync; cancel building snapshot and start again");
    const base=await activeBase(env);
    if (j.phase === "metadata") {
      // Metadata is public only. Store schemas, terms, menu labels/destinations, no credentials.
      const schemas: Record<string, any> = {};
      for (const c of collections)
        schemas[c] = await mcp.call("schema_get_collection", { slug: c });
      j.metadata = {
        schemas,
        settings: await mcp.call("settings_get"),
        blocks: await mcp.call("schema_list_block_types"),
        taxonomies: await mcp.call("taxonomy_list"),
        menus: await mcp.call("menu_list", { locale: "vi" }),
        terms: {},
      };
      for (const t of items(j.metadata.taxonomies)) {
        let cursor;
        const terms: any[] = [];
        do {
          const page = await mcp.call("taxonomy_list_terms", {
            taxonomy: t.name || t.slug,
            locale: "vi",
            limit: 100,
            ...(cursor ? { cursor } : {}),
          });
          terms.push(...items(page));
          if (page.nextCursor === cursor && cursor)
            throw new Error("Repeated taxonomy cursor");
          cursor = page.nextCursor;
        } while (cursor);
        j.metadata.terms[t.name || t.slug] = terms;
      }
      j.metadata.menuDetails = [];
      for (const menu of items(j.metadata.menus))
        j.metadata.menuDetails.push(
          await mcp.call("menu_get", { name: menu.name, locale: "vi" }),
        );
      const publicSettings = Object.fromEntries(
        Object.entries(j.metadata.settings).filter(([k]) =>
          ["title", "tagline", "url", "social", "timezone"].includes(k),
        ),
      );
      j.metadata.settings = publicSettings;
      const publicInfo =
        publicText(publicSettings) +
        "\n\n" +
        publicText(j.metadata.menuDetails);
      if (publicInfo.trim())
        await db
          .prepare(
            "INSERT OR REPLACE INTO knowledge_documents(id,version,source_id,collection,title,url,content,metadata_json,content_hash,updated_at,indexed) VALUES(?,?,?,?,?,?,?,?,?,?,0)",
          )
          .bind(
            "site:public",
            j.version,
            "public",
            "site",
            "Thông tin và điều hướng Vinh Quang",
            "/",
            publicInfo,
            JSON.stringify({
              slots: {},
              excerpt: "Thông tin công khai",
              taxonomies: {},
              reliability: "reference",
            }),
            await hash(publicInfo),
            Date.now(),
          )
          .run();
      j.phase = "scan";
    } else if (j.phase === "scan" || j.phase === "reconcile") {
      const collection = collections[j.collection],
        page = await mcp.call("content_list", {
          collection,
          status: "published",
          locale: "vi",
          limit: 20,
          orderBy: "createdAt",
          order: "asc",
          markdown: true,
          ...(j.cursor ? { cursor: j.cursor } : {}),
        });
      if (!Number.isInteger(page.total) || page.total < 0)
        throw new Error("Missing collection total");
      if (j.total === undefined) j.total = page.total;
      if (j.total !== page.total)
        throw new Error("Corpus changed during pagination; restart sync");
      for (const entry of items(page)) {
        if (j.phase === "scan")
          await document(env, j, collection, entry, sourceUrl);
        else {
          const row = await db
            .prepare(
              "SELECT updated_at FROM knowledge_documents WHERE version=? AND source_id=? AND collection=?",
            )
            .bind(j.version, entry.id, collection)
            .first<{ updated_at: number }>();
          if (!row || row.updated_at !== (Date.parse(entry.updatedAt) || 0))
            throw new Error("Corpus changed during indexing; restart sync");
        }
        j.seen++;
      }
      if (page.nextCursor === j.cursor && j.cursor)
        throw new Error("Repeated content cursor");
      j.cursor = page.nextCursor || undefined;
      if (!j.cursor) {
        if (j.seen !== j.total) throw new Error("Incomplete published corpus");
        if (j.phase === "scan") j.counts[collection] = j.seen;
        else if (j.counts[collection] !== j.seen)
          throw new Error("Corpus count changed");
        j.collection++;
        j.total = undefined;
        j.seen = 0;
        if (j.collection === collections.length) {
          if (j.phase === "scan") {
            if(!j.force&&await unchangedSnapshot(env,j.version,j.metadata,base)){
              j.noChange=true;j.phase="reconcile";j.collection=0;j.seen=0;j.cursor=undefined;j.total=undefined;
            }else j.phase = "index";
          } else {
            if(j.noChange&&base&&await unchangedSnapshot(env,j.version,j.metadata,base)){
              await db.batch([db.prepare("UPDATE knowledge_versions SET status='failed' WHERE id=? AND status='building'").bind(j.version),db.prepare("UPDATE knowledge_sync_state SET job_json=NULL,last_sync=?,last_error=NULL WHERE id=1 AND lease_token=?").bind(Date.now(),token)]);
              return {complete:true,version:base.id,counts:j.counts,unchanged:true,reused:0,embedded:0};
            }
            if(j.noChange)throw new Error("Corpus changed during unchanged check; restart sync");
            j.metadata._vqEmbeddingModel=embeddingId(env);
            await db.batch([
              db
                .prepare(
                  "UPDATE knowledge_versions SET status='active',activated_at=?,metadata_json=? WHERE id=?",
                )
                .bind(Date.now(), JSON.stringify(j.metadata), j.version),
              db
                .prepare(
                  "UPDATE knowledge_versions SET status='retired' WHERE id<>? AND status='active'",
                )
                .bind(j.version),
              db.prepare("DELETE FROM answer_cache"),
              db
                .prepare(
                  "UPDATE knowledge_sync_state SET active_version=?,job_json=NULL,last_sync=?,last_error=NULL WHERE id=1 AND lease_token=?",
                )
                .bind(j.version, Date.now(), token),
            ]);
            return { complete: true, version: j.version, counts: j.counts,reused:j.reused||0,embedded:j.embedded||0 };
          }
        }
      }
    } else if (j.phase === "index") {
      const docs = (
        await db
          .prepare(
            "SELECT * FROM knowledge_documents WHERE version=? AND indexed=0 LIMIT 1",
          )
          .bind(j.version)
          .all<any>()
      ).results;
      for (const d of docs) {
        documentId=d.id;
        const chunks = chunkText(d.content),
          vectors: {id:string;values:number[];namespace:string;metadata:{document:string}}[] = [];
        const statements: D1PreparedStatement[] = [];
        const metadata = JSON.parse(d.metadata_json);
        const done = await db
          .prepare(
            "SELECT COUNT(*) n FROM knowledge_chunks WHERE version=? AND document_id=?",
          )
          .bind(j.version, d.id)
          .first<{ n: number }>();
        const offset = done?.n || 0,
          end = Math.min(chunks.length, offset + 4);
        operation="embedding";
        const reuse=await retryTransient(()=>incrementalVectors(env,base,d,chunks.slice(offset,end),j.force));
        const batch=reuse.values;
        for (let i = offset; i < end; i++) {
          const id = await hash(j.version + ":" + d.id + ":" + i),
            text = chunks[i],
            contentHash = await hash(text),
            vector = batch[i-offset];
          vectors.push({
            id,
            values: vector,
            namespace: j.version,
            metadata: { document: d.id },
          });
          statements.push(
            db
              .prepare(
                "INSERT OR IGNORE INTO knowledge_chunks VALUES(?,?,?,?,?,?,?)",
              )
              .bind(id, j.version, d.id, i, text, contentHash, d.metadata_json),
          );
          statements.push(
            db.prepare("DELETE FROM knowledge_fts WHERE chunk_id=?").bind(id),
          );
          statements.push(
            db
              .prepare("INSERT INTO knowledge_fts VALUES(?,?,?,?,?,?,?)")
              .bind(
                id,
                j.version,
                normalize(d.title),
                normalize(Object.values(metadata.slots || {}).join(" ")),
                normalize(publicText(metadata.taxonomies)),
                normalize(metadata.excerpt || ""),
                normalize(text),
              ),
          );
        }
        // Bound D1 batches; retry is idempotent and version remains invisible until complete.
        operation="vector_upsert";
        for (let i = 0; i < vectors.length; i += 50)
          await retryTransient(()=>env.CHATBOT_VECTOR!.upsert(vectors.slice(i, i + 50)));
        operation="d1_index";
        for (let i = 0; i < statements.length; i += 60)
          await db.batch(statements.slice(i, i + 60));
        j.reused=(j.reused||0)+reuse.reused;j.embedded=(j.embedded||0)+reuse.embedded;
        if (end === chunks.length)
          await db
            .prepare(
              "UPDATE knowledge_documents SET indexed=1 WHERE version=? AND id=?",
            )
            .bind(j.version, d.id)
            .run();
      }
      if (!docs.length) {
        j.phase = "verify";
        j.after = "";
      }
    } else if (j.phase === "verify") {
      const rows = (
        await db
          .prepare(
            "SELECT id FROM knowledge_chunks WHERE version=? AND id>? ORDER BY id LIMIT 20",
          )
          .bind(j.version, j.after || "")
          .all<{ id: string }>()
      ).results;
      if (rows.length) {
        const found = await env.CHATBOT_VECTOR!.getByIds(rows.map((r) => r.id));
        if (
          found.length !== rows.length ||
          found.some((v) => v.namespace !== j.version)
        )
          return { waitingForVectors: true };
        j.after = rows.at(-1)!.id;
      } else {
        const count = await db
          .prepare("SELECT COUNT(*) n FROM knowledge_chunks WHERE version=?")
          .bind(j.version)
          .first<{ n: number }>();
        if (!count?.n) throw new Error("No knowledge chunks");
        j.phase = "reconcile";
        j.collection = 0;
        j.seen = 0;
        j.cursor = undefined;
        j.total = undefined;
      }
    }
    await db
      .prepare(
        "UPDATE knowledge_sync_state SET job_json=?,last_error=NULL WHERE id=1 AND lease_token=?",
      )
      .bind(JSON.stringify(j), token)
      .run();
    return { phase: j.phase, counts: j.counts,reused:j.reused||0,embedded:j.embedded||0 };
  } catch (e) {
    const raw = (e instanceof Error ? e.message : "Sync failed").replace(/Bearer\s+[^\s,;]+/gi,"Bearer [redacted]").replace(/([?&](?:token|key|secret)=)[^&\s]+/gi,"$1[redacted]");
    const reason = `${job?.phase||"unknown"}/${operation}${documentId?"/"+documentId:""}: ${raw}`;
    // Discard partial snapshot from serving; retain job for operator diagnosis/restart.
    await db
      .prepare(
        "UPDATE knowledge_sync_state SET last_error=? WHERE id=1 AND lease_token=?",
      )
      .bind(reason.slice(0, 200), token)
      .run();
    throw e;
  } finally {
    await db
      .prepare(
        "UPDATE knowledge_sync_state SET lease_until=0,lease_token=NULL WHERE id=1 AND lease_token=?",
      )
      .bind(token)
      .run();
  }
}
export async function cleanup(env: ChatEnv) {
  const db = env.CHATBOT_DB,
    now = Date.now();
  await db.batch([
    db
      .prepare("DELETE FROM chat_users WHERE last_seen_at<?")
      .bind(now - 90 * 86400000),
    db
      .prepare(
        "DELETE FROM chat_conversations WHERE updated_at<? AND lock_until<?",
      )
      .bind(now - 90 * 86400000, now),
    db.prepare("DELETE FROM rate_limits WHERE expires_at<?").bind(now),
    db.prepare("DELETE FROM answer_cache WHERE expires_at<?").bind(now),
    db
      .prepare("DELETE FROM question_stats WHERE started_at<?")
      .bind(now - 7 * 86400000),
    db
      .prepare("DELETE FROM chat_metrics WHERE created_at<?")
      .bind(now - 90 * 86400000),
    db
      .prepare("DELETE FROM embedding_cache WHERE last_used<?")
      .bind(now - 7 * 86400000),
  ]);
  const old = (
    await db
      .prepare(
        "SELECT id FROM knowledge_versions WHERE status IN ('retired','failed') AND created_at<? LIMIT 1",
      )
      .bind(now - 86400000)
      .all<{ id: string }>()
  ).results;
  for (const v of old) {
    const rows = (
      await db
        .prepare("SELECT id FROM knowledge_chunks WHERE version=? LIMIT 100")
        .bind(v.id)
        .all<{ id: string }>()
    ).results;
    if (rows.length) {
      await env.CHATBOT_VECTOR?.deleteByIds(rows.map((r) => r.id));
      await db.batch(
        rows.map((r) =>
          db.prepare("DELETE FROM knowledge_chunks WHERE id=?").bind(r.id),
        ),
      );
    } else
      await db
        .prepare("DELETE FROM knowledge_versions WHERE id=?")
        .bind(v.id)
        .run();
  }
}
export async function scheduledChat(env: ChatEnv, sourceUrl: SourceUrl) {
  if (env.CHATBOT_ENABLED !== "true" || !env.CHATBOT_DB) return;
  await cleanup(env);
  const state = await env.CHATBOT_DB.prepare(
    "SELECT job_json,last_sync,last_error FROM knowledge_sync_state WHERE id=1",
  ).first<any>();
  if (!state) return;
  if (autoSyncDue(state.last_sync,!!state.job_json,env.CHATBOT_SYNC_INTERVAL_HOURS))
    await startSync(env);
  if (!state.last_error || transientSyncError(state.last_error)) {
    const deadline = Date.now() + 200000;
    for (let step = 0; step < 20 && Date.now() < deadline; step++) {
      const result = await syncStep(env, sourceUrl);
      if (result.complete || result.busy || result.waitingForVectors) break;
    }
  }
}
