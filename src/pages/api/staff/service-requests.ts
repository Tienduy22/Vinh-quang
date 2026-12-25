import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

export const prerender = false;
const statuses = ["new", "processing", "contacted", "completed", "cancelled"] as const;
const kinds = ["booking", "contact", "question"] as const;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const allowed = (user: { role?: number } | null | undefined) => (user?.role ?? 0) >= 40;

export const GET: APIRoute = async ({ locals, url }) => {
  if (!allowed(locals.user)) return json({ ok: false }, 403);
  const kind = url.searchParams.get("kind") || "";
  const status = url.searchParams.get("status") || "";
  const q = (url.searchParams.get("q") || "").trim();
  const page = Number(url.searchParams.get("page") || "1");
  if ((kind && !kinds.includes(kind as typeof kinds[number])) ||
      (status && !statuses.includes(status as typeof statuses[number])) ||
      q.length > 100 || !Number.isSafeInteger(page) || page < 1 || page > 10000) {
    return json({ ok: false, message: "Bộ lọc không hợp lệ." }, 400);
  }
  const conditions = ["1=1"];
  const bindings: string[] = [];
  if (kind) { conditions.push("request_kind = ?"); bindings.push(kind); }
  if (status) { conditions.push("workflow_status = ?"); bindings.push(status); }
  if (q) {
    conditions.push("(id = ? OR phone LIKE ? ESCAPE '\\' OR customer_name LIKE ? ESCAPE '\\')");
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    bindings.push(q, pattern, pattern);
  }
  const where = conditions.join(" AND ");
  try {
    const [count, rows] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS total FROM vq_service_requests WHERE ${where}`).bind(...bindings).first<{ total: number }>(),
      env.DB.prepare(`SELECT id, request_kind AS kind, customer_name, phone, email, payload, created_at, workflow_status FROM vq_service_requests WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT 50 OFFSET ?`).bind(...bindings, (page - 1) * 50).all(),
    ]);
    if (!rows.success) throw new Error("Inbox query failed");
    return json({ ok: true, page, total: count?.total ?? 0, items: rows.results });
  } catch {
    return json({ ok: false, message: "Không thể tải yêu cầu." }, 503);
  }
};

export const PATCH: APIRoute = async ({ locals, request, url }) => {
  if (!allowed(locals.user)) return json({ ok: false }, 403);
  if (request.headers.get("origin") !== url.origin || request.headers.get("x-vq-request") !== "1" ||
      !request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ ok: false }, 403);
  }
  let input: unknown;
  try { input = await request.json(); } catch { return json({ ok: false }, 400); }
  if (!input || typeof input !== "object") return json({ ok: false }, 400);
  const { id, status } = input as Record<string, unknown>;
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
      typeof status !== "string" || !statuses.includes(status as typeof statuses[number])) {
    return json({ ok: false, message: "Trạng thái không hợp lệ." }, 400);
  }
  try {
    const result = await env.DB.prepare("UPDATE vq_service_requests SET workflow_status = ? WHERE id = ?")
      .bind(status, id).run();
    if (!result.success) throw new Error("Inbox update failed");
    if (!result.meta.changes) return json({ ok: false, message: "Không tìm thấy yêu cầu." }, 404);
    return json({ ok: true, id, status });
  } catch {
    return json({ ok: false, message: "Không thể cập nhật trạng thái." }, 503);
  }
};
