import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { chatHTTP } from "../../../lib/chatbot/http";
import type { ChatEnv } from "../../../lib/chatbot/types";
export const prerender = false;
export const GET: APIRoute = (ctx) =>
  chatHTTP(ctx, env as unknown as ChatEnv, "history");
export const DELETE: APIRoute = (ctx) =>
  chatHTTP(ctx, env as unknown as ChatEnv, "history");
