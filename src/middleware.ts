import { env } from "cloudflare:workers";
import partRedirects from "./site/config/part-redirects.json";
import { defineMiddleware } from "astro:middleware";
import { canonicalInternalHref } from "./site/config/url-policy";
import { seoOrigin } from "./site/config/seo-origin";
import { rewriteSitemap, appendBrandSitemap } from "./site/config/sitemap-policy";

export const onRequest = defineMiddleware(async (context, next) => {
  const path = context.url.pathname;
  const started = Date.now();
  let response = await next();

  if (response.headers.get("content-type")?.includes("text/html")) {
    const headers = new Headers(response.headers);

    const policy = headers.get("Permissions-Policy")
      ?? "camera=(), microphone=(), geolocation=(), payment=()";

    const directives = policy
      .split(",")
      .map(value => value.trim())
      .filter(value => !/^geolocation\s*=/i.test(value));

    directives.push("geolocation=(self)");

    headers.set("Permissions-Policy", directives.join(", "));

    response = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }
  const responseMs = Math.max(0, Date.now() - started);
  // This upgrade enables media caching only. Existing page cache hints must
  // not implicitly enable shared HTML caching (forms, editor and search).
  const isMediaRoute = path === "/_image" || path.startsWith("/_emdash/api/media/file/");
  if (!isMediaRoute && context.cache?.enabled) context.cache.set(false);
  if (context.request.method !== "GET" || response.status !== 200) return response;
  if (/^\/sitemap(?:-[a-z0-9_-]+)?\.xml$/.test(path)) {
    try {
      const origin = seoOrigin(context.url);
      const body = await response.text();
      const redirected = new Set<string>();
      if (/<urlset\b/.test(body)) {
        const parts = await env.DB.prepare("SELECT slug, legacy_id FROM ec_products WHERE status='published' AND deleted_at IS NULL AND locale='vi' AND COALESCE(is_demo,'false') <> 'true'").all<{ slug: string; legacy_id: string }>();
        if (!parts.success) throw new Error("Cannot verify sitemap part identities");
        const published = new Map(parts.results.map(row => [row.slug, String(row.legacy_id)]));
        for (const row of Object.values(partRedirects)) if (published.get(row.productSlug) === row.legacyId) redirected.add(row.legacyPath);
      }
      const rewritten = rewriteSitemap(body, origin, redirected);
      const xml = path === "/sitemap.xml" ? appendBrandSitemap(rewritten, origin) : rewritten;
      const headers = new Headers(response.headers);
      for (const h of ["content-length", "content-encoding", "etag"]) headers.delete(h);
      return new Response(xml, { status: 200, headers });
    } catch (error) {
      console.error("[vq-seo] sitemap transformation failed", error);
      return new Response("<!-- Sitemap unavailable -->", { status: 503, headers: { "Content-Type": "application/xml", "Cache-Control": "no-store" } });
    }
  }
  if (path === "/robots.txt") {
    const text = (await response.text()).replace(/^Sitemap:\s*https?:\/\/[^\s]+/gim, `Sitemap: ${seoOrigin(context.url)}/sitemap.xml`);
    const headers = new Headers(response.headers);
    headers.delete("content-length"); headers.delete("content-encoding"); headers.delete("etag");
    return new Response(text, { status: 200, headers });
  }
  // Rewrite rendered CMS links, including Portable Text, hero CTA, widgets and menus.
  // HTMLRewriter is provided by Cloudflare Workers. Core route links use entryHref independently.
  if (!/^\/(?:_emdash|api|staff)(?:\/|$)/.test(path) && response.headers.get("content-type")?.includes("text/html") && typeof HTMLRewriter !== "undefined") {
    const origin = context.url.origin;
    const rewriteAttribute = (attr: string) => ({
      element(element: { getAttribute(name: string): string | null; setAttribute(name: string, value: string): unknown }) {
        const old = element.getAttribute(attr);
        if (old) { const mapped = canonicalInternalHref(old, origin); if (mapped !== old) element.setAttribute(attr, mapped); }
      }
    });
    const headers = new Headers(response.headers);
    headers.append("Server-Timing", `vq_response;dur=${responseMs}`);
    const timedResponse = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    return new HTMLRewriter()
      .on("a[href]", rewriteAttribute("href"))
      .on("form[action]", rewriteAttribute("action"))
      .on("button[data-url]", rewriteAttribute("data-url"))
      .transform(timedResponse);
  }
  return response;
});
