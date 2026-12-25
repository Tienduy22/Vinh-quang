import { type ChatEnv, CONFIG } from "./types";
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function key(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
export async function sign(value: string, secret: string) {
  const b = await crypto.subtle.sign(
    "HMAC",
    await key(secret),
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(b), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export async function verify(value: string, signature: string, secret: string) {
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  return crypto.subtle.verify(
    "HMAC",
    await key(secret),
    Uint8Array.from(signature.match(/../g)!, (v) => parseInt(v, 16)),
    new TextEncoder().encode(value),
  );
}
export function cookieName(request: Request, env: ChatEnv) {
  return new URL(request.url).protocol === "http:" &&
    env.CHATBOT_ALLOW_LOCAL_HTTP === "true"
    ? "vq_chat_local"
    : "__Host-vq_chat_id";
}
export async function identity(request: Request, env: ChatEnv, create = false) {
  const secret = env.CHATBOT_COOKIE_SECRET;
  if (!secret || secret.length < 32)
    throw new HttpError(503, "Chatbot chưa được cấu hình.");
  const name = cookieName(request, env),
    raw =
      request.headers
        .get("Cookie")
        ?.split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith(name + "="))
        ?.slice(name.length + 1) || "";
  const [id, sig] = raw.split(".");
  let user: string | undefined;
  if (uuid.test(id || "") && (await verify(id, sig || "", secret))) {
    const row = await env.CHATBOT_DB.prepare(
      "SELECT id FROM chat_users WHERE id=? AND last_seen_at>?",
    )
      .bind(id, Date.now() - CONFIG.retention)
      .first();
    if (row) user = id;
  }
  if (!user && !create)
    throw new HttpError(401, "Vui lòng mở lại cửa sổ chat.");
  if (!user) {
    user = crypto.randomUUID();
    await env.CHATBOT_DB.prepare("INSERT INTO chat_users VALUES(?,?,?)")
      .bind(user, Date.now(), Date.now())
      .run();
  }
  await env.CHATBOT_DB.prepare(
    "UPDATE chat_users SET last_seen_at=? WHERE id=?",
  )
    .bind(Date.now(), user)
    .run();
  return {
    user,
    cookie: `${name}=${user}.${await sign(user, secret)}; Path=/; Max-Age=7776000; HttpOnly; ${name.startsWith("__Host") ? "Secure; " : ""}SameSite=Lax`,
  };
}
export function originGuard(request: Request) {
  if (request.headers.get("Origin") !== new URL(request.url).origin)
    throw new HttpError(403, "Nguồn yêu cầu không hợp lệ.");
}
export async function readJSON(request: Request) {
  if (!request.headers.get("Content-Type")?.startsWith("application/json"))
    throw new HttpError(415, "Yêu cầu JSON.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Thiếu nội dung.");
  let size = 0,
    text = "";
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8192) {
        await reader.cancel();
        throw new HttpError(413, "Nội dung quá dài.");
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "JSON không hợp lệ.");
  } finally {
    reader.releaseLock();
  }
}
export async function rateLimit(
  env: ChatEnv,
  key: string,
  limit: number,
  period: number,
) {
  const bucket = Math.floor(Date.now() / period);
  const result = await env.CHATBOT_DB.prepare(
    "INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
  )
    .bind(`${key}:${bucket}`, Date.now() + period)
    .first<{ count: number }>();
  if (!result || result.count > limit)
    throw new HttpError(429, "Bạn gửi quá nhanh. Vui lòng thử lại sau.");
}
export async function requestLimits(
  env: ChatEnv,
  request: Request,
  user?: string,
) {
  const ip = await sign(
    request.headers.get("CF-Connecting-IP") || "local",
    env.CHATBOT_COOKIE_SECRET!,
  );
  await rateLimit(env, "ip:" + ip, 60, 60000);
  if (user) {
    await rateLimit(env, "user-minute:" + user, 10, 60000);
    await rateLimit(env, "user-hour:" + user, 60, 3600000);
  }
}
export async function adminAuth(request: Request, env: ChatEnv) {
  const expected = env.CHATBOT_ADMIN_TOKEN,
    token = request.headers.get("Authorization")?.replace(/^Bearer /, "");
  if (
    !expected ||
    expected.length < 32 ||
    !token ||
    !(await verify("admin", await sign("admin", token), expected))
  )
    throw new HttpError(401, "Không được phép.");
}
