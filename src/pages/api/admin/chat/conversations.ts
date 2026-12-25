import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { adminHTTP } from "../../../../lib/chatbot/http";
import type { ChatEnv } from "../../../../lib/chatbot/types";
export const prerender = false;
export const GET: APIRoute = (ctx) =>
  adminHTTP(ctx, env as unknown as ChatEnv, "conversations");
