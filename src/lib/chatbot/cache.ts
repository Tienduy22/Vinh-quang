import {
  type ChatEnv,
  type Classification,
  type Answer,
  CONFIG,
  modelId,
} from "./types";
import { normalize, hash, sensitive, semanticGuard, cosine } from "./text";
import { embed } from "./ai";
import { answerSchema } from "./schemas";
const ttls: Record<string, number> = {
  automotive_knowledge: 7,
  component_function: 7,
  maintenance_advice: 7,
  service_inquiry: 7,
  error_code_lookup: 14,
  company_info: 30,
};
export function cacheEligible(q: string, c: Classification) {
  return (
    Boolean(ttls[c.intent]) &&
    !c.contextual &&
    !sensitive(q) &&
    !c.slots.symptom &&
    !/\b(toi|minh|cua em|xe nay|hom nay|hien tai|gia|khuyen mai|ton kho|khong|chua)\b/.test(
      normalize(q),
    )
  );
}
export function entityKey(c: Classification) {
  return JSON.stringify(
    Object.entries(c.slots).sort(([a], [b]) => a.localeCompare(b)),
  );
}
export async function cacheKey(
  env: ChatEnv,
  q: string,
  c: Classification,
  version: string,
) {
  return hash(
    JSON.stringify([
      "vi",
      c.intent,
      entityKey(c),
      normalize(q),
      version,
      CONFIG.prompt,
      CONFIG.policy,
      modelId(env),
    ]),
  );
}
export async function cached(
  env: ChatEnv,
  q: string,
  c: Classification,
  version: string,
) {
  const key = await cacheKey(env, q, c, version),
    db = env.CHATBOT_DB;
  let row = await db
    .prepare(
      "SELECT * FROM answer_cache WHERE cache_key=? AND expires_at>? AND knowledge_version=?",
    )
    .bind(key, Date.now(), version)
    .first<any>();
  if (!row && env.CHAT_SEMANTIC_CACHE === "true" && ["automotive_knowledge","component_function"].includes(c.intent)) {
    const candidates = (
      await db
        .prepare(
          "SELECT * FROM answer_cache WHERE intent=? AND entity_key=? AND knowledge_version=? AND model_id=? AND prompt_version=? AND expires_at>? AND embedding_json IS NOT NULL ORDER BY hit_count DESC LIMIT 10",
        )
        .bind(
          c.intent,
          entityKey(c),
          version,
          modelId(env),
          CONFIG.prompt,
          Date.now(),
        )
        .all<any>()
    ).results.filter((r) => semanticGuard(q, r.question));
    if (candidates.length) {
      const v = await embed(env, q);
      row = candidates
        .map((r) => ({ r, score: cosine(v, JSON.parse(r.embedding_json)) }))
        .filter((x) => x.score >= 0.95)
        .sort((a, b) => b.score - a.score)[0]?.r;
    }
  }
  if (!row) return null;
  const answer = answerSchema.parse(JSON.parse(row.answer));
  const refs = JSON.parse(row.source_refs) as string[];
  const count = refs.length
    ? await db
        .prepare(
          `SELECT COUNT(*) AS n FROM knowledge_chunks WHERE version=? AND id IN (${refs.map(() => "?").join(",")})`,
        )
        .bind(version, ...refs)
        .first<{ n: number }>()
    : null;
  if (!count || count.n !== refs.length) return null;
  await db
    .prepare("UPDATE answer_cache SET hit_count=hit_count+1 WHERE cache_key=?")
    .bind(row.cache_key)
    .run();
  return answer;
}
export async function admit(
  env: ChatEnv,
  q: string,
  c: Classification,
  version: string,
  answer: Answer,
) {
  if (
    !cacheEligible(q, c) ||
    answer.status !== "answered" ||
    !answer.sources.length ||
    sensitive(answer.answer) ||
    new TextEncoder().encode(answer.answer).length > CONFIG.maxAnswer
  )
    return;
  const key = await cacheKey(env, q, c, version),
    db = env.CHATBOT_DB;
  const stat = await db
    .prepare(
      "INSERT INTO question_stats VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN started_at<? THEN 1 ELSE count+1 END,started_at=CASE WHEN started_at<? THEN excluded.started_at ELSE started_at END RETURNING count",
    )
    .bind(key, Date.now(), Date.now() - 7 * 86400000, Date.now() - 7 * 86400000)
    .first<{ count: number }>();
  if ((stat?.count || 0) < 2) return;
  let vector: string | null = null;
  if (env.CHAT_SEMANTIC_CACHE === "true" && ["automotive_knowledge","component_function"].includes(c.intent)) {
    const n = await db
      .prepare(
        "SELECT COUNT(*) n FROM answer_cache WHERE embedding_json IS NOT NULL",
      )
      .first<{ n: number }>();
    if ((n?.n || 0) < CONFIG.semanticCache)
      vector = JSON.stringify(await embed(env, q));
  }
  await db
    .prepare(
      "INSERT OR REPLACE INTO answer_cache(cache_key,intent,entity_key,question,answer,source_refs,knowledge_version,prompt_version,model_id,embedding_json,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      key,
      c.intent,
      entityKey(c),
      q,
      JSON.stringify(answer),
      JSON.stringify(answer.sources),
      version,
      CONFIG.prompt,
      modelId(env),
      vector,
      Date.now() + ttls[c.intent] * 86400000,
      Date.now(),
    )
    .run();
  await db
    .prepare(
      "DELETE FROM answer_cache WHERE cache_key IN (SELECT cache_key FROM answer_cache ORDER BY expires_at>? ASC,hit_count ASC,created_at ASC LIMIT MAX(0,(SELECT COUNT(*) FROM answer_cache)-?))",
    )
    .bind(Date.now(), CONFIG.maxCache)
    .run();
}
