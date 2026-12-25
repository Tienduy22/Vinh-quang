import {
  translationHref,
  type RoutableCollection,
} from "@site/config/url-policy";
import type { APIContext } from "astro";
import { CONFIG, type ChatEnv } from "./types";
import {
  HttpError,
  identity,
  originGuard,
  readJSON,
  requestLimits,
  adminAuth,
} from "./identity";
import { messageSchema } from "./schemas";
import { newConversation, history, sendMessage, owned } from "./orchestrator";
import { GatewayError } from "./ai";
import { startSync, syncStep } from "./sync";
import {cancelBuilding} from "./incremental-sync";
const reply = (value: unknown, status = 200, cookie?: string) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    },
  });
export async function chatHTTP(ctx: APIContext, env: ChatEnv, action: string) {
  try {
    if (env.CHATBOT_ENABLED !== "true" || !env.CHATBOT_DB)
      throw new HttpError(
        503,
        "Trợ lý tạm thời chưa sẵn sàng. Vui lòng dùng form liên hệ.",
      );
    const request = ctx.request,
      url = new URL(request.url);
    if (request.method !== "GET") originGuard(request);
    if (action === "session") await requestLimits(env, request);
    const { user, cookie } = await identity(request, env, action === "session");
    if (action === "session") {
      const last = await env.CHATBOT_DB.prepare(
        "SELECT id FROM chat_conversations WHERE user_id=? AND status='active' ORDER BY updated_at DESC LIMIT 1",
      )
        .bind(user)
        .first<{ id: string }>();
      const id = last?.id || (await newConversation(env, user));
      return reply(
        {
          conversationId: id,
          chatbotVersion: CONFIG.prompt,
          returningVisitor: Boolean(last),
          messages: await history(env, user, id),
        },
        200,
        cookie,
      );
    }
    await requestLimits(env, request, user);
    if (action === "new")
      return reply(
        { conversationId: await newConversation(env, user) },
        200,
        cookie,
      );
    if (action === "history" && request.method === "DELETE") {
      // Deletion atomically removes conversations and their messages; in-flight writers lose FK ownership.
      await env.CHATBOT_DB.prepare(
        "DELETE FROM chat_conversations WHERE user_id=?",
      )
        .bind(user)
        .run();
      return reply({ deleted: true }, 200, cookie);
    }
    if (action === "history") {
      const id = url.searchParams.get("conversationId") || "";
      await owned(env, user, id);
      const before = Number(
        url.searchParams.get("before") || Number.MAX_SAFE_INTEGER,
      );
      if (!Number.isSafeInteger(before) || before < 1)
        throw new HttpError(400, "Cursor không hợp lệ.");
      const messages = await history(env, user, id, before);
      return reply(
        {
          messages,
          nextBefore: messages.length === 50 ? messages[0].id : null,
        },
        200,
        cookie,
      );
    }
    const parsed = messageSchema.safeParse(await readJSON(request));
    if (!parsed.success)
      throw new HttpError(400, "Câu hỏi hoặc mã hội thoại không hợp lệ.");
    return reply(await sendMessage(env, user, parsed.data), 200, cookie);
  } catch (e) {
    if (e instanceof HttpError) return reply({ error: e.message }, e.status);
    if (e instanceof GatewayError) {
      console.error("[vq-chat] gemini gateway failed", { code: e.code });
      return reply({ error: "Dịch vụ trả lời đang tạm thời không khả dụng. Vui lòng thử lại sau hoặc liên hệ nhân viên." }, 503);
    }
    console.error("[vq-chat] request failed");
    return reply(
      { error: "Chưa thể xử lý. Bạn vui lòng thử lại hoặc liên hệ nhân viên." },
      503,
    );
  }
}
export async function adminHTTP(ctx: APIContext, env: ChatEnv, action: string) {
  try {
    if (!env.CHATBOT_DB) throw new HttpError(503, "Chưa cấu hình D1 chatbot.");
    // Staff UI reuses authenticated EmDash staff session. Automation uses a separate bearer secret.
    const staff = (ctx.locals.user?.role ?? 0) >= 40;
    if (!staff) await adminAuth(ctx.request, env);
    else if (ctx.request.method !== "GET") originGuard(ctx.request);
    const db = env.CHATBOT_DB,
      url = new URL(ctx.request.url);
    if (action === "metrics")
      return reply({
        summary: (
          await db
            .prepare(
              "SELECT intent,cache_status,status,COUNT(*) count,AVG(latency) avg_ms,SUM(COALESCE(json_extract(usage_json,'total_tokens'),0)) total_tokens FROM chat_metrics WHERE created_at>? GROUP BY intent,cache_status,status",
            )
            .bind(Date.now() - 30 * 86400000)
            .all()
        ).results,
        diagnostics: (await db.prepare("SELECT intent,COALESCE(json_extract(usage_json,'$.response_mode'),'legacy') AS response_mode,COALESCE(json_extract(usage_json,'$.reason'),'legacy') AS reason,COALESCE(json_extract(usage_json,'$.validation_detail'),'') AS validation_detail,COUNT(*) AS count,AVG(latency) AS avg_ms FROM chat_metrics WHERE created_at>? GROUP BY intent,response_mode,reason,validation_detail ORDER BY count DESC").bind(Date.now()-30*86400000).all()).results,
        sync: await db
          .prepare(
            "SELECT active_version,job_json,last_sync,last_error FROM knowledge_sync_state WHERE id=1",
          )
          .first(),
      });
    if (action === "conversations") {
      const id = url.searchParams.get("id");
      if (id)
        return reply({
          messages: (
            await db
              .prepare(
                "SELECT id,role,content,intent,cache_status,created_at FROM chat_messages WHERE conversation_id=? AND id<? ORDER BY id DESC LIMIT 100",
              )
              .bind(
                id,
                Number(
                  url.searchParams.get("before") || Number.MAX_SAFE_INTEGER,
                ),
              )
              .all()
          ).results.reverse(),
        });
      const before = Number(
        url.searchParams.get("before") || Number.MAX_SAFE_INTEGER,
      );
      return reply({
        items: (
          await db
            .prepare(
              "SELECT id,status,state_json,created_at,updated_at FROM chat_conversations WHERE created_at<? ORDER BY created_at DESC LIMIT 50",
            )
            .bind(before)
            .all()
        ).results,
      });
    }
    const body = await readJSON(ctx.request);
    if (body.action === "status") {
      const row=await db.prepare("SELECT active_version,last_error,last_sync,lease_until,json_extract(job_json,'$.version') building_version,json_extract(job_json,'$.phase') phase,json_extract(job_json,'$.reused') AS reused,json_extract(job_json,'$.embedded') AS embedded FROM knowledge_sync_state WHERE id=1").first<any>();
      const progress=row?.building_version?(await db.prepare("SELECT collection,COUNT(*) AS total,SUM(indexed) AS indexed FROM knowledge_documents WHERE version=? GROUP BY collection").bind(row.building_version).all()).results:[];
      return reply({...row,progress,chatbotVersion:CONFIG.prompt});
    }
    if (body.action === "cancel") {
      if(!await cancelBuilding(env))throw new HttpError(409,"Không có snapshot đang xây dựng có thể hủy, hoặc tiến trình đang giữ lease. Snapshot active không bị thay đổi.");
      return reply({cancelled:true});
    }
    if (body.action === "start")
      return reply({ started: await startSync(env) });
    if (body.action === "step")
      return reply(
        await syncStep(env, (collection, slug) =>
          translationHref(collection as RoutableCollection, slug, "vi"),
        ),
      );
    if (body.action === "restart" || body.action === "full") {
      const row=await db.prepare("SELECT job_json,lease_until FROM knowledge_sync_state WHERE id=1").first<any>();
      if(row?.job_json&&!await cancelBuilding(env,true))throw new HttpError(409,"Đồng bộ đang giữ lease; thử lại sau khi tiến trình hiện tại kết thúc bước.");
      if(!await startSync(env,body.action==='full'))throw new HttpError(409,"Một tiến trình đồng bộ khác đã bắt đầu.");
      return reply({started:true,full:body.action==='full'});
    }
    throw new HttpError(400, "Action phải là start, step, status, cancel, full hoặc restart.");
  } catch (e) {
    if (e instanceof HttpError) return reply({ error: e.message }, e.status);
    return reply(
      {
        error:
          "Thao tác chưa hoàn tất. Kiểm tra trạng thái đồng bộ và cấu hình.",
      },
      503,
    );
  }
}
