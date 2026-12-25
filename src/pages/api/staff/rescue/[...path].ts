import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { handleRescue } from '../../../../lib/rescue/http.mjs';
export const prerender = false;
export const ALL: APIRoute = context => handleRescue(context, env, true);
