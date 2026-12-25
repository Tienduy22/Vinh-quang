import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import type { ChatEnv } from "../../src/lib/chatbot/types";
export function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/chatbot/0001_schema.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/chatbot/0002_fts.sql", "utf8"));
  const db: any = {
    prepare(sql: string) {
      let values: any[] = [];
      const prepared: any = {
        bind(...args: any[]) {
          values = args;
          return prepared;
        },
        async first(column?: string) {
          const r = sqlite.prepare(sql).get(...values);
          return r ? (column ? r[column] : r) : null;
        },
        async all() {
          return { success: true, results: sqlite.prepare(sql).all(...values) };
        },
        async run() {
          const r = sqlite.prepare(sql).run(...values);
          return {
            success: true,
            meta: {
              changes: Number(r.changes),
              last_row_id: Number(r.lastInsertRowid),
            },
          };
        },
      };
      return prepared;
    },
    async batch(statements: any[]) {
      sqlite.exec("BEGIN");
      try {
        const out = [];
        for (const stmt of statements) out.push(await stmt.run());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const env: ChatEnv = {
    CHATBOT_DB: db,
    CHATBOT_COOKIE_SECRET: "a".repeat(40),
    CHATBOT_ADMIN_TOKEN: "b".repeat(40),
    CHATBOT_ENABLED: "true",
  };
  return { db, sqlite, env };
}
export async function addUser(db: any) {
  const id = crypto.randomUUID();
  await db
    .prepare("INSERT INTO chat_users VALUES(?,?,?)")
    .bind(id, Date.now(), Date.now())
    .run();
  return id;
}
export function seedKnowledge(sqlite: DatabaseSync) {
  sqlite.exec(
    `INSERT INTO knowledge_versions VALUES('v1','active',1,1,'{}'); UPDATE knowledge_sync_state SET active_version='v1',last_sync=1; INSERT INTO knowledge_documents VALUES('doc','v1','s1','posts','Mã lỗi P0301','/bai-viet/ma-loi','P0301 misfire xi lanh 1','{}','hash',1,1); INSERT INTO knowledge_chunks VALUES('c1','v1','doc',0,'P0301 là lỗi bỏ máy xi lanh 1','h','{}'); INSERT INTO knowledge_fts VALUES('c1','v1','ma loi p0301','','','','p0301 la loi bo may xi lanh 1');`,
  );
}
